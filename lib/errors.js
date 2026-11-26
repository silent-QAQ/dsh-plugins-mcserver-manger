/**
 * Log classification for the error inbox.
 *
 * Every console line is reduced to: is it a failure, which plugin owns it, and
 * which failure family it belongs to. The Host keeps the grouping; the panel
 * and the `mc_server` tool read the same groups.
 *
 * @module mc-server-console/lib/errors
 */

import { normalizeSignature, parseMeta, stripAnsi } from './text.js'

/** Failure families shown as tags in the panel. */
export const CAUSES = [
  'null-pointer',
  'class-cast',
  'concurrent-modification',
  'out-of-memory',
  'dependency-missing',
  'network',
  'database',
  'scheduler',
  'configuration',
  'permission',
  'world',
  'protocol',
  'startup',
  'other',
]

/** Ordered keyword table; the first match wins, so specific cases come first. */
const CAUSE_RULES = [
  ['out-of-memory', /OutOfMemoryError|GC overhead limit|unable to create native thread/i],
  ['dependency-missing', /NoClassDefFoundError|ClassNotFoundException|NoSuchMethodError|NoSuchFieldError|unknown dependency|requires .* which is missing/i],
  ['null-pointer', /NullPointerException/i],
  ['class-cast', /ClassCastException/i],
  ['concurrent-modification', /ConcurrentModificationException/i],
  ['scheduler', /\[Lecithin\] Rejected|legacy sync task|Bukkit scheduler|RegionScheduler|Folia has no single main thread|scheduler call|Async task.*main thread/i],
  ['database', /\bSQLException\b|MySQL|MariaDB|SQLite|HikariPool|Communications link failure|database is locked/i],
  ['network', /IOException|SocketException|Connection refused|Connection reset|timed out|UnknownHost|Read timed out/i],
  ['configuration', /InvalidConfigurationException|YAML|config\.ya?ml|Could not (load|parse|read) .*(config|file)|invalid configuration/i],
  ['permission', /AccessDenied|SecurityException|permission|not permitted/i],
  ['world', /chunk|region file|world.*(corrupt|save)|Unable to save/i],
  ['protocol', /Protocol|packet|handshake|decoder exception|encoder exception/i],
  ['startup', /failed to (load|enable|start)|Could not load .*plugin|Exception while (loading|enabling)|onEnable/i],
]

/** Failure signals in a line that carries no explicit level. */
const ERROR_SIGNAL = /\b(ERROR|SEVERE|FATAL)\b|Exception\b|Caused by:|\bError\b|failed\b|\bRejected\b|Could not (load|enable|start)/

/** `[PluginName]` style prefix inside the message. */
const BRACKET_TAG = /^\[([A-Za-z0-9_.:-]{2,40})\]/

/** Diagnostics blocks print `plugin    : Name v1.2`. */
const PLUGIN_FIELD = /^\s*plugin\s*:\s*(.+?)\s*$/i

/** `[Lecithin] LegendPets: ...` → LegendPets. */
const LECITHIN_PLUGIN = /\[Lecithin\]\s+([A-Za-z0-9_.-]+):/

/** Stack lines that name a plugin jar. */
const JAR_FRAME = /plugins[\\/]([A-Za-z0-9_.\-+]+?)(?:-[0-9][^\\/]*)?\.jar/

/**
 * Split a plugin label into a display name.
 * @param {string} raw raw field such as `SX-Item v4.5.12`.
 * @returns {string} trimmed name.
 */
function cleanPlugin(raw) {
  const withoutVersion = String(raw).trim().replace(/\s+v?[\d][\w.\-+]*$/, '')
  return withoutVersion.slice(0, 60)
}

/**
 * Look up a candidate name against the known plugin list, case-insensitively.
 * @param {string} candidate bracket tag or package segment.
 * @param {string[]} known known plugin names.
 * @returns {string|undefined} the canonical name.
 */
function matchKnown(candidate, known) {
  const lower = candidate.toLowerCase()
  return known.find((name) => name.toLowerCase() === lower)
    ?? known.find((name) => lower.includes(name.toLowerCase()) || name.toLowerCase().includes(lower))
}

/**
 * Classify one log line.
 * @param {string} raw line as captured (ANSI allowed).
 * @param {string[]} knownPlugins plugin names discovered in the server directory.
 * @returns {{ isError: boolean, level: string, plugin: string|null, cause: string|null, message: string, key: string|null, signature: string }}
 */
export function classifyLine(raw, knownPlugins = []) {
  const meta = parseMeta(raw)
  const plain = stripAnsi(raw)
  const level = meta.level ?? (ERROR_SIGNAL.test(plain) ? 'ERROR' : 'INFO')
  const isFailure = /^(ERROR|SEVERE|FATAL|WARN)$/.test(level) && (level !== 'WARN' || ERROR_SIGNAL.test(plain))
  const message = meta.message.trim() === '' ? plain.trim() : meta.message.trim()

  let plugin = null

  const field = PLUGIN_FIELD.exec(plain)
  if (field !== null) plugin = cleanPlugin(field[1])

  if (plugin === null) {
    const lecithin = LECITHIN_PLUGIN.exec(plain)
    if (lecithin !== null) plugin = matchKnown(lecithin[1], knownPlugins) ?? lecithin[1]
  }
  if (plugin === null) {
    const bracket = BRACKET_TAG.exec(message)
    if (bracket !== null) plugin = matchKnown(bracket[1], knownPlugins) ?? null
  }
  if (plugin === null) {
    const jar = JAR_FRAME.exec(plain)
    if (jar !== null) {
      plugin = matchKnown(jar[1], knownPlugins) ?? jar[1]
    }
  }
  if (plugin === null) {
    // Package-shaped tokens such as cn.mcdcs.legendpets
    const known = knownPlugins.find((name) => plain.toLowerCase().includes(name.toLowerCase()))
    if (known !== undefined) plugin = known
  }

  const cause = causeOf(plain)
  const signature = normalizeSignature(message)
  return {
    isError: isFailure,
    level,
    plugin: plugin === null ? null : plugin.slice(0, 60),
    cause,
    message: message.slice(0, 2000),
    key: isFailure ? `${plugin ?? 'unknown'}|${signature}` : null,
    signature,
  }
}

/**
 * Map a line to a failure family.
 * @param {string} text line or stack frame.
 * @returns {string|null} cause id, or null when no rule matches.
 */
export function causeOf(text) {
  const plain = stripAnsi(text)
  for (const [name, pattern] of CAUSE_RULES) {
    if (pattern.test(plain)) return name
  }
  return null
}

/**
 * True for a JVM exception header line such as
 * `java.lang.NullPointerException: item is null` or `Caused by: ...`.
 *
 * Servers print an `[ERROR]: message` line and then the exception header as a
 * separate line; the collector folds the header into the preceding group.
 * @param {string} text line.
 * @returns {boolean} header flag.
 */
export function isExceptionHeader(text) {
  const plain = stripAnsi(text).trim()
  if (/^Caused by:\s/.test(plain)) return true
  return /^(?:[A-Za-z_$][\w$]*\.)+[A-Za-z_$][\w$]*(?:Exception|Error|Throwable)\b/.test(plain)
}

/**
 * Discover plugin display names from a server's `plugins` directory listing.
 * @param {string[]} jarNames file names such as `SX-Item-4.5.12-all.jar`.
 * @returns {string[]} de-duplicated base names.
 */
export function pluginNamesFromJars(jarNames) {
  const names = new Set()
  for (const file of jarNames) {
    if (!/\.jar$/i.test(file)) continue
    const base = file
      .replace(/\.jar$/i, '')
      .replace(/-[\d][\w.+\-]*$/, '')
      .replace(/-all$/i, '')
      .replace(/-universal$/i, '')
    if (base !== '') names.add(base)
  }
  return [...names].sort()
}
