/**
 * Process and filesystem sampling for the performance panel.
 *
 * Linux is the primary target: `/proc/<pid>/stat` and `/proc/<pid>/status` give
 * CPU ticks, RSS, and thread counts without spawning anything. Other platforms
 * degrade to "unsupported" instead of guessing.
 *
 * @module mc-server-console/lib/proc
 */

import fs from 'node:fs'

/** Marker returned when the platform cannot report a metric. */
export const UNSUPPORTED = null

/**
 * Read one numeric field of `/proc/<pid>/stat` from the end.
 *
 * The command name may contain spaces and parentheses, so fields are counted
 * from the last `)` of `comm`; `fields[0]` is `state` (`field 3`).
 * @param {number} pid process id.
 * @returns {{ state: string, utime: number, stime: number, threads: number, starttime: number }|null}
 */
function readStat(pid) {
  let raw
  try {
    raw = fs.readFileSync(`/proc/${pid}/stat`, 'utf8')
  } catch {
    return null
  }
  const close = raw.lastIndexOf(')')
  if (close < 0) return null
  const fields = raw.slice(close + 2).trim().split(/\s+/)
  // 0:state 11:utime 12:stime 17:threads 19:starttime
  if (fields.length < 20) return null
  return {
    state: fields[0],
    utime: Number(fields[11]) || 0,
    stime: Number(fields[12]) || 0,
    threads: Number(fields[17]) || 0,
    starttime: Number(fields[19]) || 0,
  }
}

/**
 * Resident set size in bytes.
 * @param {number} pid process id.
 * @returns {number|null} bytes.
 */
function readRss(pid) {
  try {
    const status = fs.readFileSync(`/proc/${pid}/status`, 'utf8')
    const match = /VmRSS:\s+(\d+)\s+kB/.exec(status)
    return match === null ? null : Number(match[1]) * 1024
  } catch {
    return null
  }
}

/**
 * Sample one process.
 *
 * CPU usage is a delta between two `stat` reads, so the first sample of a pid
 * reports `0`; later samples use the wall-clock gap the caller measured.
 * @param {number} pid process id.
 * @param {{ utime: number, stime: number, at: number }|null} previous prior sample of the same pid.
 * @returns {{ pid: number, alive: boolean, cpu: number|null, rss: number|null, threads: number|null, threadsState: string|null, at: number, ticks: object|null }}
 */
export function sampleProcess(pid, previous) {
  const now = Date.now()
  const stat = readStat(pid)
  if (stat === null) {
    return { pid, alive: false, cpu: null, rss: null, threads: null, threadsState: null, at: now, ticks: null }
  }
  const total = stat.utime + stat.stime
  let cpu = null
  if (previous !== null && previous !== undefined && previous.at > 0) {
    const elapsedMs = now - previous.at
    if (elapsedMs > 0) {
      const tickMs = 1000 / 100 // USER_HZ
      cpu = Math.max(0, ((total - previous.utime - previous.stime) * tickMs) / elapsedMs)
    }
  }
  return {
    pid,
    alive: true,
    cpu,
    rss: readRss(pid),
    threads: stat.threads,
    threadsState: stat.state,
    at: now,
    ticks: { utime: stat.utime, stime: stat.stime, at: now },
  }
}

/**
 * Free space on the filesystem holding `dir`.
 * @param {string} dir existing directory.
 * @returns {{ free: number, total: number }|null} bytes.
 */
export function diskFree(dir) {
  if (typeof dir !== 'string' || dir === '') return null
  try {
    if (typeof fs.statfsSync !== 'function') return null
    const stats = fs.statfsSync(dir)
    const blockSize = Number(stats.bsize) || 4096
    return { free: Number(stats.bavail) * blockSize, total: Number(stats.blocks) * blockSize }
  } catch {
    return null
  }
}

/**
 * Parse the heap ceiling out of a recorded launch line (`-Xmx12G`).
 * @param {string|null} launch launch display recorded at start.
 * @returns {number|null} bytes.
 */
export function parseXmx(launch) {
  if (typeof launch !== 'string') return null
  const match = /-Xmx(\d+)([kmgKMG]?)/.exec(launch)
  if (match === null) return null
  const value = Number(match[1])
  const unit = match[2].toLowerCase()
  const scale = unit === 'g' ? 1024 ** 3 : unit === 'm' ? 1024 ** 2 : unit === 'k' ? 1024 : 1
  return value * scale
}

/**
 * Parse the JVM's `-Xmx` from the process command line when the launch line did
 * not record it (for example a server bound while already running).
 * @param {number} pid process id.
 * @returns {number|null} bytes.
 */
export function readXmxFromCmdline(pid) {
  try {
    const cmdline = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8')
    return parseXmx(cmdline)
  } catch {
    return null
  }
}
