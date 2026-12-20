/**
 * Launch-argument construction for a Minecraft Java server.
 *
 * Every configured field concatenates in one fixed order:
 *
 *   `${java}` `${beforeArgs}` `-jar ${jar}` [server jar args] `nogui`
 *   `${authlib}` `${afterArgs}` [auto `-Xmx`]
 *
 * `authlib` is `-javaagent:<jar>=<url>` plus its `-Dauthlibinjector.*` options,
 * built from a small structured config so the common case is one URL.
 *
 * The produced string is split with shell-style quoting (single quote, double
 * quote, backslash) so paths containing spaces survive; a custom `javaCommand`
 * may contain its own path prefix before the `-jar` token and is kept verbatim
 * as the executable.
 */

/** Allowed `-Dauthlibinjector.*` keys, so arbitrary JVM properties cannot be smuggled through the structured form. */
const AUTHLIB_KEYS = new Set([
  'noLogFile', 'mojangNamespace', 'mojangProxy', 'legacySkinPolyfill', 'debug',
  'ignoredPackages', 'disableHttpd', 'httpdPort', 'noShowServerName',
  'mojangAntiFeatures', 'profileKey', 'usernameCheck',
])

/** Validate an authlib-injector authentication-server URL. */
export function validateAuthlibUrl(value) {
  const text = String(value ?? '').trim()
  if (text === '') return { ok: true, url: '' }
  let url
  try {
    url = new URL(text)
  } catch {
    return { ok: false, message: '不是合法的 URL：' + text }
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return { ok: false, message: '只支持 http(s) 地址：' + text }
  }
  if (url.username !== '' || url.password !== '') {
    return { ok: false, message: '验证服务器地址不应包含用户名或密码' }
  }
  // Plain HTTP is normal for a self-hosted Yggdrasil server on a LAN or a
  // bare IP: only a public domain name is nudged to https.
  if (url.protocol === 'http:' && !isPrivateHost(url.hostname) && !isIpLiteral(url.hostname)) {
    return { ok: false, message: `公网域名必须使用 https：${text}` }
  }
  return { ok: true, url: url.href.replace(/\/+$/, '') }
}

/** True for loopback, RFC1918, link-local and CGNAT hosts. */
export function isPrivateHost(hostname) {
  const host = String(hostname ?? '').toLowerCase().replace(/^\[|\]$/g, '')
  if (host === 'localhost' || host === '::1') return true
  if (/^127\./.test(host)) return true
  if (/^10\./.test(host)) return true
  if (/^192\.168\./.test(host)) return true
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return true
  if (/^169\.254\./.test(host)) return true
  if (/^100\.(6[4-9]|[7-9]\d|1[0-2]\d)\./.test(host)) return true
  if (/^f[c-d][0-9a-f]{2}:/i.test(host)) return true
  return false
}

/** True when the host is a bare IPv4/IPv6 literal. */
export function isIpLiteral(hostname) {
  const host = String(hostname ?? '').replace(/^\[|\]$/g, '')
  try {
    // URL already normalizes IPv6; a bare v4 check keeps it readable.
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return host.split('.').every((part) => Number(part) >= 0 && Number(part) <= 255)
    if (host.includes(':')) return true
    return false
  } catch {
    return false
  }
}

/** Normalize one authlib option value; returns undefined when unusable. */
function normalizeAuthlibOption(key, value) {
  if (value === undefined || value === null) return undefined
  if (typeof value === 'boolean') return value ? '' : undefined
  const text = String(value).trim()
  if (text === '') return undefined
  if (key === 'httpdPort') {
    const port = Number(text)
    if (!Number.isInteger(port) || port < 1 || port > 65535) return undefined
    return String(port)
  }
  return text.replace(/[\r\n"\\]/g, '').slice(0, 500)
}

/**
 * Validate the structured authlib config from a panel/tool payload.
 * @param {object} input raw `{ enabled, jar, apiRoot, options }`.
 * @returns {{ ok: boolean, config?: object, message?: string }} normalized config.
 */
export function validateAuthlib(input) {
  const base = { enabled: false, jar: '', apiRoot: '', options: {} }
  if (input === null || typeof input !== 'object') return { ok: true, config: base }
  const config = { ...base, options: { ...(input.options !== null && typeof input.options === 'object' ? input.options : {}) } }
  for (const key of ['enabled']) if (typeof input[key] === 'boolean') config[key] = input[key]
  if (typeof input.jar === 'string') config.jar = input.jar.trim().slice(0, 500)
  if (typeof input.apiRoot === 'string') config.apiRoot = input.apiRoot.trim().slice(0, 500)
  const Options = {}
  for (const [key, value] of Object.entries(config.options)) {
    if (!AUTHLIB_KEYS.has(key)) continue
    const normalized = normalizeAuthlibOption(key, value)
    if (normalized !== undefined) Options[key] = normalized
  }
  config.options = Options
  if (!config.enabled) return { ok: true, config }
  if (config.jar === '') return { ok: false, message: '启用 authlib-injector 需要指定 jar 路径' }
  if (!config.jar.toLowerCase().endsWith('.jar')) return { ok: false, message: 'authlib-injector 的 jar 路径必须以 .jar 结尾' }
  if (config.apiRoot === '') return { ok: false, message: '启用 authlib-injector 需要填写验证服务器地址' }
  const checked = validateAuthlibUrl(config.apiRoot)
  if (!checked.ok) return { ok: false, message: checked.message }
  config.apiRoot = checked.url
  return { ok: true, config }
}

/**
 * Build the `-javaagent` argument and its `-D` options, or undefined when off.
 * @param {object} config normalized authlib config.
 * @returns {string|undefined} argument text.
 */
export function authlibArguments(config) {
  if (config === null || typeof config !== 'object' || config.enabled !== true) return undefined
  const jar = String(config.jar ?? '').trim()
  const url = String(config.apiRoot ?? '').trim()
  if (jar === '' || url === '') return undefined
  const parts = [`-javaagent:${quoteIfNeeded(jar)}=${quoteIfNeeded(url)}`]
  for (const [key, value] of Object.entries(config.options ?? {})) {
    if (!AUTHLIB_KEYS.has(key)) continue
    parts.push(value === '' ? `-Dauthlibinjector.${key}` : `-Dauthlibinjector.${key}=${quoteIfNeeded(String(value))}`)
  }
  return parts.join(' ')
}

/** Quote a token only when it contains whitespace or shell-significant characters. */
function quoteIfNeeded(value) {
  const text = String(value)
  if (text === '') return "''"
  if (/^[A-Za-z0-9_@%+=:,./-]+$/.test(text)) return text
  return `'${text.replace(/'/g, `'\\''`)}'`
}

/**
 * Split an argument string with shell-like quoting.
 * @param {string} text argument text.
 * @returns {string[]} tokens.
 */
export function splitArgs(text) {
  const out = []
  let current = ''
  let quote = null
  let has = false
  const push = () => {
    if (has) {
      out.push(current)
      current = ''
      has = false
    }
  }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quote !== null) {
      if (ch === quote) {
        quote = null
        continue
      }
      if (ch === '\\' && quote === '"' && i + 1 < text.length) {
        current += text[++i]
        continue
      }
      current += ch
      continue
    }
    if (ch === '\'' || ch === '"') {
      quote = ch
      has = true
      continue
    }
    if (ch === '\\' && i + 1 < text.length) {
      current += text[++i]
      has = true
      continue
    }
    if (/\s/.test(ch)) {
      push()
      continue
    }
    current += ch
    has = true
  }
  if (quote !== null) return out // Unbalanced quote: treat as malformed.
  push()
  return out
}

/**
 * Compose the launch command for a Java server from the bound server's config.
 *
 * @param {object} args
 * @param {string} args.jar jar file name inside the server directory.
 * @param {object} args.launch per-server launch config.
 * @param {string} [args.fallbackJava] java executable to use when none is configured.
 * @returns {{ command: string, args: string[], shell: boolean, display: string, notes: string[] }} spawn recipe.
 */
export function buildJavaLaunch({ jar, launch, fallbackJava }) {
  const notes = []
  const configuredJava = typeof launch.javaCommand === 'string' && launch.javaCommand.trim() !== '' ? launch.javaCommand.trim() : ''
  const java = configuredJava !== '' ? configuredJava : (fallbackJava ?? 'java')
  const beforeArgs = typeof launch.beforeArgs === 'string' ? launch.beforeArgs.trim() : ''
  const afterArgs = typeof launch.afterArgs === 'string' ? launch.afterArgs.trim() : ''
  const javaArgs = typeof launch.javaArgs === 'string' ? launch.javaArgs.trim() : 'nogui'
  const memoryMb = Number.isInteger(launch.memoryMb) && launch.memoryMb > 0 ? launch.memoryMb : 0

  // The executable may carry its own path; only the tail is split as arguments.
  const tokens = splitArgs(java)
  const executable = tokens.shift() ?? java
  const jvmArgs = [...tokens]
  jvmArgs.push(...splitArgs(beforeArgs))
  const authlib = authlibArguments(launch.authlib)
  if (authlib !== undefined) jvmArgs.push(...splitArgs(authlib))
  if (memoryMb > 0 && !jvmArgs.some((token) => /^-Xmx/.test(token))) {
    jvmArgs.push(`-Xmx${memoryMb}M`)
  } else if (memoryMb > 0) {
    notes.push('未追加 -Xmx：参数中已有 -Xmx')
  }
  // afterArgs are JVM flags too (-D... etc.) and must precede -jar.
  jvmArgs.push(...splitArgs(afterArgs))
  const args = [...jvmArgs, '-jar', jar, ...splitArgs(javaArgs)]
  const display = [executable, ...args].map((token) => (/[\s'"]/.test(token) ? quoteIfNeeded(token) : token)).join(' ')
  return { command: executable, args, shell: false, display, notes }
}
