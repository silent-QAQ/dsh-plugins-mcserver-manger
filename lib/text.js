/**
 * Text helpers shared by the Host half: ANSI removal, log-line metadata
 * parsing (timestamp / level / thread), and fingerprint normalization.
 *
 * The console buffer keeps lines verbatim, including ANSI escape sequences, so
 * the browser panel can render colors. Everything that classifies or compares
 * lines works on the stripped form.
 *
 * @module mc-server-console/lib/text
 */

/** CSI / OSC / two-byte escape sequences. */
const ANSI_PATTERN = /\x1b(?:\[[0-9;?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[@-_])/g

/**
 * Remove ANSI escape sequences.
 * @param {string} text raw line.
 * @returns {string} plain text.
 */
export function stripAnsi(text) {
  return String(text ?? '').replace(ANSI_PATTERN, '')
}

/** `[12:25:34] [Server thread/INFO]: message` */
const PREFIX_THREAD = /^\[(\d{1,2}:\d{2}:\d{2})\]\s\[([^\]]+)\/([A-Z]+)\]:\s?([\s\S]*)$/
/** `[12:25:34 INFO]: message` */
const PREFIX_INLINE = /^\[(\d{1,2}:\d{2}:\d{2})\s([A-Z]+)\]:\s?([\s\S]*)$/
/** `[Server thread/INFO]: message` */
const PREFIX_BARE = /^\[([^\]]+)\/([A-Z]+)\]:\s?([\s\S]*)$/

/**
 * Split one server log line into metadata and message.
 *
 * Servers print three shapes: `[hh:mm:ss] [thread/LEVEL]: msg`,
 * `[hh:mm:ss LEVEL]: msg`, and `[thread/LEVEL]: msg`. Anything else returns an
 * empty level so callers fall back to their own heuristics.
 * @param {string} raw line as received (ANSI allowed).
 * @returns {{ time: string|null, level: string|null, thread: string|null, message: string }}
 */
export function parseMeta(raw) {
  const text = stripAnsi(raw)
  let match = PREFIX_THREAD.exec(text)
  if (match !== null) {
    return { time: match[1], level: match[3], thread: match[2], message: match[4] }
  }
  match = PREFIX_INLINE.exec(text)
  if (match !== null) {
    return { time: match[1], level: match[2], thread: null, message: match[3] }
  }
  match = PREFIX_BARE.exec(text)
  if (match !== null) {
    return { time: null, level: match[2], thread: match[1], message: match[3] }
  }
  return { time: null, level: null, thread: null, message: text }
}

/**
 * Normalize a message so the same failure printed with different positions,
 * ids, or object hashes groups into one fingerprint.
 * @param {string} message message text.
 * @returns {string} stable comparison key.
 */
export function normalizeSignature(message) {
  return stripAnsi(message)
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>')
    .replace(/\b0x[0-9a-f]+\b/gi, '0x<hex>')
    .replace(/\b\d{4,}\b/g, '<n>')
    .replace(/\b\d+\b/g, '<n>')
    .replace(/@[0-9a-f]+/gi, '@<hash>')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300)
}

/**
 * True when a line is a stack-trace continuation rather than a new event.
 * @param {string} raw line.
 * @returns {boolean} continuation flag.
 */
export function isStackContinuation(raw) {
  const text = stripAnsi(raw)
  if (text.trim() === '') return false
  return /^\s+at\s/.test(text)
    || /^\s+\.\.\.\s+\d+\s+more/.test(text)
    || /^Caused by:/.test(text.trim())
    || /^\s+(plugin|jar|jar sha256|scheduler|callsite|context|why)\s*:/.test(text)
    || /^\s{2,}\S/.test(text)
}
