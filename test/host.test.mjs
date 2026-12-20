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
  const [pathPart] = route.split('?')
  const marker = route.slice(pathPart.length)
  const handler = routes.get(`/api/mc-server-console/${pathPart}`)
  if (handler === undefined) throw new Error(`no route ${route}`)
  const request = new Request(`http://localhost/api/mc-server-console/${route}${init?.query ?? ''}`, {
    method: init?.method ?? 'GET',
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
    headers: init?.body === undefined ? undefined : { 'content-type': 'application/json' },
  })
  const response = await handler.fetch(request)
  return { status: response.status, body: await response.json() }
}

let PRIMARY = null
const getState = async (id) => (await api(`state${id ? `?server=${id}` : ''}`).then((r) => r))
  .body.value
const getServers = async (tab) => (await api(`servers${tab ? `?tab=${tab}` : ''}`)).body.value
const defaultId = async () => {
  const list = await getServers()
  return (list.servers.find((entry) => entry.dir !== null) ?? list.servers[0])?.id
}
const primaryId = async () => {
  const list = await getServers()
  return (list.servers.find((entry) => entry.dir !== null) ?? list.servers[0])?.id
}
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
check('all routes registered', routes.size === 30, `got ${routes.size}`)
check('agent tool registered', tools.has('mc_server'))
const tool = tools.get('mc_server')
check('tool exposes the new actions', ['errors', 'perf', 'schedule-save', 'settings-set', 'backup', 'players']
  .every((action) => tool.parameters.properties.action.enum.includes(action)))

console.log('\nno server entries yet')
{
  const state = await getState()
  check('state null before any server exists', state === null)
  const add = await api('servers/add', { method: 'POST', body: { name: '主服务器' } })
  check('server entry added', add.body.ok === true, add.body)
  check('first entry id assigned', typeof add.body.value.id === 'string' && add.body.value.id !== '', add.body.value?.id)
  const again = await api('servers/add', { method: 'POST', body: { dir: SERVER } })
  check('second entry added with a dir', again.body.ok === true, again.body)
  const duplicate = await api('servers/add', { method: 'POST', body: { dir: SERVER } })
  check('duplicate directory refused', duplicate.body.ok === false && duplicate.status === 400, duplicate.body)
  const badDir = await api('servers/add', { method: 'POST', body: { dir: '/no/such/dir' } })
  check('missing directory refused', badDir.body.ok === false && badDir.body.error.code === 'invalid-dir', badDir.body)
}

console.log('\nopt-in defaults')
{
  const state = await getState(await defaultId())
  check('autoRestart off by default', state.settings.autoRestart === false)
  check('persistLog off by default', state.settings.persistLog === false)
  check('backupBeforeRestart off by default', state.settings.backupBeforeRestart === false)
  check('stopSequence off by default', state.settings.stopSequence === false)
  check('rcon off by default', state.settings.rcon.enabled === false)
  check('metrics on by default', state.settings.metrics === true)
  check('rcon password masked', state.settings.rcon.password === '')
  const unb = (await getServers()).servers.find((e) => e.dir === null)
  check('a newly added entry starts unbound', (await getState(unb.id)).bound === false)
}

console.log('\nbind')
{
  const servers = (await getServers()).servers
  const primary = servers.find((entry) => entry.dir === SERVER)
  check('entry carrying the server dir found', primary !== undefined, servers)
  const result = await api('bind', { method: 'POST', body: { server: primary.id, dir: SERVER } })
  check('rebinding the same directory is accepted', result.body.ok === true, result.body)
  const otherDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcs-other-'))
  fs.writeFileSync(path.join(otherDir, 'start.sh'), '#!/bin/bash\necho other\n')
  // A normal entry may be rebound to a different directory...
  const spare = (await getServers()).servers.find((entry) => entry.dir === null)
  const rebound = await api('bind', { method: 'POST', body: { server: spare.id, dir: otherDir } })
  check('an ordinary entry can be rebound', rebound.body.ok === true, rebound.body)
  // ...but the default entry keeps its directory.
  const legacy = await api('servers/add', { method: 'POST', body: { name: 'default-like' } })
  const legacyId = legacy.body.value.id
  const legacyEntry = globalThis.__dshMcServerConsoleRegistry.find(legacyId)
  legacyEntry.fixed = true
  legacyEntry.bind(SERVER)
  const changed = await api('bind', { method: 'POST', body: { server: legacyId, dir: otherDir } })
  check('the default entry keeps its directory', changed.body.ok === false, changed.body)
  await api('servers/rename', { method: 'POST', body: { server: legacyId, name: 'default-like' } })
  PRIMARY = primary.id
  const state = await getState(primary.id)
  check('bound dir recorded', state.dir === SERVER)
  check('launch detected as script', state.kind === 'script')
  check('max players read from server.properties', state.maxPlayers === 300)
  check('plugin jar discovered', state.capabilities.agent === true)
}

console.log('\nbind guards while a server is running')
{
  // Starting the bound entry: binding another directory must now be refused.
  const started = await api('start', { method: 'POST', body: { server: PRIMARY } })
  check('primary started for bind guard', started.body.ok === true, started.body)
  const other = fs.mkdtempSync(path.join(os.tmpdir(), 'mcs-rebind-'))
  fs.writeFileSync(path.join(other, 'start.sh'), '#!/bin/bash\necho x\n')
  fs.chmodSync(path.join(other, 'start.sh'), 0o755)
  const refused = await api('bind', { method: 'POST', body: { server: PRIMARY, dir: other } })
  check('bind refused while running', refused.body.ok === false && refused.body.error.code === 'already-running', refused.body)
  check('bind failure keeps the old directory', (await getState(PRIMARY)).dir === SERVER)
  const stopped = await api('stop', { method: 'POST', body: { server: PRIMARY, force: true } })
  check('stop accepted after the guard test', stopped.body.ok === true, stopped.body)
  check('returns to stopped', await waitFor(async () => (await getState(PRIMARY)).phase === 'stopped'))
}

console.log('\nstart and readiness')
{
  const started = await api('start', { method: 'POST', body: { server: PRIMARY } })
  check('start ok', started.body.ok === true, started.body)
  const ready = await waitFor(async () => (await getState(PRIMARY)).ready === true)
  check('ready via the Done line', ready)
  const state = await getState(PRIMARY)
  check('phase running once ready', state.phase === 'running', state.phase)
  check('uptime reported', typeof state.uptimeMs === 'number' && state.uptimeMs >= 0)
  check('pid recorded', Number.isInteger(state.pid))
}

console.log('\nANSI + player counter + error inbox')
{
  await api('command', { method: 'POST', body: { server: PRIMARY, command: 'list' } })
  const listSeen = await waitFor(async () => (await getState(PRIMARY)).players.online !== null)
  check('list reply parsed', listSeen)
  const logs = (await api('logs', { query: `?server=${PRIMARY}&since=0&limit=200` })).body.value
  check('ANSI preserved in the buffer', logs.lines.some((line) => typeof line.text === 'string' && line.text.includes('\u001b[')))
  check('levels parsed', logs.lines.some((line) => line.level === 'INFO'))
  const state = await getState(PRIMARY)
  check('players parsed from list output', state.players.online === 2 && state.players.max === 300, state.players)
  check('player names parsed', Array.isArray(state.players.names) && state.players.names.includes('Alex'))
  const errors = (await api(`errors?server=${PRIMARY}`)).body.value
  check('error group collected', errors.groups.length >= 1, errors.groups.length)
  const group = errors.groups[0]
  check('plugin attributed from bracket tag + jar list', group.plugin === 'SX-Item', group.plugin)
  check('cause classified', group.cause === 'null-pointer', group.cause)
  check('stack captured', Array.isArray(group.stack) && group.stack.length >= 2, group.stack)
  check('error total counted', errors.total.total >= 1)
}

console.log('\nhot migration keeps the live child wired')
{
  const reg = globalThis.__dshMcServerConsoleRegistry
  const live = reg.find(PRIMARY)
  check('manager instance reachable through the registry', live !== undefined)
  check('one data listener per stream before migrate',
    live.child.stdout.listenerCount('data') === 1 && live.child.stderr.listenerCount('data') === 1,
    [live.child.stdout.listenerCount('data'), live.child.stderr.listenerCount('data')])
  live.migrate()
  check('migrate keeps exactly one data listener per stream',
    live.child.stdout.listenerCount('data') === 1 && live.child.stderr.listenerCount('data') === 1,
    [live.child.stdout.listenerCount('data'), live.child.stderr.listenerCount('data')])
  check('migrate keeps one exit listener', live.child.listenerCount('exit') === 1, live.child.listenerCount('exit'))
  live.players = { online: null, max: 300, names: [], at: null }
  await api('command', { method: 'POST', body: { server: PRIMARY, command: 'list' } })
  const rewired = await waitFor(async () => (await getState(PRIMARY)).players.online !== null)
  check('player counter still fed after migrate', rewired)
  const stillCollecting = (await api(`errors?server=${PRIMARY}`)).body.value
  check('error inbox still fed after migrate', stillCollecting.groups.length >= 1, stillCollecting.groups.length)
}

console.log('\nagent task from errors')
{
  const result = await api('errors/agent-task', { method: 'POST', body: { server: PRIMARY } })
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
  const state = await getState(PRIMARY)
  check('persisted toggles visible', state.settings.persistLog === true && state.settings.autoRestart === true)
  check('number clamped/kept', state.settings.mergeThreshold === 5)
  const onDisk = JSON.parse(fs.readFileSync(path.join(HOME, 'mc-server-console', 'state.json'), 'utf8'))
  check('settings written to state.json', onDisk.shared.autoRestart === true && onDisk.servers.length >= 2)
  await api('command', { method: 'POST', body: { server: PRIMARY, command: 'say logme' } })
  await sleep(900)
  const logFile = path.join(HOME, 'mc-server-console', `console-${PRIMARY}-${path.basename(SERVER)}.log`)
  check('log file created when persistLog is on', fs.existsSync(logFile))
  await api('settings/save', { method: 'POST', body: { settings: { persistLog: false } } })
  await sleep(500)
}

console.log('\nperformance sampler')
{
  const sampled = await waitFor(async () => {
    const value = (await api(`perf?server=${PRIMARY}`)).body.value
    return value.latest !== null && Number.isInteger(value.latest.pid) && typeof value.latest.rss === 'number' && value.latest.rss > 0
  })
  const perf = (await api(`perf?server=${PRIMARY}`)).body.value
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
    body: { server: PRIMARY, job: { title: 'say hi', trigger: { kind: 'interval', everySeconds: 60 }, actions: { commands: ['say hi'] }, agent: { enabled: false } } },
  })
  check('job saved', created2.body.ok === true, created2.body)
  const jobId = created2.body.value.job.id
  const list = (await api(`jobs?server=${PRIMARY}`)).body.value
  check('job listed', list.jobs.length === 1, list.jobs.length)
  check('next run computed', typeof list.jobs[0].nextRunAt === 'number')
  const ran = await api('jobs/run', { method: 'POST', body: { server: PRIMARY, id: jobId } })
  check('run now ok', ran.body.ok === true, ran.body)
  const after = (await api(`jobs?server=${PRIMARY}`)).body.value
  check('lastResult recorded', after.jobs[0].lastResult === 'ok', after.jobs[0].lastResult)
  check('run count incremented', after.jobs[0].runCount === 1)
  const toggled = await api('jobs/toggle', { method: 'POST', body: { server: PRIMARY, id: jobId, enabled: false } })
  check('toggle off', toggled.body.ok === true && (await api(`jobs?server=${PRIMARY}`)).body.value.jobs[0].enabled === false)
  const bad = await api('jobs/save', { method: 'POST', body: { server: PRIMARY, job: { title: 'x', trigger: { kind: 'cron', expression: '99 * * * *' }, actions: { restart: true } } } })
  check('invalid cron rejected', bad.body.ok === false && bad.status === 400, bad)
  const agentJob = await api('jobs/save', {
    method: 'POST',
    body: { server: PRIMARY, job: { title: 'agent ping', trigger: { kind: 'interval', everySeconds: 120 }, actions: {}, agent: { enabled: true, prompt: '检查 {dir} 的 {phase}' } } },
  })
  check('agent-only job accepted', agentJob.body.ok === true, agentJob.body)
  const ranAgent = await api('jobs/run', { method: 'POST', body: { server: PRIMARY, id: agentJob.body.value.job.id } })
  check('agent job ran', ranAgent.body.ok === true, ranAgent.body)
  check('agent job created a session', created.length === 2, created.length)
  const agentPrompt = delivered[1]?.message?.content?.[0]?.text ?? ''
  check('agent prompt templated', agentPrompt.includes(SERVER) && agentPrompt.includes('running'), agentPrompt)
  await api('jobs/delete', { method: 'POST', body: { server: PRIMARY, id: agentJob.body.value.job.id } })
  check('job deleted', (await api(`jobs?server=${PRIMARY}`)).body.value.jobs.length === 1)
}

console.log('\ncommands and stop')
{
  const sent = await api('command', { method: 'POST', body: { server: PRIMARY, command: '/say hello' } })
  check('command accepted', sent.body.ok === true, sent.body)
  check('leading slash stripped', sent.body.value.sent === 'say hello')
  const echoed = await waitFor(async () => (await api('logs', { query: `?server=${PRIMARY}&since=0&limit=50` })).body.value.lines.some((line) => line.text.includes('Executed: say hello')))
  check('server output captured', echoed)
  const stopped = await api('stop', { method: 'POST', body: { server: PRIMARY } })
  check('stop accepted', stopped.body.ok === true, stopped.body)
  const exited = await waitFor(async () => (await getState(PRIMARY)).phase === 'stopped')
  check('server stopped', exited)
  const state = await getState(PRIMARY)
  check('exit recorded', state.lastExit !== null && state.lastExit.code === 0, state.lastExit)
}

console.log('\ntool surface')
{
  const status = await tool.execute({ action: 'status', server: PRIMARY })
  check('tool status ok', status.ok === true)
  const errors = await tool.execute({ action: 'errors', server: PRIMARY })
  check('tool errors ok', errors.ok === true && errors.data.groups.length >= 1)
  const logs = await tool.execute({ action: 'logs', server: PRIMARY, limit: 20 })
  const rendered = logs.data.lines.map((line) => line.text).join('\n')
  check('tool logs strip ANSI', !rendered.includes('\u001b['))
  const schedule = await tool.execute({ action: 'schedule-list', server: PRIMARY })
  check('tool schedule-list ok', schedule.ok === true)
  const settings = await tool.execute({ action: 'settings-get' })
  check('tool settings-get ok', settings.ok === true && settings.data.settings.autoRestart === true)
  const unknown = await tool.execute({ action: 'nope' })
  check('unknown action fails cleanly', unknown.ok === false)
}

console.log('\nmultiple servers')
{
  const before = (await getServers()).servers
  const other = (await api('servers/add', { method: 'POST', body: { name: '副服务器' } })).body.value
  check('entry added', other.ok !== false && other.server.id !== PRIMARY, other)
  const list = (await api('servers?tab=t1')).body.value
  check('switch bar lists both', list.servers.length === before.length + 1, list.servers.length)
  await api('servers/select', { method: 'POST', body: { tab: 't1', server: other.id } })
  const selected = (await api('servers?tab=t1')).body.value
  check('per-tab selection persisted', selected.selected === other.id, selected.selected)
  await api('servers/select', { method: 'POST', body: { tab: 't1', server: PRIMARY } })
  const again = (await api('servers?tab=t1')).body.value
  check('selection switched back', again.selected === PRIMARY, again.selected)

  // The second entry is independent: its logs/perf/errors are its own.
  check('other entry starts unbound', (await getState(other.id)).bound === false)
  const placeholder = await api('servers/add', { method: 'POST', body: { name: '可删除' } })
  const dropped = await api('servers/remove', { method: 'POST', body: { server: placeholder.body.value.id } })
  check('entry removed', dropped.body.ok === true && !(await getServers()).servers.some((e) => e.id === placeholder.body.value.id), dropped.body)
  const busyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcs-busy-'))
  fs.writeFileSync(path.join(busyDir, 'start.sh'), '#!/bin/bash\nread -r line\necho done\n')
  fs.chmodSync(path.join(busyDir, 'start.sh'), 0o755)
  const busy = (await api('servers/add', { method: 'POST', body: { name: 'running-one', dir: busyDir } })).body.value
  await api('start', { method: 'POST', body: { server: busy.id } })
  await sleep(400)
  const withChild = await api('servers/remove', { method: 'POST', body: { server: busy.id } })
  check('a running entry is not removable', withChild.body.ok === false && withChild.body.error.code === 'already-running', withChild.body)
  await api('stop', { method: 'POST', body: { server: busy.id, force: true } })
  await waitFor(async () => (await getState(busy.id)).phase === 'stopped')
  const fixedOne = (await api('servers/add', { method: 'POST', body: { name: 'fixed-like' } })).body.value
  globalThis.__dshMcServerConsoleRegistry.find(fixedOne.id).fixed = true
  const removeFixed = await api('servers/remove', { method: 'POST', body: { server: fixedOne.id } })
  check('a fixed entry cannot be removed', removeFixed.body.ok === false, removeFixed.body)
  const rename = await api('servers/rename', { method: 'POST', body: { server: other.id, name: '副服务器-改名' } })
  check('rename applied', rename.body.ok === true && rename.body.value.server.name === '副服务器-改名')
  const toolAdd = await tool.execute({ action: 'server-add', name: '工具新建' })
  check('tool can add a server', toolAdd.ok === true)
  const toolList = await tool.execute({ action: 'servers' })
  check('tool lists servers', toolList.ok === true && toolList.data.servers.length >= 4, toolList.data?.servers?.length)
  const toolRemove = await tool.execute({ action: 'server-remove', server: toolAdd.data.id })
  check('tool can remove a server', toolRemove.ok === true)
}

console.log('\nlaunch arguments and authlib-injector')
{
  // Build a Java fixture so the launch config actually drives the spawn line.
  const JAVA_DIR = path.join(ROOT, 'java-server')
  fs.mkdirSync(JAVA_DIR, { recursive: true })
  fs.writeFileSync(path.join(JAVA_DIR, 'server.jar'), '')
  fs.writeFileSync(path.join(JAVA_DIR, 'server.properties'), 'server-port=0\nmax-players=20\n')
  fs.writeFileSync(path.join(JAVA_DIR, 'eula.txt'), 'eula=true\n')
  const entry = (await api('servers/add', { method: 'POST', body: { name: 'Java 服务器', dir: JAVA_DIR } })).body.value
  check('java entry bound', entry.ok !== false && entry.server.kind === 'java', entry.server?.kind)
  const jid = entry.server.id

  const preview = entry.server.launchPreview
  check('default java launch preview', preview !== null && preview.kind === 'java' && /-jar server\.jar nogui/.test(preview.display), preview)

  // Reject invalid authlib configs before accepting them.
  const badUrl = await api('launch', { method: 'POST', body: { server: jid, launch: { authlib: { enabled: true, jar: '/opt/authlib-injector.jar', apiRoot: 'ftp://example.com' } } } })
  check('non-http api root rejected', badUrl.body.ok === false, badUrl.body)
  // A self-hosted Yggdrasil on a bare IP works over plain http.
  const ipUrl = await api('launch', { method: 'POST', body: { server: jid, launch: { authlib: { enabled: true, jar: '/opt/authlib-injector.jar', apiRoot: 'http://43.248.3.131:33441/api/yggdrasil' } } } })
  check('plain-http bare IP accepted', ipUrl.body.ok === true, ipUrl.body)
  const privateHost = await api('launch', { method: 'POST', body: { server: jid, launch: { authlib: { enabled: true, jar: '/opt/authlib-injector.jar', apiRoot: 'http://192.168.1.5:8080/api/yggdrasil' } } } })
  check('plain-http LAN host accepted', privateHost.body.ok === true, privateHost.body)
  const publicHttp = await api('launch', { method: 'POST', body: { server: jid, launch: { authlib: { enabled: true, jar: '/opt/authlib-injector.jar', apiRoot: 'http://littleskin.cn/api/yggdrasil' } } } })
  check('plain-http public domain still rejected', publicHttp.body.ok === false && /https/i.test(publicHttp.body.error.message), publicHttp.body)
  // The authlib config merges with the saved one, so clear the jar first.
  await api('launch', { method: 'POST', body: { server: jid, launch: { authlib: { enabled: false, jar: '' } } } })
  const missingJar = await api('launch', { method: 'POST', body: { server: jid, launch: { authlib: { enabled: true, apiRoot: 'https://littleskin.cn/api/yggdrasil' } } } })
  check('enabled authlib requires a jar', missingJar.body.ok === false, missingJar.body)
  const badJar = await api('launch', { method: 'POST', body: { server: jid, launch: { authlib: { enabled: true, jar: '/opt/authlib', apiRoot: 'https://littleskin.cn/api/yggdrasil' } } } })
  check('jar must end with .jar', badJar.body.ok === false, badJar.body)

  const savedLaunch = await api('launch', { method: 'POST', body: { server: jid, launch: {
    javaCommand: '/usr/lib/jvm/java-21/bin/java',
    beforeArgs: '-Dfile.encoding=UTF-8 -XX:+UseG1GC',
    javaArgs: 'nogui --port 35565',
    afterArgs: '-Dfoo=bar',
    memoryMb: 4096,
    authlib: { enabled: true, jar: '/opt/authlib-injector.jar', apiRoot: 'https://littleskin.cn/api/yggdrasil', options: { noLogFile: true, usernameCheck: 'true', httpdPort: 25590 } },
  } } })
  check('launch config saved', savedLaunch.body.ok === true, savedLaunch.body)
  const display = savedLaunch.body.value.launchPreview.display
  check('custom java command used', display.startsWith('/usr/lib/jvm/java-21/bin/java '), display)
  check('args precede -jar', display.indexOf('-Dfile.encoding=UTF-8') < display.indexOf('-jar server.jar'), display)
  check('jar args follow -jar', display.indexOf('-jar server.jar nogui --port 35565') >= 0, display)
  check('authlib -javaagent present', display.includes('-javaagent:/opt/authlib-injector.jar=https://littleskin.cn/api/yggdrasil'), display)
  check('authlib option flags emitted', display.includes('-Dauthlibinjector.noLogFile') && display.includes('-Dauthlibinjector.usernameCheck=true') && display.includes('-Dauthlibinjector.httpdPort=25590'), display)
  check('all JVM args precede -jar', display.indexOf('-Dfoo=bar') < display.indexOf('-jar server.jar')
    && display.indexOf('-Xmx4096M') < display.indexOf('-jar server.jar')
    && display.indexOf('-javaagent:') < display.indexOf('-jar server.jar'), display)
  check('auto -Xmx appended after args', display.includes('-Xmx4096M'), display)

  // Starting the java entry must not crash: `java` is likely absent, so only the spawn error path matters.
  const listing = await api(`probe?dir=${encodeURIComponent(JAVA_DIR)}&server=${jid}`)
  check('probe includes the launch display', listing.body.ok === true && listing.body.value.launch.includes('-javaagent'), listing.body)

  // Clearing authlib removes the -javaagent.
  await api('launch', { method: 'POST', body: { server: jid, launch: { authlib: { enabled: false } } } })
  const cleared = (await getState(jid)).launchPreview.display
  check('disabling authlib drops the javaagent', !cleared.includes('-javaagent'), cleared)
  const toolLaunch = await tool.execute({ action: 'launch-get', server: jid })
  check('tool launch-get returns config', toolLaunch.ok === true && toolLaunch.data.launch.memoryMb === 4096)
  const toolSet = await tool.execute({ action: 'launch-set', server: jid, launch: { memoryMb: 2048 } })
  check('tool launch-set updates config', toolSet.ok === true && toolSet.data.launchConfig.memoryMb === 2048)
}

console.log('\npersistence across a module replacement')
{
  const onDisk = JSON.parse(fs.readFileSync(path.join(HOME, 'mc-server-console', 'state.json'), 'utf8'))
  check('servers array persisted', Array.isArray(onDisk.servers) && onDisk.servers.length >= 3, onDisk.servers?.length)
  check('shared settings persisted', typeof onDisk.shared === 'object' && onDisk.shared.autoRestart === true)
  check('launch config persisted per server', onDisk.servers.some((entry) => entry.launch?.memoryMb === 2048))
  check('jobs persisted per server', onDisk.servers.some((entry) => (entry.jobs?.length ?? 0) === 1), onDisk.servers.map((e) => [e.id, e.jobs?.length]))
  const reg = globalThis.__dshMcServerConsoleRegistry
  check('registry holds the live entries', reg.entries.size === onDisk.servers.length, reg.entries.size)
}

console.log('\nmodule replacement migrates instead of orphaning')
{
  const reg = globalThis.__dshMcServerConsoleRegistry
  check('registry published', reg !== undefined && reg.entries.size >= 1)
  const live = reg.find([...reg.entries.keys()].find((id) => reg.find(id)?.child !== null) ?? PRIMARY)
  check('a live entry exists for migration', live !== undefined)
  live.version = '1.0.0'
  live.errorGroups = undefined
  live.trackedTimers = undefined
  const mod2 = await import(`${path.join(BUNDLE, 'index.js')}?migrate=1`)
  const migratedReg = globalThis.__dshMcServerConsoleRegistry
  const migrated = migratedReg.find(PRIMARY)
  check('same registry instance survives', migratedReg === reg)
  check('same manager instance survives', migrated === live)
  check('new fields restored', migrated.jobs !== undefined && migrated.settings !== undefined && migrated.errorGroups instanceof Map && migrated.trackedTimers instanceof Set)
  check('methods replaced', typeof migrated.migrate === 'function' && typeof migrated.createAgentTask === 'function')
  const again = await import(`${path.join(BUNDLE, 'index.js')}?migrate=2`)
  check('a second import reuses it', globalThis.__dshMcServerConsoleRegistry === migratedReg && again.apply !== undefined)
}

console.log(`\n${failures.length === 0 ? 'all checks passed' : `${failures.length} check(s) failed`}`)
process.exit(failures.length === 0 ? 0 : 1)
