/**
 * Schedule validation and next-run arithmetic for the console's task panel.
 *
 * Three trigger kinds are supported:
 * - `interval`: every N seconds (minimum 10),
 * - `cron`: a 5-field expression (minute hour day-of-month month day-of-week),
 * - `at`: one ISO instant, in the Host's local time zone.
 *
 * @module mc-server-console/lib/schedule
 */

/** Minimum interval accepted for an `interval` trigger, in seconds. */
export const MIN_INTERVAL_SECONDS = 10

/** Maximum number of jobs kept in the state file. */
export const MAX_JOBS = 50

/** Maximum characters kept in a job title. */
export const MAX_TITLE = 80

/** Maximum characters kept in one command line. */
export const MAX_COMMAND = 1000

/**
 * Parse one cron field into the set of accepted values.
 * @param {string} field `*`, `a`, `a-b`, `*​/n`, `a-b/n`, or a comma list.
 * @param {number} min lowest value.
 * @param {number} max highest value.
 * @returns {Set<number>|null} accepted values, or null when invalid.
 */
function parseField(field, min, max) {
  const value = String(field).trim()
  if (value === '' || value === '?') return null
  const out = new Set()
  for (const part of value.split(',')) {
    const [range, stepText] = part.split('/')
    const step = stepText === undefined ? 1 : Number(stepText)
    if (!Number.isInteger(step) || step <= 0) return null
    let start
    let end
    if (range === '*' || range === '?') {
      start = min
      end = max
    } else if (range.includes('-')) {
      const [from, to] = range.split('-')
      start = Number(from)
      end = Number(to)
    } else {
      start = Number(range)
      end = start
    }
    if (!Number.isInteger(start) || !Number.isInteger(end)) return null
    if (start < min || end > max || start > end) return null
    for (let value2 = start; value2 <= end; value2 += step) out.add(value2)
  }
  return out.size === 0 ? null : out
}

/**
 * Parse a 5-field cron expression.
 * @param {string} expression cron text.
 * @returns {{ minutes: Set<number>, hours: Set<number>, days: Set<number>, months: Set<number>, weekdays: Set<number> }|null}
 */
export function parseCron(expression) {
  const fields = String(expression ?? '').trim().split(/\s+/)
  if (fields.length !== 5) return null
  const minutes = parseField(fields[0], 0, 59)
  const hours = parseField(fields[1], 0, 23)
  const days = parseField(fields[2], 1, 31)
  const months = parseField(fields[3], 1, 12)
  const weekdaysRaw = parseField(fields[4], 0, 7)
  if (minutes === null || hours === null || days === null || months === null || weekdaysRaw === null) return null
  const weekdays = new Set([...weekdaysRaw].map((day) => (day === 7 ? 0 : day)))
  return { minutes, hours, days, months, weekdays }
}

/**
 * Next cron occurrence strictly after `from`.
 * @param {string} expression cron text.
 * @param {number} from epoch milliseconds.
 * @returns {number|null} next epoch milliseconds, or null when nothing matches within a year.
 */
export function nextCronOccurrence(expression, from) {
  const cron = parseCron(expression)
  if (cron === null) return null
  const date = new Date(from)
  date.setSeconds(0, 0)
  date.setMinutes(date.getMinutes() + 1)
  const limit = from + 366 * 24 * 60 * 60 * 1000
  while (date.getTime() < limit) {
    if (!cron.months.has(date.getMonth() + 1)) {
      date.setMonth(date.getMonth() + 1, 1)
      date.setHours(0, 0, 0, 0)
      continue
    }
    if (!cron.days.has(date.getDate()) || !cron.weekdays.has(date.getDay())) {
      date.setDate(date.getDate() + 1)
      date.setHours(0, 0, 0, 0)
      continue
    }
    if (!cron.hours.has(date.getHours())) {
      date.setHours(date.getHours() + 1, 0, 0, 0)
      continue
    }
    if (!cron.minutes.has(date.getMinutes())) {
      date.setMinutes(date.getMinutes() + 1, 0, 0)
      continue
    }
    return date.getTime()
  }
  return null
}

/**
 * Compute a job's next run time.
 * @param {{ trigger: { kind: string, everySeconds?: number, expression?: string, at?: string } }} job job record.
 * @param {number} from epoch milliseconds.
 * @param {number} [lastRunAt] last completion time, used by interval jobs.
 * @returns {number|null} next epoch milliseconds.
 */
export function nextRunOf(job, from, lastRunAt) {
  const trigger = job.trigger ?? {}
  if (trigger.kind === 'interval') {
    const everyMs = Math.max(MIN_INTERVAL_SECONDS, Number(trigger.everySeconds) || 0) * 1000
    const base = Number.isFinite(lastRunAt) ? lastRunAt : from
    return base + everyMs
  }
  if (trigger.kind === 'cron') return nextCronOccurrence(trigger.expression, from)
  if (trigger.kind === 'at') {
    const at = Date.parse(trigger.at ?? '')
    return Number.isFinite(at) ? at : null
  }
  return null
}

/**
 * Validate and normalize one job submitted by the panel or the agent tool.
 * @param {object} input raw job.
 * @param {string} [existingId] id to keep when updating.
 * @returns {{ ok: true, job: object }|{ ok: false, message: string }}
 */
export function validateJob(input, existingId) {
  if (input === null || typeof input !== 'object') return { ok: false, message: 'job must be an object' }
  const title = String(input.title ?? '').trim().slice(0, MAX_TITLE)
  if (title === '') return { ok: false, message: 'a title is required' }

  const trigger = input.trigger ?? {}
  const kind = typeof trigger.kind === 'string' ? trigger.kind : ''
  if (!['interval', 'cron', 'at'].includes(kind)) return { ok: false, message: 'trigger.kind must be interval, cron, or at' }
  const normalizedTrigger = { kind }
  if (kind === 'interval') {
    const seconds = Number(trigger.everySeconds)
    if (!Number.isFinite(seconds) || seconds < MIN_INTERVAL_SECONDS) {
      return { ok: false, message: `interval needs everySeconds >= ${MIN_INTERVAL_SECONDS}` }
    }
    normalizedTrigger.everySeconds = Math.min(Math.round(seconds), 30 * 24 * 3600)
  } else if (kind === 'cron') {
    const expression = String(trigger.expression ?? '').trim()
    if (parseCron(expression) === null) return { ok: false, message: 'cron expression must have 5 valid fields' }
    normalizedTrigger.expression = expression
  } else {
    const at = String(trigger.at ?? '').trim()
    if (!Number.isFinite(Date.parse(at))) return { ok: false, message: 'at needs an ISO date-time' }
    normalizedTrigger.at = new Date(at).toISOString()
  }

  const actions = input.actions ?? {}
  const commands = Array.isArray(actions.commands)
    ? actions.commands.map((entry) => String(entry).slice(0, MAX_COMMAND)).filter((entry) => entry.trim() !== '').slice(0, 10)
    : []
  const flags = {
    restart: actions.restart === true,
    stop: actions.stop === true,
    start: actions.start === true,
    backup: actions.backup === true,
  }
  const agentInput = input.agent ?? {}
  const agent = {
    enabled: agentInput.enabled === true,
    prompt: typeof agentInput.prompt === 'string' ? agentInput.prompt.slice(0, 4000) : '',
  }
  if (commands.length === 0 && !flags.restart && !flags.stop && !flags.start && !flags.backup && !agent.enabled) {
    return { ok: false, message: 'a job needs a command, a server action, or an agent prompt' }
  }
  if (agent.enabled && agent.prompt.trim() === '') return { ok: false, message: 'an agent task needs a prompt' }

  const id = typeof existingId === 'string' && existingId !== '' ? existingId : (typeof input.id === 'string' && input.id !== '' ? input.id : `job-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`)
  return {
    ok: true,
    job: {
      id,
      title,
      trigger: normalizedTrigger,
      actions: { commands, ...flags },
      agent,
      enabled: input.enabled !== false,
      createdAt: Number.isFinite(input.createdAt) ? input.createdAt : Date.now(),
      lastRunAt: Number.isFinite(input.lastRunAt) ? input.lastRunAt : null,
      lastResult: typeof input.lastResult === 'string' ? input.lastResult : null,
      runCount: Number.isFinite(input.runCount) ? input.runCount : 0,
    },
  }
}
