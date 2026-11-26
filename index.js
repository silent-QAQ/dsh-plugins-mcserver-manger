/**
 * Host half of the MC server console bundle.
 *
 * Owns one bound Minecraft server directory and (optionally) its running
 * server process — Pumpkin or a Java `server.jar` — captures console output,
 * accepts console commands, samples its performance, groups its errors, runs
 * scheduled jobs, and exposes everything to the browser panel and the agent
 * tool through the same manager:
 *
 * - exact `/api/mc-server-console/*` Fetch routes for the sidebar panel,
 * - the `mc_server` agent tool.
 *
 * The manager is a module-level singleton so editing this plugin's row config
 * (which re-runs `apply`) neither loses the console buffer nor kills a running
 * server. Mutable state (server directory, quick commands, settings, scheduled
 * jobs) is kept in a small JSON file under `$DSH_HOME`, so it survives Harness
 * restarts without touching the profile's `cordis.patch.yml`.
 *
 * Capability tiers: everything that changes server behavior, writes to disk, or
 * costs noticeable CPU is OFF in `DEFAULT_SETTINGS` and can be switched on from
 * the panel's Settings tab (or `mc_server settings-set`).
 *
 * @module @local/mc-server-console
 */

import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'

import { causeOf, classifyLine, isExceptionHeader, pluginNamesFromJars } from './lib/errors.js'
import { diskFree, parseXmx, readXmxFromCmdline, sampleProcess } from './lib/proc.js'
import { nextRunOf, validateJob } from './lib/schedule.js'
import { isStackContinuation, parseMeta, stripAnsi } from './lib/text.js'

/** Services this plugin needs before it activates. */
export const inject = ['connection', 'tools']

/* ------------------------------------------------------------------ *
 * Defaults
 * ------------------------------------------------------------------ */

/** Default quick commands shown as chips in the panel. */
const DEFAULT_QUICK_COMMANDS = [
  { label: 'list', command: 'list' },
  { label: 'say …', command: 'say ' },
  { label: 'time set day', command: 'time set day' },
  { label: 'weather clear', command: 'weather clear' },
  { label: 'save-all', command: 'save-all' },
  { label: 'op …', command: 'op ' },
  { label: 'deop …', command: 'deop ' },
  { label: 'whitelist add …', command: 'whitelist add ' },
  { label: 'kick …', command: 'kick ' },
  { label: 'difficulty peaceful', command: 'difficulty peaceful' },
]

/**
 * Feature settings.
 *
 * `autoRestart`, `autostart`, `stopSequence`, `backupBeforeRestart`, `persistLog`
 * and `rcon` are opt-in: they change how the server behaves or grow files on
 * disk. Metrics, player polling, ANSI rendering, repeat merging and error
 * grouping are cheap and on by default.
 */
const DEFAULT_SETTINGS = {
  autoRestart: false,
  autoRestartMax: 3,
  autoRestartDelayMs: 5000,
  autostart: false,
  stopSequence: false,
  stopWarnSeconds: 30,
  stopTimeoutMs: 30000,
  backupBeforeRestart: false,
  backupKeep: 5,
  backupDir: '',
  persistLog: false,
  persistLogMaxBytes: 8 * 1024 * 1024,
  metrics: true,
  metricsIntervalMs: 5000,
  playerPoll: true,
  playerPollMs: 60000,
  errorCollection: true,
  errorRetention: 300,
  keepAnsi: true,
  mergeRepeats: true,
  mergeThreshold: 3,
  readyTimeoutMs: 180000,
  scheduler: true,
  agentPreset: '',
  agentCwd: '',
  rcon: { enabled: false, host: '127.0.0.1', port: 25575, password: '' },
}

/** Boolean settings, with their defaults. */
const BOOL_KEYS = ['autoRestart', 'autostart', 'stopSequence', 'backupBeforeRestart', 'persistLog', 'metrics', 'playerPoll', 'errorCollection', 'keepAnsi', 'mergeRepeats', 'scheduler']

/** Numeric settings, clamped to a sane range. */
const NUMBER_KEYS = {
  autoRestartMax: [0, 10],
  autoRestartDelayMs: [1000, 600000],
  stopWarnSeconds: [0, 600],
  stopTimeoutMs: [5000, 600000],
  backupKeep: [1, 50],
  persistLogMaxBytes: [65536, 256 * 1024 * 1024],
  metricsIntervalMs: [1000, 60000],
  playerPollMs: [15000, 600000],
  errorRetention: [10, 1000],
  mergeThreshold: [2, 20],
  readyTimeoutMs: [10000, 900000],
}

/** Ring capacities. */
const MAX_EVENTS = 5000
const MAX_PERF_SAMPLES = 240
const MAX_STACK_LINES = 60
const MAX_SAMPLES_PER_GROUP = 6

/* ------------------------------------------------------------------ *
 * State file
 * ------------------------------------------------------------------ */

/** Candidate state directories, most preferred first. */
function stateDirCandidates() {
  const dirs = []
  const home = process.env.DSH_HOME
  if (typeof home === 'string' && home !== '') dirs.push(path.join(home, 'mc-server-console'))
  dirs.push(path.join(import.meta.dirname, '.state'))
  return dirs
}

/** Clamp a number into `[min, max]`, falling back to a default. */
function clampNumber(value, min, max, fallback) {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(max, Math.max(min, Math.round(number)))
}

/**
 * Merge a settings patch over a base, dropping unknown keys and masking nothing.
 * @param {object|undefined} input raw patch.
 * @param {object} base current settings.
 * @returns {object} normalized settings.
 */
function sanitizeSettings(input, base) {
  const out = { ...base }
  if (input === null || typeof input !== 'object') return out
  for (const key of BOOL_KEYS) {
    if (typeof input[key] === 'boolean') out[key] = input[key]
  }
  for (const [key, [min, max]] of Object.entries(NUMBER_KEYS)) {
    if (input[key] !== undefined) out[key] = clampNumber(input[key], min, max, base[key])
  }
  for (const key of ['backupDir', 'agentPreset', 'agentCwd']) {
    if (typeof input[key] === 'string') out[key] = input[key].trim().slice(0, 500)
  }
  if (input.rcon !== null && typeof input.rcon === 'object') {
    const rcon = { ...out.rcon }
    if (typeof input.rcon.enabled === 'boolean') rcon.enabled = input.rcon.enabled
    if (typeof input.rcon.host === 'string' && input.rcon.host.trim() !== '') rcon.host = input.rcon.host.trim().slice(0, 200)
    if (input.rcon.port !== undefined) rcon.port = clampNumber(input.rcon.port, 1, 65535, rcon.port)
    if (typeof input.rcon.password === 'string') rcon.password = input.rcon.password.slice(0, 200)
    out.rcon = rcon
  }
  return out
}

/** Validate a quick-command list; undefined marks an invalid value. */
function sanitizeQuickCommands(value) {
  if (!Array.isArray(value)) return undefined
  const out = []
  for (const entry of value.slice(0, 24)) {
    if (typeof entry !== 'object' || entry === null) return undefined
    const label = typeof entry.label === 'string' ? entry.label.slice(0, 40) : ''
    const command = typeof entry.command === 'string' ? entry.command.slice(0, 200) : ''
    if (label === '' || command === '') return undefined
    out.push({ label, command })
  }
  return out
}

/**
 * Validate persisted jobs, dropping the ones this version cannot read.
 * @param {unknown} value raw `jobs` array.
 * @returns {object[]} valid jobs.
 */
function sanitizeJobs(value) {
  if (!Array.isArray(value)) return []
  const out = []
  for (const entry of value.slice(0, 50)) {
    const result = validateJob(entry, typeof entry?.id === 'string' ? entry.id : undefined)
    if (!result.ok) continue
    const job = result.job
    job.enabled = entry.enabled !== false
    job.lastRunAt = Number.isFinite(entry.lastRunAt) ? entry.lastRunAt : null
    job.lastResult = typeof entry.lastResult === 'string' ? entry.lastResult : null
    job.runCount = Number.isFinite(entry.runCount) ? entry.runCount : 0
    out.push(job)
  }
  return out
}

/** Read the persisted state, tolerating absence and corruption. */
function loadState() {
  for (const dir of stateDirCandidates()) {
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'))
      return {
        serverDir: typeof raw.serverDir === 'string' && raw.serverDir !== '' ? raw.serverDir : null,
        quickCommands: sanitizeQuickCommands(raw.quickCommands) ?? DEFAULT_QUICK_COMMANDS,
        pid: Number.isInteger(raw.pid) && raw.pid > 0 ? raw.pid : null,
        settings: sanitizeSettings(raw.settings, DEFAULT_SETTINGS),
        jobs: sanitizeJobs(raw.jobs),
      }
    } catch {
      // Missing or unreadable here: try the next candidate.
    }
  }
  return { serverDir: null, quickCommands: DEFAULT_QUICK_COMMANDS, pid: null, settings: { ...DEFAULT_SETTINGS }, jobs: [] }
}

/** Persist the state atomically into the first writable candidate. */
function saveState(state) {
  let lastError
  for (const dir of stateDirCandidates()) {
    try {
      fs.mkdirSync(dir, { recursive: true })
      const file = path.join(dir, 'state.json')
      const temp = `${file}.${process.pid}`
      fs.writeFileSync(temp, JSON.stringify(state, null, 2))
      fs.renameSync(temp, file)
      return
    } catch (error) {
      lastError = error
    }
  }
  throw lastError ?? new Error('no writable state directory')
}

/* ------------------------------------------------------------------ *
 * Output capture
 * ------------------------------------------------------------------ */

/**
 * Split captured chunks into lines; the trailing partial line is kept in
 * `rest` until its newline arrives.
 */
function splitLines(buffer, chunk) {
  const text = buffer + chunk
  const parts = text.split(/\r\n|\n/)
  const rest = parts.pop() ?? ''
  return { lines: parts, rest }
}

/**
 * Buffered append-only console log with one rotated generation.
 *
 * Only active when `persistLog` is on: it exists so a long-running session can
 * be inspected after a Harness restart, and it is bounded to two files.
 */
class LogSink {
  /**
   * @param {string} file absolute log path.
   * @param {number} maxBytes rotation threshold.
   */
  constructor(file, maxBytes) {
    this.file = file
    this.maxBytes = maxBytes
    this.pending = []
    this.timer = null
    this.size = 0
    try {
      this.size = fs.statSync(file).size
    } catch {
      this.size = 0
    }
  }

  /** Queue one line for the next flush. */
  write(line) {
    this.pending.push(line)
    if (this.pending.length > 500) this.flush()
    if (this.timer === null) {
      this.timer = setTimeout(() => {
        this.timer = null
        this.flush()
      }, 400)
      this.timer.unref?.()
    }
  }

  /** Append queued lines and rotate when the file is over its cap. */
  flush() {
    if (this.pending.length === 0) return
    const chunk = `${this.pending.join('\n')}\n`
    this.pending = []
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true })
      fs.appendFileSync(this.file, chunk)
      this.size += Buffer.byteLength(chunk)
      if (this.size > this.maxBytes) {
        fs.renameSync(this.file, `${this.file}.1`)
        this.size = 0
      }
    } catch {
      // A failed log write must never break the console.
    }
  }

  /** Flush and stop the timer. */
  close() {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
    this.flush()
  }
}

/* ------------------------------------------------------------------ *
 * RCON
 * ------------------------------------------------------------------ */

/**
 * Minimal Source RCON client, used only when the panel does not own the
 * server's stdin (a process started outside the Harness) and the user enabled
 * RCON in settings.
 */
class RconClient {
  constructor(options) {
    this.host = options.host
    this.port = options.port
    this.password = options.password
    this.socket = null
    this.buffer = Buffer.alloc(0)
    this.nextId = 1
    this.pending = new Map()
  }

  /** Open the TCP connection. */
  connect() {
    return new Promise((resolve, reject) => {
      const socket = net.createConnection({ host: this.host, port: this.port })
      this.socket = socket
      const fail = (error) => {
        socket.destroy()
        reject(error instanceof Error ? error : new Error(String(error)))
      }
      socket.setTimeout(5000, () => fail(new Error('RCON connect timed out')))
      socket.once('error', fail)
      socket.once('connect', () => {
        socket.setTimeout(0)
        socket.removeListener('error', fail)
        socket.on('data', (chunk) => this.onData(chunk))
        socket.on('error', () => {})
        resolve()
      })
    })
  }

  /** Split incoming bytes into protocol packets. */
  onData(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk])
    while (this.buffer.length >= 4) {
      const length = this.buffer.readInt32LE(0)
      if (this.buffer.length < 4 + length) return
      const body = this.buffer.subarray(4, 4 + length)
      this.buffer = this.buffer.subarray(4 + length)
      if (body.length < 8) continue
      const id = body.readInt32LE(0)
      const payload = body.subarray(8, body.length - 2).toString('utf8')
      if (id === -1) {
        // The protocol answers a failed authentication with id -1.
        this.lastAuthFailed = true
        for (const [pendingId, pendingWaiter] of this.pending) {
          clearTimeout(pendingWaiter.timer)
          pendingWaiter.resolve('')
          this.pending.delete(pendingId)
        }
        continue
      }
      const waiter = this.pending.get(id)
      if (waiter !== undefined) {
        waiter.chunks.push(payload)
        clearTimeout(waiter.timer)
        waiter.timer = setTimeout(() => {
          this.pending.delete(id)
          waiter.resolve(waiter.chunks.join(''))
        }, 150)
        waiter.timer.unref?.()
      }
    }
  }

  /** Send one packet and resolve with its response text. */
  send(type, payload) {
    const id = this.nextId++
    const body = Buffer.from(payload, 'utf8')
    const packet = Buffer.alloc(14 + body.length)
    packet.writeInt32LE(10 + body.length, 0)
    packet.writeInt32LE(id, 4)
    packet.writeInt32LE(type, 8)
    body.copy(packet, 12)
    packet.writeInt16LE(0, 12 + body.length)
    return new Promise((resolve, reject) => {
      const waiter = { chunks: [], resolve, timer: null }
      this.pending.set(id, waiter)
      setTimeout(() => {
        if (this.pending.delete(id)) reject(new Error('RCON response timed out'))
      }, 5000).unref?.()
      try {
        this.socket.write(packet)
      } catch (error) {
        this.pending.delete(id)
        reject(error)
      }
    })
  }

  /** Authenticate; rejects on a wrong password. */
  async authenticate() {
    this.lastAuthFailed = false
    const reply = await this.send(3, this.password)
    if (this.lastAuthFailed) throw new Error('RCON authentication failed (check settings.rcon.password)')
    return reply
  }

  /** Run one command. */
  async command(text) {
    const reply = await this.send(2, text)
    return reply
  }

  /** Close the socket. */
  close() {
    for (const waiter of this.pending.values()) {
      clearTimeout(waiter.timer)
      waiter.resolve('')
    }
    this.pending.clear()
    try {
      this.socket?.destroy()
    } catch {
      // Already gone.
    }
    this.socket = null
  }
}

/* ------------------------------------------------------------------ *
 * Launch detection
 * ------------------------------------------------------------------ */

class LaunchError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

/**
 * Decide how to launch the server in `dir`.
 *
 * Order: explicit `launchCommand` config, a Pumpkin binary, a Java jar, then a
 * start script. Pumpkin ships as `pumpkin`, `pumpkin-X64-Linux`, or similar.
 * @param {string} dir absolute server directory.
 * @param {object} config plugin config.
 * @returns {{ kind: string, command: string, args: string[], shell: boolean, display: string }}
 */
function detectLaunch(dir, config) {
  if (typeof config.launchCommand === 'string' && config.launchCommand.trim() !== '') {
    return { kind: 'custom', command: config.launchCommand.trim(), args: [], shell: true, display: config.launchCommand.trim() }
  }
  const entries = fs.readdirSync(dir, { withFileTypes: true })
  const win = process.platform === 'win32'
  // Pumpkin binary: name starts with "pumpkin", is a plain file, and looks executable.
  const pumpkin = entries
    .filter((entry) => entry.isFile() && /^pumpkin/i.test(entry.name))
    .filter((entry) => (win ? /\.exe$/i.test(entry.name) : !/\.[a-z0-9]{1,5}$/i.test(entry.name)))
    .find((entry) => {
      try {
        fs.accessSync(path.join(dir, entry.name), win ? fs.constants.F_OK : fs.constants.X_OK)
        return true
      } catch {
        return false
      }
    })
  if (pumpkin !== undefined) {
    return { kind: 'pumpkin', command: path.join(dir, pumpkin.name), args: [], shell: false, display: `./${pumpkin.name}` }
  }
  // Java server: server.jar first, then any other jar.
  const jars = entries.filter((entry) => entry.isFile() && /\.jar$/i.test(entry.name)).map((entry) => entry.name)
  const jar = jars.includes('server.jar') ? 'server.jar' : jars.sort()[0]
  if (jar !== undefined) {
    const java = typeof config.javaCommand === 'string' && config.javaCommand.trim() !== '' ? config.javaCommand.trim() : 'java'
    return { kind: 'java', command: java, args: ['-jar', jar, 'nogui'], shell: false, display: `${java} -jar ${jar} nogui` }
  }
  // Start script.
  const script = win
    ? ['start.bat', 'run.bat'].find((name) => entries.some((entry) => entry.isFile() && entry.name.toLowerCase() === name))
    : ['start.sh', 'run.sh'].find((name) => entries.some((entry) => entry.isFile() && entry.name === name))
  if (script !== undefined) {
    return win
      ? { kind: 'script', command: 'cmd', args: ['/c', script], shell: false, display: script }
      : { kind: 'script', command: 'bash', args: [script], shell: false, display: `bash ${script}` }
  }
  throw new LaunchError('no-launcher', `no Pumpkin binary, server jar, or start script found in ${dir}`)
}

/* ------------------------------------------------------------------ *
 * Helpers
 * ------------------------------------------------------------------ */

/** Wrap a successful route/tool result. */
function ok(value) {
  return { ok: true, value }
}

/** Wrap a failed route/tool result. */
function fail(code, message) {
  return { ok: false, error: { code, message } }
}

/** Format a millisecond duration as `1h 02m` / `12m 04s` / `8s`. */
function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '—'
  const seconds = Math.floor(ms / 1000)
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ${String(seconds % 60).padStart(2, '0')}s`
  const hours = Math.floor(minutes / 60)
  return `${hours}h ${String(minutes % 60).padStart(2, '0')}m`
}

/**
 * Probe whether something already listens on a TCP port.
 * @param {number} port port number.
 * @param {number} timeout connect timeout in ms.
 * @returns {Promise<boolean>} true when a connection succeeded.
 */
function probePort(port, timeout = 400) {
  return new Promise((resolve) => {
    if (!Number.isInteger(port) || port <= 0) {
      resolve(false)
      return
    }
    const socket = net.createConnection({ host: '127.0.0.1', port })
    let settled = false
    const finish = (open) => {
      if (settled) return
      settled = true
      socket.destroy()
      resolve(open)
    }
    socket.setTimeout(timeout, () => finish(false))
    socket.once('connect', () => finish(true))
    socket.once('error', () => finish(false))
  })
}

/** Strip the leading slash from a chat-style command. */
function normalizeCommand(text) {
  return String(text ?? '').trim().replace(/^\//, '')
}

/* ------------------------------------------------------------------ *
 * Manager
 * ------------------------------------------------------------------ */

class McServerManager {
  constructor() {
    const saved = loadState()
    /** @type {string|null} */
    this.serverDir = saved.serverDir
    this.quickCommands = saved.quickCommands
    this.settings = saved.settings
    this.jobs = saved.jobs
    /** @type {'stopped'|'starting'|'running'|'stopping'} */
    this.phase = 'stopped'
    /** @type {import('node:child_process').ChildProcess|null} */
    this.child = null
    this.pid = null
    this.startedAt = null
    this.readyAt = null
    this.ready = false
    /** @type {{ code: number|null, signal: string|null, at: number }|null} */
    this.lastExit = null
    this.launchDisplay = null
    this.launchKind = null
    this.restartPending = false
    /** @type {Error|null} */
    this.lastError = null
    this.intentionalStop = false
    this.restartAttempts = 0
    // Console buffer: monotonic seq, ring-capped, ANSI preserved.
    this.seq = 0
    /** @type {Array<object>} */
    this.events = []
    /** @type {Set<() => void>} */
    this.waiters = new Set()
    this.stopTimers = []
    this.readyTimer = null
    this.readyDeadline = null
    // Performance samples and player state.
    this.perfSamples = []
    /** @type {object|null} */
    this.perfLatest = null
    this.prevTicks = null
    this.perfTimer = null
    this.playerTimer = null
    this.players = { online: null, max: null, names: [], at: null }
    this.maxPlayersFromProperties = null
    this.xmx = null
    // Error inbox.
    /** @type {Map<string, object>} */
    this.errorGroups = new Map()
    /** @type {object|null} */
    this.capture = null
    // Scheduled jobs.
    this.jobTimer = null
    this.jobRunning = false
    // Log sink (opt-in).
    /** @type {LogSink|null} */
    this.logSink = null
    // Plugin names for error attribution.
    this.knownPlugins = []
    // Host context, set by apply().
    this.host = null
    this.config = {}
    // A server process recorded by a previous run (or a replaced module) that
    // this manager does not own: surfaced so the panel can end it explicitly.
    this.statePid = saved.pid ?? null
    /** @type {{ pid: number }|null} */
    this.orphan = null
    this.checkOrphan()
    this.refreshKnownPlugins()
    this.applySettingsSideEffects()
    this.driveJobs()
  }

  /** Fill in fields and timers this class added after the live instance was built. */
  migrate() {
    const saved = loadState()
    this.settings ??= saved.settings
    this.jobs ??= saved.jobs
    this.ready ??= this.phase === 'running'
    this.readyAt ??= null
    this.intentionalStop ??= false
    this.restartAttempts ??= 0
    this.stopTimers ??= []
    this.readyTimer ??= null
    this.readyDeadline ??= null
    this.perfSamples ??= []
    this.perfLatest ??= null
    this.prevTicks ??= null
    this.perfTimer ??= null
    this.playerTimer ??= null
    this.players ??= { online: null, max: null, names: [], at: null }
    this.maxPlayersFromProperties ??= this.serverDir === null ? null : this.readServerProperties().maxPlayers
    this.errorGroups ??= new Map()
    this.capture ??= null
    this.jobTimer ??= null
    this.jobRunning ??= false
    this.logSink ??= null
    this.knownPlugins ??= []
    this.xmx ??= null
    this.host ??= null
    this.refreshKnownPlugins()
    this.applySettingsSideEffects()
    // The previous module's closures still own this child's streams; replace
    // them so the current implementation ingests output, parses the player
    // count, collects failures, and applies the exit policy.
    const child = this.child
    if (child !== null && child !== undefined && typeof child.removeAllListeners === 'function') {
      for (const name of ['stdout', 'stderr']) {
        const stream = child[name]
        if (stream === null || stream === undefined || typeof stream.removeAllListeners !== 'function') continue
        stream.removeAllListeners('data')
        stream.removeAllListeners('end')
        this.attachOutput(child, name)
      }
      if (child.stdin !== null && child.stdin !== undefined && typeof child.stdin.on === 'function') {
        if (typeof child.stdin.removeAllListeners === 'function') child.stdin.removeAllListeners('error')
        child.stdin.on('error', () => {}) // EPIPE while the server is exiting is expected.
      }
      child.removeAllListeners('spawn')
      child.removeAllListeners('error')
      child.removeAllListeners('exit')
      this.attachLifecycle(child)
      if (this.phase === 'starting') this.watchReadiness()
    }
  }

  /* ---------------- settings and bindings ---------------- */

  /** Settings with the RCON password masked, for the panel. */
  publicSettings() {
    return { ...this.settings, rcon: { ...this.settings.rcon, password: this.settings.rcon.password === '' ? '' : '••••••' } }
  }

  /**
   * Patch settings, persist, and restart the background timers they control.
   * @param {object} patch partial settings.
   */
  updateSettings(patch) {
    const next = sanitizeSettings(patch, this.settings)
    if (next.rcon.password === '••••••') next.rcon.password = this.settings.rcon.password
    this.settings = next
    this.persist()
    this.applySettingsSideEffects()
    this.pushState()
    return ok(this.status())
  }

  /** (Re)start or stop the optional background timers for the current settings. */
  applySettingsSideEffects() {
    if (this.settings.metrics) this.startMetrics()
    else this.stopMetrics()
    if (this.settings.playerPoll) this.startPlayerPoll()
    else this.stopPlayerPoll()
    this.syncLogSink()
    this.driveJobs()
  }

  /** Read plugin jar names so error groups can name the owning plugin. */
  refreshKnownPlugins() {
    if (this.serverDir === null) {
      this.knownPlugins = []
      return
    }
    try {
      const dir = path.join(this.serverDir, 'plugins')
      const names = fs.readdirSync(dir).filter((file) => /\.jar$/i.test(file))
      this.knownPlugins = pluginNamesFromJars(names)
    } catch {
      this.knownPlugins = []
    }
  }

  /** Read `max-players` and `server-port` from server.properties. */
  readServerProperties() {
    const result = { port: 25565, maxPlayers: null }
    if (this.serverDir === null) return result
    try {
      const raw = fs.readFileSync(path.join(this.serverDir, 'server.properties'), 'utf8')
      for (const line of raw.split(/\r?\n/)) {
        const match = /^([\w.-]+)\s*=\s*(.*)$/.exec(line.trim())
        if (match === null) continue
        if (match[1] === 'server-port' && Number.isInteger(Number(match[2]))) result.port = Number(match[2])
        if (match[1] === 'max-players' && Number.isInteger(Number(match[2]))) result.maxPlayers = Number(match[2])
      }
    } catch {
      // No server.properties: keep the defaults.
    }
    return result
  }

  /**
   * Re-validate the recorded process: an alive process whose command line
   * looks like a server launch is reported as an unmanaged orphan; a dead or
   * reused pid clears the record.
   * @returns {{ pid: number }|null} the live orphan, if any.
   */
  checkOrphan() {
    const pid = this.statePid
    if (pid === null || pid === this.pid) return this.orphan
    let alive = false
    let matches = false
    try {
      process.kill(pid, 0)
      alive = true
      try {
        const cmdline = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8')
        matches = cmdline.includes('pumpkin') || cmdline.includes('.jar') || cmdline.includes('start.sh')
          || cmdline.includes('run.sh') || cmdline.includes('start.bat') || cmdline.includes('run.bat')
          || (this.serverDir !== null && cmdline.includes(this.serverDir))
      } catch {
        // No /proc (non-Linux): fall back to the alive check alone.
        matches = true
      }
    } catch {
      alive = false
    }
    if (alive && matches) {
      this.orphan = { pid }
      return this.orphan
    }
    this.orphan = null
    if (!alive) {
      this.statePid = null
      this.persist()
    }
    return null
  }

  /**
   * End an unmanaged leftover server process: SIGINT first (the servers' own
   * graceful shutdown), escalating to SIGTERM when it ignores it.
   */
  async dropOrphan() {
    this.checkOrphan()
    const orphan = this.orphan
    if (orphan === null) return fail('not-running', 'no leftover server process to end')
    this.push({ type: 'line', stream: 'system', code: 'line.drop-orphan', params: { pid: String(orphan.pid) }, text: `[mc-server-console] ending leftover server process (pid ${orphan.pid})` })
    try {
      process.kill(orphan.pid, 'SIGINT')
    } catch (error) {
      return fail('not-running', `could not signal pid ${orphan.pid}: ${error.message}`)
    }
    for (let i = 0; i < 40; i++) {
      await new Promise((resolve) => setTimeout(resolve, 250))
      try {
        process.kill(orphan.pid, 0)
      } catch {
        this.orphan = null
        this.statePid = null
        this.persist()
        this.pushState()
        return ok(this.status())
      }
    }
    try {
      process.kill(orphan.pid, 'SIGTERM')
    } catch {
      // Already gone between the probes.
      this.orphan = null
      this.statePid = null
      this.persist()
      this.pushState()
      return ok(this.status())
    }
    await new Promise((resolve) => setTimeout(resolve, 2000))
    this.checkOrphan()
    if (this.orphan !== null) return fail('spawn-failed', `pid ${orphan.pid} is still running; end it manually`)
    this.statePid = null
    this.persist()
    this.pushState()
    return ok(this.status())
  }

  /** Summary of scheduled jobs for the panel. */
  jobSummaries() {
    return this.jobs.map((job) => ({
      id: job.id,
      title: job.title,
      enabled: job.enabled,
      trigger: job.trigger,
      agent: job.agent,
      actions: job.actions,
      nextRunAt: job.nextRunAt ?? nextRunOf(job, Date.now(), job.lastRunAt),
      lastRunAt: job.lastRunAt,
      lastResult: job.lastResult,
      runCount: job.runCount,
    }))
  }

  /** Host services the panel can rely on for agent tasks. */
  capabilities() {
    const ctx = this.host
    const hasController = ctx !== null && typeof ctx.get === 'function' && ctx.get('sessionController') !== undefined
    return {
      agent: hasController,
      rcon: this.settings.rcon.enabled,
      backup: true,
      persistLog: this.settings.persistLog,
    }
  }

  /** Snapshot for the panel and the tool (no live handles). */
  status() {
    this.checkOrphan()
    const uptimeMs = this.startedAt === null ? null : Date.now() - this.startedAt
    return {
      bound: this.serverDir !== null,
      dir: this.serverDir,
      phase: this.phase,
      ready: this.ready,
      kind: this.launchKind,
      launch: this.launchDisplay,
      pid: this.pid,
      startedAt: this.startedAt,
      readyAt: this.readyAt,
      uptimeMs,
      uptime: uptimeMs === null ? null : formatDuration(uptimeMs),
      players: { ...this.players, max: this.players.max ?? this.maxPlayersFromProperties },
      perf: this.perfLatest,
      lastExit: this.lastExit,
      lastError: this.lastError ? this.lastError.message : null,
      quickCommands: this.quickCommands,
      orphan: this.orphan,
      logLines: this.events.filter((event) => event.type !== 'state' && event.type !== 'perf').length,
      cursor: this.seq,
      settings: this.publicSettings(),
      defaults: DEFAULT_SETTINGS,
      jobs: this.jobSummaries(),
      errors: { groups: this.errorGroups.size, total: [...this.errorGroups.values()].reduce((sum, group) => sum + group.count, 0) },
      capabilities: this.capabilities(),
      maxPlayers: this.maxPlayersFromProperties,
    }
  }

  /* ---------------- event stream ---------------- */

  /** Push one event and wake long-pollers. */
  push(event) {
    const seq = ++this.seq
    const full = { seq, time: Date.now(), ...event }
    this.events.push(full)
    if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS)
    for (const wake of [...this.waiters]) wake()
    return full
  }

  /** Push a state-change event carrying the full snapshot. */
  pushState() {
    this.push({ type: 'state', state: this.status() })
  }

  /**
   * Events after `since`, with overflow reporting when the ring dropped some.
   * @returns {{ events: object[], cursor: number, overflow: boolean, state: object }}
   */
  eventsAfter(since) {
    const known = Number.isFinite(since) ? since : 0
    const oldest = this.events.length > 0 ? this.events[0].seq : this.seq + 1
    const events = this.events.filter((event) => event.seq > known)
    return {
      events,
      cursor: events.length > 0 ? events[events.length - 1].seq : known,
      overflow: known > 0 && known < oldest - 1,
      state: this.status(),
    }
  }

  /**
   * Long-poll for events after `since`; resolves immediately when any exist.
   * @param {number} since last seen sequence.
   * @param {number} waitMs maximum wait, capped at 25s.
   * @param {AbortSignal} [signal] request cancellation.
   */
  async waitEvents(since, waitMs, signal) {
    const take = () => this.eventsAfter(since)
    const result = take()
    if (result.events.length > 0 || waitMs <= 0) return result
    return await new Promise((resolve) => {
      let settled = false
      const finish = () => {
        if (settled) return
        settled = true
        this.waiters.delete(wake)
        clearTimeout(timer)
        signal?.removeEventListener('abort', finish)
        resolve(take())
      }
      const wake = () => finish()
      const timer = setTimeout(finish, Math.min(waitMs, 25000))
      timer.unref?.()
      this.waiters.add(wake)
      signal?.addEventListener('abort', finish, { once: true })
    })
  }

  /* ---------------- bind / persist ---------------- */

  /** Bind a server directory; refused while a server is running. */
  bind(dir) {
    if (this.child !== null) return fail('already-running', 'stop the server before binding another directory')
    if (typeof dir !== 'string' || dir.trim() === '') return fail('bad-request', 'a directory path is required')
    const resolved = path.resolve(dir.trim())
    let stat
    try {
      stat = fs.statSync(resolved)
    } catch {
      return fail('invalid-dir', `directory does not exist: ${resolved}`)
    }
    if (!stat.isDirectory()) return fail('invalid-dir', `not a directory: ${resolved}`)
    let launch
    try {
      launch = detectLaunch(resolved, this.config ?? {})
    } catch (error) {
      return fail(error instanceof LaunchError ? error.code : 'invalid-dir', error.message)
    }
    this.serverDir = resolved
    this.launchKind = launch.kind
    this.launchDisplay = launch.display
    this.lastError = null
    this.startedAt = null
    this.readyAt = null
    this.ready = false
    this.lastExit = null
    this.players = { online: null, max: null, names: [], at: null }
    this.perfSamples = []
    this.perfLatest = null
    this.maxPlayersFromProperties = this.readServerProperties().maxPlayers
    this.refreshKnownPlugins()
    this.persist()
    this.syncLogSink()
    this.samplePerf()
    this.pushState()
    return ok(this.status())
  }

  /** Persist binding state, settings, and jobs; failures never throw into routes. */
  persist() {
    try {
      saveState({
        serverDir: this.serverDir,
        quickCommands: this.quickCommands,
        pid: this.statePid,
        settings: this.settings,
        jobs: this.jobs.map((job) => ({
          id: job.id,
          title: job.title,
          trigger: job.trigger,
          actions: job.actions,
          agent: job.agent,
          enabled: job.enabled,
          createdAt: job.createdAt,
          lastRunAt: job.lastRunAt,
          lastResult: job.lastResult,
          runCount: job.runCount,
        })),
      })
    } catch (error) {
      this.push({ type: 'line', stream: 'system', code: 'line.state-save-failed', params: { message: error.message }, text: `[mc-server-console] could not save binding state: ${error.message}` })
    }
  }

  /** Replace the quick-command chips. */
  setQuickCommands(value) {
    const sanitized = sanitizeQuickCommands(value)
    if (sanitized === undefined) return fail('bad-request', 'quickCommands must be a list of { label, command } entries')
    this.quickCommands = sanitized
    this.persist()
    this.pushState()
    return ok(this.status())
  }

  /* ---------------- log sink ---------------- */

  /** Keep the optional console log file in sync with the persistLog setting. */
  syncLogSink() {
    const wanted = this.settings.persistLog && this.serverDir !== null
    if (!wanted) {
      if (this.logSink !== null) {
        this.logSink.close()
        this.logSink = null
      }
      return
    }
    const file = path.join(stateDirCandidates()[0], `console-${path.basename(this.serverDir)}.log`)
    if (this.logSink !== null && this.logSink.file === file) return
    if (this.logSink !== null) this.logSink.close()
    this.logSink = new LogSink(file, this.settings.persistLogMaxBytes)
    this.logSink.file = file
  }

  /* ---------------- readiness ---------------- */

  /** Mark the server ready once, then hand control to the normal running state. */
  markReady(source) {
    if (this.ready) return
    this.ready = true
    this.phase = 'running'
    this.readyAt = Date.now()
    this.restartAttempts = 0
    if (this.readyTimer !== null) {
      clearTimeout(this.readyTimer)
      this.readyTimer = null
    }
    const elapsed = this.startedAt === null ? '—' : formatDuration(Date.now() - this.startedAt)
    this.push({ type: 'line', stream: 'system', code: 'line.ready', params: { elapsed, source }, text: `[mc-server-console] server is ready (${elapsed}, via ${source})` })
    this.pushState()
  }

  /** Poll the server port until it accepts connections or the deadline passes. */
  watchReadiness() {
    if (this.readyDeadline !== null) clearTimeout(this.readyDeadline)
    const port = this.readServerProperties().port
    const deadline = Date.now() + this.settings.readyTimeoutMs
    const tick = async () => {
      if (this.child === null || this.ready) return
      if (await probePort(port, 400)) {
        this.markReady(`port ${port}`)
        return
      }
      if (Date.now() > deadline) {
        this.push({ type: 'line', stream: 'system', code: 'line.ready-timeout', params: { seconds: String(Math.round(this.settings.readyTimeoutMs / 1000)) }, text: '[mc-server-console] readiness timed out; treating the process as started' })
        this.ready = true
        this.readyAt = Date.now()
        this.pushState()
        return
      }
      setTimeout(tick, 700)
    }
    this.readyDeadline = setTimeout(tick, 500)
    this.readyDeadline.unref?.()
  }

  /* ---------------- perf / players ---------------- */

  /** Start the metric sampler. */
  startMetrics() {
    if (this.perfTimer !== null) return
    this.perfTimer = setInterval(() => this.samplePerf(), this.settings.metricsIntervalMs)
    this.perfTimer.unref?.()
    this.samplePerf()
  }

  /** Stop the metric sampler. */
  stopMetrics() {
    if (this.perfTimer !== null) clearInterval(this.perfTimer)
    this.perfTimer = null
  }

  /** Sample CPU/RSS/threads/disk for the managed (or leftover) process. */
  samplePerf() {
    const pid = this.pid ?? this.orphan?.pid ?? null
    const sample = pid === null
      ? { pid: null, alive: false, cpu: null, rss: null, threads: null, at: Date.now(), ticks: null }
      : sampleProcess(pid, this.prevTicks)
    this.prevTicks = sample.ticks ?? this.prevTicks
    const disk = this.serverDir === null ? null : diskFree(this.serverDir)
    if (this.xmx === null && pid !== null) {
      this.xmx = parseXmx(this.launchDisplay) ?? readXmxFromCmdline(pid)
    }
    const latest = {
      pid: sample.pid,
      alive: sample.alive,
      cpu: sample.cpu,
      rss: sample.rss,
      threads: sample.threads,
      at: sample.at,
      xmx: this.xmx,
      diskFree: disk?.free ?? null,
      diskTotal: disk?.total ?? null,
      players: this.players.online,
      maxPlayers: this.players.max ?? this.maxPlayersFromProperties,
    }
    this.perfLatest = latest
    this.perfSamples.push(latest)
    if (this.perfSamples.length > MAX_PERF_SAMPLES) this.perfSamples.splice(0, this.perfSamples.length - MAX_PERF_SAMPLES)
    this.push({ type: 'perf', perf: latest })
  }

  /** Sample history for the perf tab. */
  perfData(since) {
    const from = Number.isFinite(since) ? since : 0
    return { samples: this.perfSamples.filter((sample) => sample.at > from), latest: this.perfLatest, state: this.status() }
  }

  /** Start the periodic `list` command used for the player counter. */
  startPlayerPoll() {
    if (this.playerTimer !== null) return
    this.playerTimer = setInterval(() => {
      if (this.child === null || !this.ready) return
      this.sendRaw('list', true)
    }, this.settings.playerPollMs)
    this.playerTimer.unref?.()
  }

  /** Stop the periodic `list` command. */
  stopPlayerPoll() {
    if (this.playerTimer !== null) clearInterval(this.playerTimer)
    this.playerTimer = null
  }

  /**
   * Parse a `list` reply into the player counter.
   * @param {string} plain line without ANSI.
   */
  parsePlayers(plain) {
    const ofMax = /There are (\d+) of a max of (\d+) players online:?\s*(.*)$/i.exec(plain)
    const outOf = /There are (\d+) out of maximum (\d+) players online:?\s*(.*)$/i.exec(plain)
    const match = ofMax ?? outOf
    if (match === null) return
    const online = Number(match[1])
    const max = Number(match[2])
    const names = (match[3] ?? '').split(/,\s*/).map((name) => name.trim()).filter((name) => name !== '')
    this.players = { online, max, names, at: Date.now() }
    this.pushState()
  }

  /* ---------------- logging / errors ---------------- */

  /**
   * Ingest one captured line: buffer it, feed the log sink, detect readiness,
   * refresh the player counter, and update the error inbox.
   * @param {string} text raw line (ANSI preserved).
   * @param {string} stream stdout | stderr.
   */
  ingestLine(text, stream) {
    const meta = parseMeta(text)
    this.push({ type: 'line', stream, text, level: meta.level ?? null })
    if (this.logSink !== null) this.logSink.write(text)
    const plain = stripAnsi(text)
    if (/Done \(|\d+\.\d+s\)! For help/.test(plain)) this.markReady('log line')
    this.parsePlayers(plain)
    if (this.settings.errorCollection) this.collectError(text, plain, stream)
  }

  /**
   * Group one failure line and its stack into the error inbox.
   * @param {string} raw line as captured.
   * @param {string} plain line without ANSI.
   * @param {string} stream stdout | stderr.
   */
  collectError(raw, plain, stream) {
    if (stream === 'system') return
    const continuation = isStackContinuation(raw)
    if (continuation && this.capture !== null) {
      if (this.capture.group.stack.length < MAX_STACK_LINES) this.capture.group.stack.push(stripAnsi(raw).slice(0, 400))
      this.capture.at = Date.now()
      return
    }
    // A JVM exception header right after a failure line belongs to that failure:
    // servers print `[ERROR]: could not load x` and the exception on its own line.
    if (isExceptionHeader(raw) && this.capture !== null && Date.now() - this.capture.at < 5000) {
      const group = this.capture.group
      if (group.stack.length < MAX_STACK_LINES) group.stack.push(stripAnsi(raw).slice(0, 400))
      if (group.cause === 'other' || group.cause === null) {
        const cause = causeOf(raw)
        if (cause !== null) group.cause = cause
      }
      this.capture.at = Date.now()
      return
    }
    const classified = classifyLine(raw, this.knownPlugins)
    if (!classified.isError) {
      if (!continuation) this.capture = null
      return
    }
    let group = this.errorGroups.get(classified.key)
    if (group === undefined) {
      group = {
        key: classified.key,
        plugin: classified.plugin,
        cause: classified.cause ?? 'other',
        level: classified.level,
        message: classified.message,
        count: 0,
        firstSeen: Date.now(),
        lastSeen: Date.now(),
        samples: [],
        stack: [],
      }
      this.errorGroups.set(classified.key, group)
    }
    group.count += 1
    group.lastSeen = Date.now()
    group.level = classified.level
    if (group.samples.length < MAX_SAMPLES_PER_GROUP) group.samples.push({ time: Date.now(), text: stripAnsi(raw).slice(0, 400) })
    this.trimErrorGroups()
    this.capture = { group, at: Date.now() }
  }

  /** Evict the oldest error groups past the retention cap. */
  trimErrorGroups() {
    const cap = this.settings.errorRetention
    if (this.errorGroups.size <= cap) return
    const ordered = [...this.errorGroups.values()].sort((a, b) => a.lastSeen - b.lastSeen)
    for (const group of ordered.slice(0, this.errorGroups.size - cap)) this.errorGroups.delete(group.key)
  }

  /** Error groups, newest first, with their collected stacks. */
  errorList() {
    return [...this.errorGroups.values()]
      .sort((a, b) => b.lastSeen - a.lastSeen)
      .map((group) => ({
        key: group.key,
        plugin: group.plugin,
        cause: group.cause,
        level: group.level,
        message: group.message,
        count: group.count,
        firstSeen: group.firstSeen,
        lastSeen: group.lastSeen,
        samples: group.samples,
        stack: group.stack.slice(0, 24),
      }))
  }

  /** Empty the error inbox. */
  clearErrors() {
    this.errorGroups.clear()
    this.capture = null
    this.pushState()
    return ok({ cleared: true })
  }

  /**
   * Prompt text handed to a fresh agent session for one error group.
   * @param {object[]} groups groups to describe.
   * @returns {string} prompt.
   */
  errorPrompt(groups) {
    const status = this.status()
    const blocks = groups.map((group, index) => {
      const sample = group.samples.map((entry) => entry.text).join('\n')
      const stack = group.stack.length > 0 ? `\n堆栈片段:\n${group.stack.join('\n')}` : ''
      return [
        `### 错误 ${index + 1}`,
        `- 插件: ${group.plugin ?? '未识别'}`,
        `- 分类: ${group.cause}`,
        `- 级别: ${group.level}`,
        `- 出现次数: ${group.count}`,
        `- 首次: ${new Date(group.firstSeen).toLocaleString('zh-CN')}`,
        `- 最近: ${new Date(group.lastSeen).toLocaleString('zh-CN')}`,
        `- 消息: ${group.message}`,
        '示例日志:',
        '```',
        sample,
        '```' + stack,
      ].join('\n')
    })
    return [
      '你是 Minecraft 服务端与插件排障工程师。请分析下面从服务器控制台收集到的报错，并给出解决方案与执行计划。',
      '',
      `服务器目录: ${status.dir ?? '（未绑定）'}`,
      `启动方式: ${status.launch ?? '未知'}`,
      `当前状态: ${status.phase}${status.ready ? '（已就绪）' : ''}`,
      `在线人数: ${status.players.online ?? '未知'}/${status.players.max ?? '未知'}`,
      '',
      blocks.join('\n\n'),
      '',
      '要求:',
      '1. 先判断根因（结合插件名、分类与堆栈），说明判断依据；',
      '2. 给出可执行的修复步骤（改配置 / 换插件版本 / 调整 JVM 参数 / 临时禁用插件等），标注每步的风险与回滚方式；',
      '3. 给出验证方式：需要重启还是热加载，重启后应观察哪几行日志；',
      '4. 如果需要修改文件，说明具体路径与改动内容；可用 mc_server 工具读取日志、发送指令或重启服务器。',
    ].join('\n')
  }

  /* ---------------- agent tasks ---------------- */

  /**
   * Create a new conversation with `prompt` as its first user message.
   *
   * Uses the Host's own Session service so the task shows up in the sidebar
   * like any other conversation. Degrades to a clear error when the service is
   * unavailable (Host-only deployments, tests).
   * @param {{ title?: string, prompt: string, cwd?: string }} request task.
   * @returns {Promise<{ ok: true, value: { sessionId: string, title: string } }|{ ok: false, error: { code: string, message: string } }>}
   */
  async createAgentTask(request) {
    const host = this.host
    if (host === null || typeof host.get !== 'function') return fail('no-agent', 'the Host session service is not available')
    const controller = host.get('sessionController')
    if (controller === undefined || typeof controller.create !== 'function') {
      return fail('no-agent', 'session creation is not available in this Host')
    }
    const sessionId = `session-${randomUUID()}`
    const cwd = (request.cwd ?? this.settings.agentCwd ?? this.serverDir ?? undefined) || undefined
    const title = (request.title ?? 'MC 控制台任务').slice(0, 80)
    try {
      await controller.create({
        sessionId,
        ...(cwd === undefined ? {} : { cwd }),
        ...(this.settings.agentPreset === '' ? {} : { agentPreset: this.settings.agentPreset }),
      })
    } catch (error) {
      return fail('no-agent', `could not create a session: ${error.message}`)
    }
    let agent
    try {
      const resolved = await controller.resolveAgent(sessionId)
      if (resolved !== null && typeof resolved === 'object' && 'error' in resolved) {
        return fail('no-agent', `could not resolve the new session: ${resolved.error.message ?? 'unknown error'}`)
      }
      agent = resolved.agent ?? resolved
    } catch (error) {
      return fail('no-agent', `could not resolve the new session: ${error.message}`)
    }
    const message = {
      id: `msg-${randomUUID()}`,
      role: 'user',
      content: [{ type: 'text', text: request.prompt }],
      source: { kind: 'user' },
    }
    try {
      agent.followup(message)
    } catch (error) {
      return fail('no-agent', `could not enqueue the prompt: ${error.message}`)
    }
    try {
      host.get('sessionTitle')?.rename?.(sessionId, title)
    } catch {
      // Naming is cosmetic.
    }
    try {
      await host.get('sessions')?.flush?.(sessionId)
    } catch {
      // Persistence acknowledgement is not required for the task to start.
    }
    this.push({ type: 'line', stream: 'system', code: 'line.agent-task', params: { title, sessionId }, text: `[mc-server-console] created agent task: ${title} (${sessionId})` })
    return ok({ sessionId, title })
  }

  /* ---------------- launch / stop ---------------- */

  /**
   * Pre-flight checks before spawning: EULA accepted, port free, disk space.
   * @returns {Promise<{ ok: true, warnings: string[] }|{ ok: false, error: { code: string, message: string } }>}
   */
  async preflight() {
    const warnings = []
    const props = this.readServerProperties()
    const eulaPath = path.join(this.serverDir, 'eula.txt')
    try {
      const eula = fs.readFileSync(eulaPath, 'utf8')
      if (/^\s*eula\s*=\s*false\s*$/im.test(eula)) {
        return fail('eula-missing', `EULA is not accepted: set eula=true in ${eulaPath}`)
      }
    } catch {
      warnings.push(`eula.txt missing in ${this.serverDir}`)
    }
    if (await probePort(props.port, 500)) {
      return fail('port-busy', `port ${props.port} is already in use by another process`)
    }
    const disk = diskFree(this.serverDir)
    if (disk !== null && disk.free < 512 * 1024 * 1024) {
      warnings.push(`only ${Math.round(disk.free / 1024 / 1024)} MB free on the server volume`)
    }
    return { ok: true, warnings }
  }

  /** Start the bound server. */
  async start() {
    if (this.serverDir === null) return fail('not-bound', 'bind a server directory first')
    if (this.child !== null) return fail('already-running', `server already running (pid ${this.pid})`)
    const orphan = this.checkOrphan()
    if (orphan !== null) {
      return fail('orphan-running', `a leftover server process (pid ${orphan.pid}) still holds the server ports; end it first`)
    }
    let launch
    try {
      launch = detectLaunch(this.serverDir, this.config ?? {})
    } catch (error) {
      return fail(error instanceof LaunchError ? error.code : 'spawn-failed', error.message)
    }
    const pre = await this.preflight()
    if (!pre.ok) return pre
    for (const warning of pre.warnings) {
      this.push({ type: 'line', stream: 'system', code: 'line.preflight-warning', params: { message: warning }, text: `[mc-server-console] warning: ${warning}` })
    }
    this.lastError = null
    this.lastExit = null
    this.launchDisplay = launch.display
    this.launchKind = launch.kind
    this.phase = 'starting'
    this.ready = false
    this.readyAt = null
    this.intentionalStop = false
    this.maxPlayersFromProperties = this.readServerProperties().maxPlayers
    this.players = { online: null, max: this.maxPlayersFromProperties, names: [], at: null }
    this.xmx = null
    this.refreshKnownPlugins()
    this.syncLogSink()
    this.pushState()
    this.push({ type: 'line', stream: 'system', code: 'line.starting', params: { launch: launch.display, dir: this.serverDir }, text: `[mc-server-console] starting: ${launch.display} (cwd ${this.serverDir})` })

    let child
    try {
      child = spawn(launch.command, launch.args, {
        cwd: this.serverDir,
        env: process.env,
        stdio: ['pipe', 'pipe', 'pipe'],
        shell: launch.shell,
      })
    } catch (error) {
      this.phase = 'stopped'
      this.lastError = error
      this.push({ type: 'line', stream: 'system', code: 'line.spawn-failed', params: { message: error.message }, text: `[mc-server-console] spawn failed: ${error.message}` })
      this.pushState()
      return fail('spawn-failed', error.message)
    }
    this.child = child
    this.pid = child.pid ?? null
    this.statePid = this.pid
    this.persist()
    this.samplePerf()

    this.attachLifecycle(child)
    this.attachOutput(child, 'stdout')
    this.attachOutput(child, 'stderr')
    child.stdin.on('error', () => {}) // EPIPE while the server is exiting is expected.
    return ok(this.status())
  }

  /**
   * Wire one child process: start time, readiness, process errors, and the
   * exit/restart policy.
   *
   * Kept apart from {@link start} so {@link migrate} can re-attach the current
   * implementation's handlers to a child that an earlier module instance
   * spawned.
   * @param {import('node:child_process').ChildProcess} child live child.
   */
  attachLifecycle(child) {
    child.on('spawn', () => {
      if (this.child !== child) return
      this.startedAt = Date.now()
      this.pushState()
      this.watchReadiness()
    })
    child.on('error', (error) => {
      this.push({ type: 'line', stream: 'system', code: 'line.process-error', params: { message: error.message }, text: `[mc-server-console] process error: ${error.message}` })
      this.lastError = error
    })
    child.on('exit', (code, signal) => {
      if (this.child !== child) return
      this.child = null
      this.pid = null
      this.statePid = null
      this.persist()
      this.phase = 'stopped'
      this.ready = false
      this.lastExit = { code, signal, at: Date.now() }
      this.clearStopTimers()
      this.push({ type: 'line', stream: 'system', code: 'line.exited', params: { code: String(code), signal: signal ?? 'none' }, text: `[mc-server-console] server exited (code ${code}, signal ${signal ?? 'none'})` })
      this.pushState()
      if (this.restartPending) {
        this.restartPending = false
        void this.start().then((result) => {
          if (!result.ok) this.push({ type: 'line', stream: 'system', code: 'line.restart-failed', params: { message: result.error.message }, text: `[mc-server-console] restart failed: ${result.error.message}` })
        })
        return
      }
      const crashed = this.intentionalStop !== true && code !== 0 && this.settings.autoRestart
      if (crashed && this.restartAttempts < this.settings.autoRestartMax) {
        this.restartAttempts += 1
        const delay = Math.min(this.settings.autoRestartDelayMs * this.restartAttempts, 120000)
        this.push({ type: 'line', stream: 'system', code: 'line.auto-restart', params: { attempt: String(this.restartAttempts), max: String(this.settings.autoRestartMax), seconds: String(Math.round(delay / 1000)) }, text: `[mc-server-console] crash detected; restarting in ${Math.round(delay / 1000)}s (attempt ${this.restartAttempts}/${this.settings.autoRestartMax})` })
        setTimeout(() => {
          if (this.child !== null || this.serverDir === null) return
          void this.start().then((result) => {
            if (!result.ok) this.push({ type: 'line', stream: 'system', code: 'line.restart-failed', params: { message: result.error.message }, text: `[mc-server-console] auto-restart failed: ${result.error.message}` })
          })
        }, delay).unref?.()
      }
    })
  }

  /** Feed one stdio stream into the line buffer. */
  attachOutput(child, name) {
    let rest = ''
    child[name].setEncoding('utf8')
    child[name].on('data', (chunk) => {
      const split = splitLines(rest, chunk)
      rest = split.rest
      for (const text of split.lines) this.ingestLine(text, name)
    })
    child[name].on('end', () => {
      if (rest !== '') {
        this.ingestLine(rest, name)
        rest = ''
      }
    })
  }

  /** Clear pending stop escalation timers. */
  clearStopTimers() {
    for (const timer of this.stopTimers) clearTimeout(timer)
    this.stopTimers = []
  }

  /**
   * Stop the server: optional player warning and save, then `stop`, then
   * SIGTERM, then SIGKILL.
   * @param {boolean} force skip the graceful phase.
   * @param {boolean} restart start again once the process has exited.
   */
  stop(force, restart = false) {
    if (this.child === null) return fail('not-running', 'no server is running')
    this.restartPending = restart === true
    this.intentionalStop = this.restartPending !== true
    this.phase = 'stopping'
    this.pushState()
    this.push({ type: 'line', stream: 'system', text: '[mc-server-console] stopping…' })
    const child = this.child
    this.clearStopTimers()
    const stopTimeoutMs = Number(this.settings.stopTimeoutMs) > 0 ? Number(this.settings.stopTimeoutMs) : 30000
    const escalate = (graceMs) => {
      this.stopTimers.push(setTimeout(() => {
        if (this.child === child) {
          this.push({ type: 'line', stream: 'system', text: '[mc-server-console] graceful stop timed out; sending SIGTERM' })
          child.kill('SIGTERM')
        }
      }, graceMs))
      this.stopTimers.push(setTimeout(() => {
        if (this.child === child) {
          this.push({ type: 'line', stream: 'system', text: '[mc-server-console] still running; sending SIGKILL' })
          child.kill('SIGKILL')
        }
      }, graceMs + 5000))
    }
    if (force) {
      child.kill('SIGTERM')
      this.stopTimers.push(setTimeout(() => {
        if (this.child === child) child.kill('SIGKILL')
      }, 5000))
      return ok(this.status())
    }
    if (this.settings.stopSequence) {
      const seconds = Math.max(0, this.settings.stopWarnSeconds)
      if (seconds > 0) {
        this.sendRaw(`say 服务器将在 ${seconds} 秒后关闭`, true)
        this.push({ type: 'line', stream: 'system', code: 'line.stop-countdown', params: { seconds: String(seconds) }, text: `[mc-server-console] warning players: shutdown in ${seconds}s` })
      }
      this.stopTimers.push(setTimeout(() => {
        if (this.child !== child) return
        this.sendRaw('save-all flush', true)
        this.stopTimers.push(setTimeout(() => {
          if (this.child !== child) return
          try {
            child.stdin.write('stop\n')
            this.push({ type: 'command', text: 'stop' })
          } catch {
            child.kill('SIGTERM')
          }
        }, 1500))
      }, seconds * 1000))
      escalate(seconds * 1000 + 1500 + stopTimeoutMs)
      return ok(this.status())
    }
    try {
      child.stdin.write('stop\n')
      this.push({ type: 'command', text: 'stop' })
    } catch {
      child.kill('SIGTERM')
    }
    escalate(stopTimeoutMs)
    return ok(this.status())
  }

  /** Stop, then start again once the process has exited. */
  async restart() {
    if (this.settings.backupBeforeRestart) {
      const backup = await this.backupNow('restart')
      if (!backup.ok) {
        this.push({ type: 'line', stream: 'system', code: 'line.backup-failed', params: { message: backup.error.message }, text: `[mc-server-console] backup failed; restart aborted: ${backup.error.message}` })
        this.pushState()
        return fail('backup-failed', `backup failed; restart aborted: ${backup.error.message}`)
      }
      this.push({ type: 'line', stream: 'system', text: `[mc-server-console] backup written: ${backup.value.file}` })
    }
    if (this.child === null) return await this.start()
    return this.stop(false, true)
  }

  /** Send one console command to the running server. */
  command(text) {
    if (typeof text !== 'string' || text.trim() === '') return fail('bad-request', 'a command is required')
    const line = normalizeCommand(text)
    if (this.child !== null) {
      try {
        this.child.stdin.write(`${line}\n`)
      } catch (error) {
        return fail('not-running', `could not write to the server console: ${error.message}`)
      }
      this.push({ type: 'command', text: line })
      return ok({ ...this.status(), sent: line })
    }
    if (this.settings.rcon.enabled) {
      // External instance: route through RCON instead of returning a failure.
      this.push({ type: 'command', text: line })
      void this.rconCommand(line).then((result) => {
        if (result.ok) {
          this.push({ type: 'line', stream: 'system', code: 'line.rcon-reply', params: { reply: result.value }, text: `[mc-server-console] rcon: ${result.value}` })
        } else {
          this.push({ type: 'line', stream: 'system', code: 'line.rcon-failed', params: { message: result.error.message }, text: `[mc-server-console] rcon failed: ${result.error.message}` })
        }
      })
      return ok({ ...this.status(), sent: line, via: 'rcon' })
    }
    return fail('not-running', 'no server is running')
  }

  /**
   * Write a command without echoing it as a user action (pollers, job steps).
   * @param {string} text command.
   * @param {boolean} silent suppress the `command` event.
   */
  sendRaw(text, silent) {
    const line = normalizeCommand(text)
    if (line === '') return false
    const child = this.child
    if (child === null) {
      if (!this.settings.rcon.enabled) return false
      void this.rconCommand(line)
      return true
    }
    try {
      child.stdin.write(`${line}\n`)
    } catch {
      return false
    }
    if (silent !== true) this.push({ type: 'command', text: line })
    return true
  }

  /**
   * Run one command over RCON (settings-gated).
   * @param {string} line command text.
   * @returns {Promise<{ ok: boolean, value?: string, error?: { code: string, message: string } }>}
   */
  async rconCommand(line) {
    if (!this.settings.rcon.enabled) return fail('rcon-disabled', 'RCON is disabled in settings')
    const client = new RconClient(this.settings.rcon)
    try {
      await client.connect()
      await client.authenticate()
      const reply = await client.command(line)
      return ok(reply)
    } catch (error) {
      return fail('rcon-failed', error.message)
    } finally {
      client.close()
    }
  }

  /**
   * Archive the world folders into the backup directory.
   *
   * When the server is running the worlds are flushed first (`save-off`,
   * `save-all flush`); the archive is a `tar.gz` of the level folders, and only
   * the newest `backupKeep` archives are kept.
   * @param {string} reason label recorded in the log line.
   * @returns {Promise<{ ok: true, value: { file: string, bytes: number } }|{ ok: false, error: { code: string, message: string } }>}
   */
  async backupNow(reason) {
    if (this.serverDir === null) return fail('not-bound', 'bind a server directory first')
    const candidates = ['world', 'world_nether', 'world_the_end'].filter((name) => {
      try {
        return fs.statSync(path.join(this.serverDir, name)).isDirectory()
      } catch {
        return false
      }
    })
    if (candidates.length === 0) return fail('backup-failed', 'no world folders to archive in this directory')
    const target = this.settings.backupDir !== ''
      ? path.resolve(this.settings.backupDir)
      : (() => {
        const local = path.join(this.serverDir, 'backup')
        try {
          if (fs.statSync(local).isDirectory()) return local
        } catch {
          // Fall through to the state directory.
        }
        return path.join(stateDirCandidates()[0], 'backups')
      })()
    try {
      fs.mkdirSync(target, { recursive: true })
    } catch (error) {
      return fail('backup-failed', `could not create ${target}: ${error.message}`)
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const file = path.join(target, `world-${stamp}.tar.gz`)
    this.push({ type: 'line', stream: 'system', code: 'line.backup-start', params: { target: file, reason }, text: `[mc-server-console] archiving worlds to ${file}` })
    if (this.child !== null) {
      this.sendRaw('save-off', true)
      this.sendRaw('save-all flush', true)
      await new Promise((resolve) => setTimeout(resolve, 1500))
    }
    const result = await new Promise((resolve) => {
      const tar = spawn('tar', ['-czf', file, ...candidates], { cwd: this.serverDir })
      let stderr = ''
      tar.stderr?.on('data', (chunk) => { stderr += chunk })
      tar.on('error', (error) => resolve({ ok: false, message: error.message }))
      tar.on('exit', (code) => resolve(code === 0 ? { ok: true } : { ok: false, message: stderr || `tar exited with ${code}` }))
    })
    if (this.child !== null) this.sendRaw('save-on', true)
    if (!result.ok) {
      this.push({ type: 'line', stream: 'system', code: 'line.backup-failed', params: { message: result.message }, text: `[mc-server-console] backup failed: ${result.message}` })
      return fail('backup-failed', result.message)
    }
    let bytes = 0
    try {
      bytes = fs.statSync(file).size
    } catch {
      bytes = 0
    }
    this.pruneBackups(target)
    this.push({ type: 'line', stream: 'system', code: 'line.backup-done', params: { file, size: `${(bytes / 1024 / 1024).toFixed(1)} MB` }, text: `[mc-server-console] backup done: ${file} (${(bytes / 1024 / 1024).toFixed(1)} MB)` })
    this.pushState()
    return ok({ file, bytes })
  }

  /** Delete the oldest archives past `backupKeep`. */
  pruneBackups(dir) {
    try {
      const files = fs.readdirSync(dir).filter((name) => /^world-.*\.tar\.gz$/.test(name)).sort()
      const keep = Math.max(1, this.settings.backupKeep)
      for (const name of files.slice(0, Math.max(0, files.length - keep))) {
        try {
          fs.unlinkSync(path.join(dir, name))
        } catch {
          // A locked archive is skipped.
        }
      }
    } catch {
      // Nothing to prune.
    }
  }

  /* ---------------- scheduled jobs ---------------- */

  /** List jobs with their computed next run. */
  listJobs() {
    return ok({ jobs: this.jobSummaries(), enabled: this.settings.scheduler })
  }

  /** Create or update one job. */
  saveJob(input, id) {
    if (this.jobs.length >= 50 && id === undefined) return fail('bad-request', 'too many jobs (50 max)')
    const result = validateJob({ ...input, lastRunAt: undefined }, id)
    if (!result.ok) return fail('bad-request', result.message)
    const job = result.job
    job.nextRunAt = job.enabled ? nextRunOf(job, Date.now(), null) : null
    const index = this.jobs.findIndex((entry) => entry.id === job.id)
    if (index >= 0) this.jobs[index] = job
    else this.jobs.push(job)
    this.persist()
    this.driveJobs()
    this.pushState()
    return ok({ job: job, jobs: this.jobSummaries() })
  }

  /** Delete one job. */
  deleteJob(id) {
    const index = this.jobs.findIndex((entry) => entry.id === id)
    if (index < 0) return fail('bad-request', `unknown job: ${id}`)
    this.jobs.splice(index, 1)
    this.persist()
    this.driveJobs()
    this.pushState()
    return ok({ jobs: this.jobSummaries() })
  }

  /** Enable or disable one job. */
  toggleJob(id, enabled) {
    const job = this.jobs.find((entry) => entry.id === id)
    if (job === undefined) return fail('bad-request', `unknown job: ${id}`)
    job.enabled = enabled === true
    job.nextRunAt = job.enabled ? nextRunOf(job, Date.now(), null) : null
    this.persist()
    this.driveJobs()
    this.pushState()
    return ok({ jobs: this.jobSummaries() })
  }

  /** Run one job immediately, regardless of its schedule. */
  async runJobNow(id) {
    const job = this.jobs.find((entry) => entry.id === id)
    if (job === undefined) return fail('bad-request', `unknown job: ${id}`)
    await this.executeJob(job)
    return ok({ jobs: this.jobSummaries() })
  }

  /** Recompute timers: one wakeup at the nearest job, capped at one minute. */
  driveJobs() {
    if (this.jobTimer !== null) clearTimeout(this.jobTimer)
    this.jobTimer = null
    if (!this.settings.scheduler || this.jobs.length === 0) return
    const now = Date.now()
    let next = Infinity
    for (const job of this.jobs) {
      if (!job.enabled) continue
      if (job.nextRunAt === undefined || job.nextRunAt === null) job.nextRunAt = nextRunOf(job, now, job.lastRunAt)
      if (job.nextRunAt !== null && job.nextRunAt < next) next = job.nextRunAt
    }
    const delay = next === Infinity ? 60000 : Math.max(250, Math.min(next - now, 60000))
    this.jobTimer = setTimeout(() => { void this.fireDueJobs() }, delay)
    this.jobTimer.unref?.()
  }

  /** Execute every job whose next run has arrived, then reschedule. */
  async fireDueJobs() {
    if (this.jobRunning) return
    this.jobRunning = true
    try {
      const now = Date.now()
      const due = this.jobs.filter((job) => job.enabled && job.nextRunAt !== null && job.nextRunAt !== undefined && job.nextRunAt <= now + 250)
      for (const job of due) await this.executeJob(job)
    } finally {
      this.jobRunning = false
      this.driveJobs()
    }
  }

  /**
   * Run one job's actions in order.
   * @param {object} job job record.
   */
  async executeJob(job) {
    this.push({ type: 'line', stream: 'system', code: 'line.job-run', params: { title: job.title }, text: `[mc-server-console] running job: ${job.title}` })
    const results = []
    try {
      for (const command of job.actions.commands) {
        const result = this.command(command)
        if (!result.ok) {
          results.push(`${command}: ${result.error.message}`)
          break
        }
        await new Promise((resolve) => setTimeout(resolve, 300))
      }
      if (job.actions.start) {
        const result = await this.start()
        results.push(result.ok ? 'start ok' : `start: ${result.error.message}`)
      }
      if (job.actions.backup) {
        const result = await this.backupNow(`job:${job.title}`)
        results.push(result.ok ? `backup: ${result.value.file}` : `backup: ${result.error.message}`)
      }
      if (job.actions.restart) {
        const result = await this.restart()
        results.push(result.ok ? 'restart' : `restart: ${result.error?.message ?? 'failed'}`)
      } else if (job.actions.stop) {
        const result = this.stop(false)
        results.push(result.ok ? 'stop' : `stop: ${result.error.message}`)
      }
      if (job.agent.enabled) {
        const task = await this.createAgentTask({
          title: `${job.title} · ${new Date().toLocaleString('zh-CN')}`,
          prompt: this.renderTemplate(job.agent.prompt),
        })
        results.push(task.ok ? `agent: ${task.value.sessionId}` : `agent: ${task.error.message}`)
      }
      job.lastResult = results.length === 0 ? 'ok' : results.join('; ')
    } catch (error) {
      job.lastResult = `error: ${error.message}`
      this.push({ type: 'line', stream: 'system', code: 'line.job-failed', params: { title: job.title, message: error.message }, text: `[mc-server-console] job "${job.title}" failed: ${error.message}` })
    }
    job.lastRunAt = Date.now()
    job.runCount = (job.runCount ?? 0) + 1
    if (job.trigger.kind === 'at') {
      job.enabled = false
      job.nextRunAt = null
    } else {
      job.nextRunAt = nextRunOf(job, job.lastRunAt, job.lastRunAt)
      if (job.nextRunAt !== null && job.nextRunAt <= job.lastRunAt) job.nextRunAt = nextRunOf(job, Date.now(), job.lastRunAt)
    }
    this.persist()
    this.pushState()
  }

  /**
   * Substitute console facts into an agent prompt.
   * @param {string} text template with `{dir}`, `{phase}`, `{players}`, `{maxPlayers}`, `{errors}`, `{time}`.
   * @returns {string} rendered prompt.
   */
  renderTemplate(text) {
    const status = this.status()
    return String(text)
      .replaceAll('{dir}', status.dir ?? '')
      .replaceAll('{phase}', status.phase)
      .replaceAll('{players}', String(status.players.online ?? '?'))
      .replaceAll('{maxPlayers}', String(status.players.max ?? status.maxPlayers ?? '?'))
      .replaceAll('{errors}', String(status.errors.groups))
      .replaceAll('{time}', new Date().toLocaleString('zh-CN'))
  }

  /* ---------------- logs ---------------- */

  /**
   * Recent console lines for the tool and for first paint of the panel.
   * @param {number} since return lines after this sequence; 0 for the tail.
   * @param {number} limit maximum lines.
   */
  logs(since, limit) {
    const all = this.events.filter((event) => event.type === 'line' || event.type === 'command')
    const after = Number.isFinite(since) && since > 0 ? all.filter((event) => event.seq > since) : all
    const capped = after.slice(-Math.min(Math.max(limit || 100, 1), 1000))
    return { lines: capped, cursor: this.seq, state: this.status() }
  }
}

/** Version stamped on the singleton, so a module replacement can migrate the
 * live manager instead of abandoning its child process. */
const MANAGER_VERSION = '2.1.0'

/**
 * The one manager per Host process.
 *
 * A plugin module replacement (HMR reload, disable/enable, an updated install)
 * re-imports this file. Rather than constructing a second manager and orphaning
 * the running server, an older instance keeps its identity and adopts the new
 * methods and fields through {@link McServerManager#migrate}.
 * @returns {McServerManager} the live manager.
 */
function getManager() {
  const existing = globalThis.__dshMcServerConsoleManager
  if (existing === undefined) {
    const created = new McServerManager()
    created.version = MANAGER_VERSION
    globalThis.__dshMcServerConsoleManager = created
    return created
  }
  if (existing.version !== MANAGER_VERSION) {
    Object.setPrototypeOf(existing, McServerManager.prototype)
    existing.version = MANAGER_VERSION
    existing.migrate()
  }
  return existing
}

const manager = getManager()

/* ------------------------------------------------------------------ *
 * HTTP routes
 * ------------------------------------------------------------------ */

const ROUTE_PREFIX = '/api/mc-server-console'

/** JSON response helper. */
function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  })
}

/** Read a JSON request body; undefined marks a malformed body. */
async function readJsonBody(request) {
  try {
    return await request.json()
  } catch {
    return undefined
  }
}

/** Translate a manager result to a Response. */
function responseOf(result) {
  return result.ok ? json(result) : json(result, result.error.code === 'bad-request' ? 400 : 409)
}

/** The exact Fetch routes this plugin serves to the sidebar panel. */
function buildRoutes() {
  return [
    {
      path: `${ROUTE_PREFIX}/state`,
      methods: ['GET', 'HEAD'],
      requestBody: 'buffered',
      async fetch() {
        return json(ok(manager.status()))
      },
    },
    {
      path: `${ROUTE_PREFIX}/events`,
      methods: ['GET', 'HEAD'],
      requestBody: 'buffered',
      async fetch(request) {
        const url = new URL(request.url)
        const since = Number(url.searchParams.get('since') ?? '0')
        const wait = Number(url.searchParams.get('wait') ?? '0')
        const result = await manager.waitEvents(since, wait, request.signal)
        return json(ok(result))
      },
    },
    {
      path: `${ROUTE_PREFIX}/logs`,
      methods: ['GET', 'HEAD'],
      requestBody: 'buffered',
      async fetch(request) {
        const url = new URL(request.url)
        const since = Number(url.searchParams.get('since') ?? '0')
        const limit = Number(url.searchParams.get('limit') ?? '100')
        return json(ok(manager.logs(since, limit)))
      },
    },
    {
      path: `${ROUTE_PREFIX}/perf`,
      methods: ['GET', 'HEAD'],
      requestBody: 'buffered',
      async fetch(request) {
        const url = new URL(request.url)
        const since = Number(url.searchParams.get('since') ?? '0')
        return json(ok(manager.perfData(since)))
      },
    },
    {
      path: `${ROUTE_PREFIX}/errors`,
      methods: ['GET', 'HEAD'],
      requestBody: 'buffered',
      async fetch() {
        return json(ok({ groups: manager.errorList(), total: manager.status().errors }))
      },
    },
    {
      path: `${ROUTE_PREFIX}/errors/clear`,
      methods: ['POST'],
      requestBody: 'buffered',
      async fetch() {
        return responseOf(manager.clearErrors())
      },
    },
    {
      path: `${ROUTE_PREFIX}/errors/agent-task`,
      methods: ['POST'],
      requestBody: 'buffered',
      async fetch(request) {
        const body = await readJsonBody(request)
        if (body === undefined || typeof body !== 'object') return responseOf(fail('bad-request', 'a JSON body is required'))
        const all = manager.errorList()
        const keys = Array.isArray(body.keys) ? body.keys : (typeof body.key === 'string' ? [body.key] : [])
        const groups = keys.length === 0 ? all : all.filter((group) => keys.includes(group.key))
        if (groups.length === 0) return responseOf(fail('bad-request', 'no matching error group'))
        const title = typeof body.title === 'string' && body.title !== '' ? body.title : `MC 报错分析 · ${groups[0].plugin ?? groups[0].cause}`
        return responseOf(await manager.createAgentTask({ title, prompt: manager.errorPrompt(groups), cwd: body.cwd }))
      },
    },
    {
      path: `${ROUTE_PREFIX}/jobs`,
      methods: ['GET', 'HEAD'],
      requestBody: 'buffered',
      async fetch() {
        return json(manager.listJobs())
      },
    },
    {
      path: `${ROUTE_PREFIX}/jobs/save`,
      methods: ['POST'],
      requestBody: 'buffered',
      async fetch(request) {
        const body = await readJsonBody(request)
        if (body === undefined || typeof body !== 'object') return responseOf(fail('bad-request', 'a JSON body is required'))
        return responseOf(manager.saveJob(body.job ?? body, typeof body.id === 'string' ? body.id : undefined))
      },
    },
    {
      path: `${ROUTE_PREFIX}/jobs/delete`,
      methods: ['POST'],
      requestBody: 'buffered',
      async fetch(request) {
        const body = await readJsonBody(request)
        if (body === undefined || typeof body !== 'object') return responseOf(fail('bad-request', 'a JSON body is required'))
        return responseOf(manager.deleteJob(body.id))
      },
    },
    {
      path: `${ROUTE_PREFIX}/jobs/toggle`,
      methods: ['POST'],
      requestBody: 'buffered',
      async fetch(request) {
        const body = await readJsonBody(request)
        if (body === undefined || typeof body !== 'object') return responseOf(fail('bad-request', 'a JSON body is required'))
        return responseOf(manager.toggleJob(body.id, body.enabled === true))
      },
    },
    {
      path: `${ROUTE_PREFIX}/jobs/run`,
      methods: ['POST'],
      requestBody: 'buffered',
      async fetch(request) {
        const body = await readJsonBody(request)
        if (body === undefined || typeof body !== 'object') return responseOf(fail('bad-request', 'a JSON body is required'))
        return responseOf(await manager.runJobNow(body.id))
      },
    },
    {
      path: `${ROUTE_PREFIX}/settings`,
      methods: ['GET', 'HEAD'],
      requestBody: 'buffered',
      async fetch() {
        return json(ok({ settings: manager.publicSettings(), defaults: DEFAULT_SETTINGS }))
      },
    },
    {
      path: `${ROUTE_PREFIX}/settings/save`,
      methods: ['POST'],
      requestBody: 'buffered',
      async fetch(request) {
        const body = await readJsonBody(request)
        if (body === undefined || typeof body !== 'object') return responseOf(fail('bad-request', 'a JSON body is required'))
        return responseOf(manager.updateSettings(body.settings ?? body))
      },
    },
    {
      path: `${ROUTE_PREFIX}/probe`,
      methods: ['GET', 'HEAD'],
      requestBody: 'buffered',
      async fetch(request) {
        const url = new URL(request.url)
        const dir = url.searchParams.get('dir')
        if (typeof dir !== 'string' || dir === '') return responseOf(fail('bad-request', 'a dir query parameter is required'))
        const resolved = path.resolve(dir)
        try {
          if (!fs.statSync(resolved).isDirectory()) return responseOf(fail('invalid-dir', `not a directory: ${resolved}`))
        } catch {
          return responseOf(fail('invalid-dir', `directory does not exist: ${resolved}`))
        }
        try {
          const launch = detectLaunch(resolved, manager.config ?? {})
          return json(ok({ path: resolved, kind: launch.kind, launch: launch.display }))
        } catch (error) {
          return responseOf(fail(error instanceof LaunchError ? error.code : 'invalid-dir', error.message))
        }
      },
    },
    {
      path: `${ROUTE_PREFIX}/bind`,
      methods: ['POST'],
      requestBody: 'buffered',
      async fetch(request) {
        const body = await readJsonBody(request)
        if (body === undefined || typeof body !== 'object') return responseOf(fail('bad-request', 'a JSON body is required'))
        return responseOf(manager.bind(body.dir))
      },
    },
    {
      path: `${ROUTE_PREFIX}/start`,
      methods: ['POST'],
      requestBody: 'buffered',
      async fetch() {
        return responseOf(await manager.start())
      },
    },
    {
      path: `${ROUTE_PREFIX}/stop`,
      methods: ['POST'],
      requestBody: 'buffered',
      async fetch(request) {
        const body = (await readJsonBody(request)) ?? {}
        return responseOf(manager.stop(body.force === true))
      },
    },
    {
      path: `${ROUTE_PREFIX}/drop-orphan`,
      methods: ['POST'],
      requestBody: 'buffered',
      async fetch() {
        return responseOf(await manager.dropOrphan())
      },
    },
    {
      path: `${ROUTE_PREFIX}/restart`,
      methods: ['POST'],
      requestBody: 'buffered',
      async fetch() {
        return responseOf(await manager.restart())
      },
    },
    {
      path: `${ROUTE_PREFIX}/command`,
      methods: ['POST'],
      requestBody: 'buffered',
      async fetch(request) {
        const body = await readJsonBody(request)
        if (body === undefined || typeof body !== 'object') return responseOf(fail('bad-request', 'a JSON body is required'))
        return responseOf(manager.command(body.command))
      },
    },
    {
      path: `${ROUTE_PREFIX}/quick-commands`,
      methods: ['POST'],
      requestBody: 'buffered',
      async fetch(request) {
        const body = await readJsonBody(request)
        if (body === undefined || typeof body !== 'object') return responseOf(fail('bad-request', 'a JSON body is required'))
        return responseOf(manager.setQuickCommands(body.quickCommands))
      },
    },
    {
      path: `${ROUTE_PREFIX}/backup`,
      methods: ['POST'],
      requestBody: 'buffered',
      async fetch() {
        return responseOf(await manager.backupNow('manual'))
      },
    },
    {
      path: `${ROUTE_PREFIX}/rcon/test`,
      methods: ['POST'],
      requestBody: 'buffered',
      async fetch(request) {
        const body = await readJsonBody(request)
        if (body === undefined || typeof body !== 'object') return responseOf(fail('bad-request', 'a JSON body is required'))
        return responseOf(await manager.rconCommand('list'))
      },
    },
  ]
}

/* ------------------------------------------------------------------ *
 * Agent tool
 * ------------------------------------------------------------------ */

/** Render one tool result as model-facing text, without ANSI noise. */
function renderToolResult(_args, value) {
  const cleaned = value !== null && typeof value === 'object' && Array.isArray(value.lines)
    ? { ...value, lines: value.lines.map((line) => ({ ...line, text: stripAnsi(line.text ?? '') })) }
    : value
  const lines = []
  if (cleaned && typeof cleaned === 'object') {
    if (typeof cleaned.message === 'string') lines.push(cleaned.message)
    if (cleaned.data !== undefined) lines.push(JSON.stringify(cleaned.data, null, 2))
    if (lines.length === 0) lines.push(JSON.stringify(cleaned, null, 2))
  } else {
    lines.push(String(cleaned))
  }
  return [{ type: 'text', text: lines.join('\n') }]
}

/** The `mc_server` tool definition for the model. */
function buildTool() {
  return {
    name: 'mc_server',
    description: 'Control the bound Minecraft server (Pumpkin or a Java server jar) and read what it reports: status, start/stop/restart, console commands, recent output, performance samples, grouped errors, scheduled jobs, and settings. The same server the sidebar console panel shows.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [
            'status', 'start', 'stop', 'restart', 'command', 'logs', 'bind', 'drop-orphan',
            'perf', 'errors', 'errors-task', 'schedule-list', 'schedule-save', 'schedule-delete',
            'schedule-toggle', 'schedule-run', 'settings-get', 'settings-set', 'backup', 'players',
          ],
          description: [
            'What to do:',
            '`status` reports phase, readiness, uptime, players and counters;',
            '`start`/`stop`/`restart` control the process; `command` sends one console command;',
            '`logs` reads recent console lines; `bind` binds a server directory;',
            '`drop-orphan` ends a leftover server process the panel does not manage;',
            '`perf` returns CPU/RSS/thread/disk samples; `errors` lists failures grouped by plugin and cause;',
            '`errors-task` opens a new conversation with a diagnosis prompt for those errors;',
            '`schedule-list`/`schedule-save`/`schedule-delete`/`schedule-toggle`/`schedule-run` manage timed jobs;',
            '`settings-get`/`settings-set` read or change opt-in features; `backup` archives the worlds;',
            '`players` returns the last parsed player list.',
          ].join(' '),
        },
        command: { type: 'string', description: 'Console command for `action: command`, without a leading slash, e.g. `op Steve`.' },
        dir: { type: 'string', description: 'Absolute server directory for `action: bind`; it must contain a Pumpkin binary, a server jar, or a start script.' },
        since: { type: 'integer', description: 'For `logs`/`perf`: return rows after this sequence or timestamp.' },
        limit: { type: 'integer', description: 'For `logs`: at most this many lines, 1–1000 (default 100).' },
        keys: { type: 'array', items: { type: 'string' }, description: 'For `errors-task`: error group keys to include; omit for all groups.' },
        job: { type: 'object', additionalProperties: true, description: 'For `schedule-save`: { title, trigger: {kind: interval|at|cron, everySeconds?|expression?|at?}, actions: {commands?, start?, stop?, restart?, backup?}, agent: {enabled?, prompt?}, enabled? }.' },
        id: { type: 'string', description: 'For `schedule-delete`/`schedule-toggle`/`schedule-run`: job id.' },
        enabled: { type: 'boolean', description: 'For `schedule-toggle`: target state.' },
        settings: { type: 'object', additionalProperties: true, description: 'For `settings-set`: partial settings, e.g. { autoRestart: true, persistLog: true }.' },
      },
      required: ['action'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          message: { type: 'string' },
          data: { type: 'object', additionalProperties: true },
        },
        required: ['ok'],
        additionalProperties: false,
      },
      render: renderToolResult,
    },
    async execute(args) {
      const run = async () => {
        switch (args.action) {
          case 'status': return ok(manager.status())
          case 'players': return ok(manager.players)
          case 'start': return await manager.start()
          case 'stop': return manager.stop(false)
          case 'restart': return await manager.restart()
          case 'command': return manager.command(args.command)
          case 'logs': return ok(manager.logs(args.since, args.limit))
          case 'perf': return ok(manager.perfData(args.since))
          case 'errors': return ok({ groups: manager.errorList(), total: manager.status().errors })
          case 'errors-task': {
            const all = manager.errorList()
            const groups = Array.isArray(args.keys) && args.keys.length > 0 ? all.filter((group) => args.keys.includes(group.key)) : all
            if (groups.length === 0) return fail('bad-request', 'no error group to analyse')
            return await manager.createAgentTask({ title: `MC 报错分析 · ${groups[0].plugin ?? groups[0].cause}`, prompt: manager.errorPrompt(groups) })
          }
          case 'schedule-list': return manager.listJobs()
          case 'schedule-save': return manager.saveJob(args.job ?? {}, args.id)
          case 'schedule-delete': return manager.deleteJob(args.id)
          case 'schedule-toggle': return manager.toggleJob(args.id, args.enabled === true)
          case 'schedule-run': return await manager.runJobNow(args.id)
          case 'settings-get': return ok({ settings: manager.publicSettings(), defaults: DEFAULT_SETTINGS })
          case 'settings-set': return manager.updateSettings(args.settings ?? {})
          case 'backup': return await manager.backupNow('tool')
          case 'bind': return manager.bind(args.dir)
          case 'drop-orphan': return await manager.dropOrphan()
          default: return fail('bad-request', `unknown action: ${args.action}`)
        }
      }
      const result = await run()
      return result.ok
        ? { ok: true, message: `mc_server ${args.action}: ok`, data: result.value }
        : { ok: false, message: `mc_server ${args.action} failed: ${result.error.message}`, data: { code: result.error.code } }
    },
  }
}

/* ------------------------------------------------------------------ *
 * Plugin entry
 * ------------------------------------------------------------------ */

/**
 * Register the routes and the agent tool; the manager itself outlives this
 * call so a config edit cannot kill a running server.
 * @param {import('@deepseek-ai/cordis').Context} ctx plugin context.
 * @param {object} config row config (tunables).
 */
export function apply(ctx, config) {
  manager.config = config ?? {}
  if (manager.host === null) manager.host = ctx
  manager.applySettingsSideEffects()
  if (manager.settings.autostart && manager.serverDir !== null && manager.phase === 'stopped' && manager.checkOrphan() === null) {
    const timer = setTimeout(() => { void manager.start() }, 1200)
    timer.unref?.()
    ctx.effect(() => () => clearTimeout(timer))
  }
  const connection = ctx.get('connection')
  const routes = buildRoutes()
  for (const route of routes) {
    const dispose = connection.fetch.register(route)
    ctx.effect(() => () => { void dispose() })
  }
  const disposeTool = ctx.tools.register(buildTool())
  ctx.effect(() => disposeTool)
  ctx.effect(() => () => {
    manager.stopMetrics()
    manager.stopPlayerPoll()
    if (manager.jobTimer !== null) clearTimeout(manager.jobTimer)
    manager.jobTimer = null
    manager.logSink?.close()
    manager.logSink = null
  })
}
