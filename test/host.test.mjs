/**
 * Host-half test for the MC console bundle.
 *
 * Runs the plugin against a fake Minecraft server inside an isolated
 * `DSH_HOME`, so the real profile state and the live server are untouched.
 *
 *   node mc-console-v2-test.mjs
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const BUNDLE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'mcs-'))
const HOME = path.join(ROOT, 'dsh-home')
const SERVER = path.join(ROOT, 'server')
process.env.DSH_HOME = HOME

const failures = []
function check(name, condition, detail) {
  if (condition) console.log(`  ok  ${name}`)
  else {
    failures.push(name)
    console.log(`FAIL  ${name}${detail === undefined ? '' : ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`)
  }
}

/* ---------------- fixture ---------------- */

fs.mkdirSync(path.join(SERVER, 'plugins'), { recursive: true })
fs.writeFileSync(path.join(SERVER, 'plugins', 'SX-Item-4.5.12-all.jar'), '')
fs.writeFileSync(path.join(SERVER, 'server.properties'), 'server-port=0\nmax-players=300\nlevel-name=world\n')
fs.writeFileSync(path.join(SERVER, 'eula.txt'), 'eula=true\n')

// A fake server: startup banner with ANSI, a real "Done (" line, one error
// block, a `list` reply, and an echo for every other command.
fs.writeFileSync(path.join(SERVER, 'start.sh'), `#!/bin/bash
printf '\\033[32m[12:00:00] [Server thread/INFO]: Starting server\\033[0m\\n'
printf '[12:00:01] [Server thread/INFO]: Done (2.345s)! For help, type "help"\\n'
printf '[12:00:02] [Server thread/ERROR]: [SX-Item] Could not load item\\n'
printf 'java.lang.NullPointerException: item is null\\n'
printf '\\tat github.saukiya.sxitem.ItemManager.load(ItemManager.java:42)\\n'
printf '  plugin    : SX-Item v4.5.12\\n'
printf '  jar       : SX-Item-4.5.12-all.jar\\n'
while IFS= read -r line; do
  case "$line" in
    stop) echo "[12:00:09] [Server thread/INFO]: Stopping server"; exit 0 ;;
    list) echo "[12:00:05] [Server thread/INFO]: There are 2 of a max of 300 players online: Alex, Steve" ;;
    *) echo "[12:00:06] [Server thread/INFO]: Executed: $line" ;;
  esac
done
`)
fs.chmodSync(path.join(SERVER, 'start.sh'), 0o755)

/* ---------------- mount the plugin ---------------- */

const routes = new Map()
const tools = new Map()
const created = []
const delivered = []
const controller = {
  async create(request) { created.push(request) },
  async resolveAgent(sessionId) {
    return { agent: { sessionId, followup: (message) => delivered.push({ sessionId, message }) } }
  },
}
const ctx = {
  get: (name) => {
    if (name === 'connection') {
      return { fetch: { register: (route) => { routes.set(route.path, route); return async () => {} } } }
    }
    if (name === 'sessionController') return controller
    return undefined
  },
  tools: { register: (tool) => { tools.set(tool.name, tool); return () => {} } },
  effect: () => {},
}

const { apply } = await import(path.join(BUNDLE, 'index.js'))
apply(ctx, {})

const api = async (route, init) => {
  const handler = routes.get(`/api/mc-server-console/${route}`)
  if (handler === undefined) throw new Error(`no route ${route}`)
  const request = new Request(`http://localhost/api/mc-server-console/${route}${init?.query ?? ''}`, {
    method: init?.method ?? 'GET',
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
    headers: init?.body === undefined ? undefined : { 'content-type': 'application/json' },
  })
  const response = await handler.fetch(request)
  return { status: response.status, body: await response.json() }
}

const getState = async () => (await api('state')).body.value
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const waitFor = async (predicate, timeout = 8000, step = 100) => {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    if (await predicate()) return true
    await sleep(step)
  }
  return false
}

/* ---------------- assertions ---------------- */

console.log('\nroutes and tool')
check('all routes registered', routes.size === 24, `got ${routes.size}`)
check('agent tool registered', tools.has('mc_server'))
const tool = tools.get('mc_server')
check('tool exposes the new actions', ['errors', 'perf', 'schedule-save', 'settings-set', 'backup', 'players']
  .every((action) => tool.parameters.properties.action.enum.includes(action)))

console.log('\nopt-in defaults')
{
  const state = await getState()
  check('autoRestart off by default', state.settings.autoRestart === false)
  check('persistLog off by default', state.settings.persistLog === false)
  check('backupBeforeRestart off by default', state.settings.backupBeforeRestart === false)
  check('stopSequence off by default', state.settings.stopSequence === false)
  check('rcon off by default', state.settings.rcon.enabled === false)
  check('metrics on by default', state.settings.metrics === true)
  check('rcon password masked', state.settings.rcon.password === '')
  check('unbound at start', state.bound === false)
}

console.log('\nbind')
{
  const result = await api('bind', { method: 'POST', body: { dir: SERVER } })
  check('bind ok', result.body.ok === true, result.body)
  const state = await getState()
  check('bound dir recorded', state.dir === SERVER)
  check('launch detected as script', state.kind === 'script')
  check('max players read from server.properties', state.maxPlayers === 300)
  check('plugin jar discovered', state.capabilities.agent === true)
}

console.log('\nstart and readiness')
{
  const started = await api('start', { method: 'POST' })
  check('start ok', started.body.ok === true, started.body)
  const ready = await waitFor(async () => (await getState()).ready === true)
  check('ready via the Done line', ready)
  const state = await getState()
  check('phase running once ready', state.phase === 'running', state.phase)
  check('uptime reported', typeof state.uptimeMs === 'number' && state.uptimeMs >= 0)
  check('pid recorded', Number.isInteger(state.pid))
}

console.log('\nANSI + player counter + error inbox')
{
  await api('command', { method: 'POST', body: { command: 'list' } })
  const listSeen = await waitFor(async () => (await getState()).players.online !== null)
  check('list reply parsed', listSeen)
  const logs = (await api('logs', { query: '?since=0&limit=200' })).body.value
  check('ANSI preserved in the buffer', logs.lines.some((line) => typeof line.text === 'string' && line.text.includes('\u001b[')))
  check('levels parsed', logs.lines.some((line) => line.level === 'INFO'))
  const state = await getState()
  check('players parsed from list output', state.players.online === 2 && state.players.max === 300, state.players)
  check('player names parsed', Array.isArray(state.players.names) && state.players.names.includes('Alex'))
  const errors = (await api('errors')).body.value
  check('error group collected', errors.groups.length >= 1, errors.groups.length)
  const group = errors.groups[0]
  check('plugin attributed from bracket tag + jar list', group.plugin === 'SX-Item', group.plugin)
  check('cause classified', group.cause === 'null-pointer', group.cause)
  check('stack captured', Array.isArray(group.stack) && group.stack.length >= 2, group.stack)
  check('error total counted', errors.total.total >= 1)
}

console.log('\nhot migration keeps the live child wired')
{
  const live = globalThis.__dshMcServerConsoleManager
  check('manager instance reachable', live !== undefined)
  check('one data listener per stream before migrate',
    live.child.stdout.listenerCount('data') === 1 && live.child.stderr.listenerCount('data') === 1,
    [live.child.stdout.listenerCount('data'), live.child.stderr.listenerCount('data')])
  live.migrate()
  check('migrate keeps exactly one data listener per stream',
    live.child.stdout.listenerCount('data') === 1 && live.child.stderr.listenerCount('data') === 1,
    [live.child.stdout.listenerCount('data'), live.child.stderr.listenerCount('data')])
  check('migrate keeps one exit listener', live.child.listenerCount('exit') === 1, live.child.listenerCount('exit'))
  live.players = { online: null, max: 300, names: [], at: null }
  await api('command', { method: 'POST', body: { command: 'list' } })
  const rewired = await waitFor(async () => (await getState()).players.online !== null)
  check('player counter still fed after migrate', rewired)
  const stillCollecting = (await api('errors')).body.value
  check('error inbox still fed after migrate', stillCollecting.groups.length >= 1, stillCollecting.groups.length)
}

console.log('\nagent task from errors')
{
  const result = await api('errors/agent-task', { method: 'POST', body: {} })
  check('agent task created', result.body.ok === true, result.body)
  check('a session was created', created.length === 1, created.length)
  check('a prompt was delivered', delivered.length === 1, delivered.length)
  const prompt = delivered[0]?.message?.content?.[0]?.text ?? ''
  check('prompt names the plugin', prompt.includes('SX-Item'))
  check('prompt states the cause', prompt.includes('null-pointer'))
  check('prompt asks for a plan', prompt.includes('修复步骤'))
  check('prompt carries the server dir', prompt.includes(SERVER))
}

console.log('\nsettings round-trip and warnings')
{
  const saved = await api('settings/save', { method: 'POST', body: { settings: { persistLog: true, autoRestart: true, mergeThreshold: 5 } } })
  check('settings saved', saved.body.ok === true, saved.body)
  const state = await getState()
  check('persisted toggles visible', state.settings.persistLog === true && state.settings.autoRestart === true)
  check('number clamped/kept', state.settings.mergeThreshold === 5)
  const onDisk = JSON.parse(fs.readFileSync(path.join(HOME, 'mc-server-console', 'state.json'), 'utf8'))
  check('settings written to state.json', onDisk.settings.autoRestart === true)
  await api('command', { method: 'POST', body: { command: 'say logme' } })
  await sleep(900)
  const logFile = path.join(HOME, 'mc-server-console', `console-${path.basename(SERVER)}.log`)
  check('log file created when persistLog is on', fs.existsSync(logFile))
  await api('settings/save', { method: 'POST', body: { settings: { persistLog: false } } })
  await sleep(500)
}

console.log('\nperformance sampler')
{
  const sampled = await waitFor(async () => {
    const value = (await api('perf')).body.value
    return value.latest !== null && Number.isInteger(value.latest.pid) && typeof value.latest.rss === 'number' && value.latest.rss > 0
  })
  const perf = (await api('perf')).body.value
  check('perf sample exists for the child pid', sampled, perf.latest)
  check('rss sampled', typeof perf.latest?.rss === 'number' && perf.latest.rss > 0, perf.latest?.rss)
  check('threads sampled', typeof perf.latest?.threads === 'number' && perf.latest.threads > 0, perf.latest?.threads)
  check('disk sampled', typeof perf.latest?.diskFree === 'number', perf.latest?.diskFree)
  check('perf history kept', perf.samples.length >= 2, perf.samples.length)
}

console.log('\nscheduled jobs')
{
  const created2 = await api('jobs/save', {
    method: 'POST',
    body: { job: { title: 'say hi', trigger: { kind: 'interval', everySeconds: 60 }, actions: { commands: ['say hi'] }, agent: { enabled: false } } },
  })
  check('job saved', created2.body.ok === true, created2.body)
  const jobId = created2.body.value.job.id
  const list = (await api('jobs')).body.value
  check('job listed', list.jobs.length === 1, list.jobs.length)
  check('next run computed', typeof list.jobs[0].nextRunAt === 'number')
  const ran = await api('jobs/run', { method: 'POST', body: { id: jobId } })
  check('run now ok', ran.body.ok === true, ran.body)
  const after = (await api('jobs')).body.value
  check('lastResult recorded', after.jobs[0].lastResult === 'ok', after.jobs[0].lastResult)
  check('run count incremented', after.jobs[0].runCount === 1)
  const toggled = await api('jobs/toggle', { method: 'POST', body: { id: jobId, enabled: false } })
  check('toggle off', toggled.body.ok === true && (await api('jobs')).body.value.jobs[0].enabled === false)
  const bad = await api('jobs/save', { method: 'POST', body: { job: { title: 'x', trigger: { kind: 'cron', expression: '99 * * * *' }, actions: { restart: true } } } })
  check('invalid cron rejected', bad.body.ok === false && bad.status === 400, bad)
  const agentJob = await api('jobs/save', {
    method: 'POST',
    body: { job: { title: 'agent ping', trigger: { kind: 'interval', everySeconds: 120 }, actions: {}, agent: { enabled: true, prompt: '检查 {dir} 的 {phase}' } } },
  })
  check('agent-only job accepted', agentJob.body.ok === true, agentJob.body)
  const ranAgent = await api('jobs/run', { method: 'POST', body: { id: agentJob.body.value.job.id } })
  check('agent job ran', ranAgent.body.ok === true, ranAgent.body)
  check('agent job created a session', created.length === 2, created.length)
  const agentPrompt = delivered[1]?.message?.content?.[0]?.text ?? ''
  check('agent prompt templated', agentPrompt.includes(SERVER) && agentPrompt.includes('running'), agentPrompt)
  await api('jobs/delete', { method: 'POST', body: { id: agentJob.body.value.job.id } })
  check('job deleted', (await api('jobs')).body.value.jobs.length === 1)
}

console.log('\ncommands and stop')
{
  const sent = await api('command', { method: 'POST', body: { command: '/say hello' } })
  check('command accepted', sent.body.ok === true, sent.body)
  check('leading slash stripped', sent.body.value.sent === 'say hello')
  const echoed = await waitFor(async () => (await api('logs', { query: '?since=0&limit=50' })).body.value.lines.some((line) => line.text.includes('Executed: say hello')))
  check('server output captured', echoed)
  const stopped = await api('stop', { method: 'POST', body: {} })
  check('stop accepted', stopped.body.ok === true, stopped.body)
  const exited = await waitFor(async () => (await getState()).phase === 'stopped')
  check('server stopped', exited)
  const state = await getState()
  check('exit recorded', state.lastExit !== null && state.lastExit.code === 0, state.lastExit)
}

console.log('\ntool surface')
{
  const status = await tool.execute({ action: 'status' })
  check('tool status ok', status.ok === true)
  const errors = await tool.execute({ action: 'errors' })
  check('tool errors ok', errors.ok === true && errors.data.groups.length >= 1)
  const logs = await tool.execute({ action: 'logs', limit: 20 })
  const rendered = logs.data.lines.map((line) => line.text).join('\n')
  check('tool logs strip ANSI', !rendered.includes('\u001b['))
  const schedule = await tool.execute({ action: 'schedule-list' })
  check('tool schedule-list ok', schedule.ok === true)
  const settings = await tool.execute({ action: 'settings-get' })
  check('tool settings-get ok', settings.ok === true && settings.data.settings.autoRestart === true)
  const unknown = await tool.execute({ action: 'nope' })
  check('unknown action fails cleanly', unknown.ok === false)
}

console.log('\nmodule replacement migrates instead of orphaning')
{
  const live = globalThis.__dshMcServerConsoleManager
  check('singleton published', live !== undefined)
  live.version = '1.0.0'
  const stale = live
  live.jobs = undefined
  live.settings = undefined
  live.errorGroups = undefined
  const mod2 = await import(`${path.join(BUNDLE, 'index.js')}?migrate=1`)
  const migrated = globalThis.__dshMcServerConsoleManager
  check('same manager instance survives', migrated === stale)
  check('version stamped', typeof migrated.version === 'string' && migrated.version !== '1.0.0', migrated.version)
  check('new fields restored', migrated.jobs !== undefined && migrated.settings !== undefined && migrated.errorGroups instanceof Map)
  check('methods replaced', typeof migrated.migrate === 'function' && typeof migrated.createAgentTask === 'function')
  const again = await import(`${path.join(BUNDLE, 'index.js')}?migrate=2`)
  check('a second import reuses it', globalThis.__dshMcServerConsoleManager === migrated && again.apply !== undefined)
}

console.log(`\n${failures.length === 0 ? 'all checks passed' : `${failures.length} check(s) failed`}`)
process.exit(failures.length === 0 ? 0 : 1)
