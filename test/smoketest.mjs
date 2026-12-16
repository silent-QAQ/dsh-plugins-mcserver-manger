/** Standalone smoke test for the mc-server-console Host half (fake server + real bind detection). */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import os from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'

const BUNDLE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
// Every fixture lives in one throwaway workspace, and the test runs inside it so
// the plugin's relative-path handling can be exercised too.
const WORKSPACE = fs.mkdtempSync(path.join(os.tmpdir(), 'mcs-workspace-'))
process.chdir(WORKSPACE)
process.on('exit', () => { try { fs.rmSync(WORKSPACE, { recursive: true, force: true }) } catch { /* best effort */ } })
const FAKE_DIR = path.join(WORKSPACE, '.mcs-test-server')
const PUMPKIN_DIR = path.join(WORKSPACE, 'pumpkin-server')
const JAVA_DIR = path.join(WORKSPACE, 'java-server')
// Isolate the harness profile state: this test binds and starts servers, so it
// must never touch the real $DSH_HOME binding of the live panel.
process.env.DSH_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'mcs-smoke-'))

const failures = []
function check(name, condition, detail) {
  if (condition) console.log(`  ok  ${name}`)
  else {
    failures.push(name)
    console.log(`FAIL  ${name}${detail !== undefined ? ` — ${detail}` : ''}`)
  }
}

// --- fake server fixture -------------------------------------------------
fs.mkdirSync(FAKE_DIR, { recursive: true })
fs.writeFileSync(path.join(FAKE_DIR, 'start.sh'), `#!/bin/bash
echo "[INFO] Starting fake Minecraft server..."
echo "[INFO] Loading world"
while read -r line; do
  if [ "$line" = "stop" ]; then
    echo "[INFO] Saving worlds"
    echo "[INFO] Stopping server"
    exit 0
  fi
  echo "[INFO] Executed: $line"
done
sleep 1
exit 0
`)
fs.chmodSync(path.join(FAKE_DIR, 'start.sh'), 0o755)

// Detection fixtures: a Pumpkin binary, a Java server jar, and the start script above.
fs.mkdirSync(PUMPKIN_DIR, { recursive: true })
fs.writeFileSync(path.join(PUMPKIN_DIR, 'pumpkin'), '#!/bin/bash\necho pumpkin\n')
fs.chmodSync(path.join(PUMPKIN_DIR, 'pumpkin'), 0o755)
fs.mkdirSync(JAVA_DIR, { recursive: true })
fs.writeFileSync(path.join(JAVA_DIR, 'server.jar'), '')

// --- mount the plugin through a fake ctx ---------------------------------
const routes = new Map()
const tools = new Map()
const ctx = {
  get: (name) => (name === 'connection'
    ? { fetch: { register: (route) => { routes.set(route.path, route); return async () => {} } } }
    : undefined),
  tools: { register: (tool) => { tools.set(tool.name, tool); return () => {} } },
  effect: () => {},
}
const { apply } = await import(path.join(BUNDLE, 'index.js'))
apply(ctx, {})

check('routes registered', routes.size === 30, `got ${routes.size}`)


check('tool registered', tools.has('mc_server'))

const api = async (route, init) => {
  const [pathPart] = route.split('?')
  const marker = route.slice(pathPart.length)
  const handler = routes.get(`/api/mc-server-console/${pathPart}`)
  if (handler === undefined) throw new Error(`no route ${route}`)
  const request = new Request(`http://localhost/api/mc-server-console/${route}${init?.query ?? ''}`, {
    method: init?.method ?? 'GET',
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    headers: init?.body !== undefined ? { 'content-type': 'application/json' } : undefined,
  })
  const response = await handler.fetch(request)
  return { status: response.status, body: await response.json() }
}

// One server entry must exist before the server routes can address one.
const addEntry = await api('servers/add', { method: 'POST', body: { name: 'smoke' } })
if (!addEntry.body.ok) { console.log('FAIL  could not create a server entry:', JSON.stringify(addEntry.body)); process.exitCode = 1 }
const SERVER_ID = addEntry.body.value.id

// --- probe (read-only server detection) ---------------------------------
let r
r = await api('probe', { query: `?dir=${encodeURIComponent('pumpkin-server')}&server=${SERVER_ID}` })
check('probe reports pumpkin kind', r.body.ok === true && r.body.value.kind === 'pumpkin', JSON.stringify(r.body))
r = await api('probe', { query: `?dir=${encodeURIComponent('java-server')}&server=${SERVER_ID}` })
check('probe reports java kind', r.body.ok === true && r.body.value.kind === 'java', JSON.stringify(r.body))
r = await api('probe', { query: `?dir=${encodeURIComponent('.mcs-test-server')}&server=${SERVER_ID}` })
check('probe reports script kind', r.body.ok === true && r.body.value.kind === 'script', JSON.stringify(r.body))
r = await api('probe', { query: `?dir=does-not-exist&server=${SERVER_ID}` })
check('probe rejects missing dir', r.body.ok === false && r.body.error.code === 'invalid-dir', JSON.stringify(r.body))

// --- binding: negative and fake-server positive --------------------------
r = await api('bind', { method: 'POST', body: { server: SERVER_ID, dir: 'does-not-exist' } })
check('bind rejects missing dir', r.body.ok === false && r.body.error.code === 'invalid-dir', JSON.stringify(r.body))

r = await api('bind', { method: 'POST', body: { server: SERVER_ID } })
check('bind rejects empty dir', r.body.ok === false && r.body.error.code === 'bad-request', JSON.stringify(r.body))

r = await api('bind', { method: 'POST', body: { server: SERVER_ID, dir: FAKE_DIR } })
check('bind accepts fake server dir', r.body.ok === true && r.body.value.kind === 'script', JSON.stringify(r.body))

// --- start / console / command / stop -----------------------------------
r = await api('start', { method: 'POST', body: { server: SERVER_ID } })
check('start ok', r.body.ok === true, JSON.stringify(r.body))

// collect events via the long-poll endpoint
let cursor = 0
let collected = []
const collectUntil = async (predicate, rounds = 40) => {
  for (let round = 0; round < rounds && !predicate(collected); round++) {
    const poll = await api('events', { query: `?server=${SERVER_ID}&since=${cursor}&wait=500` })
    cursor = poll.body.value.cursor
    collected = collected.concat(poll.body.value.events)
  }
}
await collectUntil(events => events.some(e => e.type === 'line' && /Starting fake/.test(e.text)))
check('startup lines captured', collected.some(e => e.type === 'line' && /Starting fake/.test(e.text)), JSON.stringify(collected.slice(0, 8)))
check('state event captured', collected.some(e => e.type === 'state' && ['starting', 'running'].includes(e.state.phase)), JSON.stringify(collected.map(e => e.type)))

r = await api('command', { method: 'POST', body: { server: SERVER_ID, command: '/say hello' } })
check('command ok and slash stripped', r.body.ok === true && r.body.value.sent === 'say hello', JSON.stringify(r.body))

for (let round = 0; round < 30 && !collected.some(e => e.type === 'line' && /Executed: say hello/.test(e.text)); round++) {
  const poll = await api('events', { query: `?server=${SERVER_ID}&since=${cursor}&wait=500` })
  cursor = poll.body.value.cursor
  collected = collected.concat(poll.body.value.events)
}
check('command echo reached console', collected.some(e => e.type === 'line' && /Executed: say hello/.test(e.text)))

r = await api('logs', { query: `?server=${SERVER_ID}&since=0&limit=10` })
check('logs returns lines', Array.isArray(r.body.value.lines) && r.body.value.lines.length > 0)

r = await api('stop', { method: 'POST', body: { server: SERVER_ID } })
check('stop ok', r.body.ok === true, JSON.stringify(r.body))
for (let round = 0; round < 30; round++) {
  const poll = await api('events', { query: `?server=${SERVER_ID}&since=${cursor}&wait=500` })
  cursor = poll.body.value.cursor
  collected = collected.concat(poll.body.value.events)
  if (poll.body.value.state.phase === 'stopped') break
}
const finalState = await api(`state?server=${SERVER_ID}`)
check('server stopped after stop', finalState.body.value.phase === 'stopped', JSON.stringify(finalState.body.value))
check('graceful stop text seen', collected.some(e => e.type === 'line' && /Saving worlds|Stopping server/.test(e.text)))

r = await api('command', { method: 'POST', body: { command: 'list' } })
check('command refused when stopped', r.body.ok === false && r.body.error.code === 'not-running', JSON.stringify(r.body))

// --- the agent tool (same operations, tool path) -------------------------
const tool = tools.get('mc_server')
let out = await tool.execute({ action: 'bind', dir: FAKE_DIR }, {})
check('tool bind ok', out.ok === true, JSON.stringify(out))
out = await tool.execute({ action: 'start' }, {})
check('tool start ok', out.ok === true, JSON.stringify(out))
await delay(800)
out = await tool.execute({ action: 'command', command: 'list' }, {})
check('tool command ok', out.ok === true, JSON.stringify(out))
out = await tool.execute({ action: 'logs', limit: 20 }, {})
check('tool logs ok', out.ok === true && out.data.lines.length > 0, JSON.stringify(out).slice(0, 200))
out = await tool.execute({ action: 'status' }, {})
check('tool status ok', out.ok === true && ['starting', 'running'].includes(out.data.phase), JSON.stringify(out).slice(0, 200))

// Regression: restart while running must stop AND spawn a new process.
const pidBefore = (await api(`state?server=${SERVER_ID}`)).body.value.pid
out = await tool.execute({ action: 'restart' }, {})
check('tool restart ok', out.ok === true, JSON.stringify(out))
let restarted = false
for (let i = 0; i < 60 && !restarted; i++) {
  await delay(250)
  const st = (await api(`state?server=${SERVER_ID}`)).body.value
  if (['starting', 'running'].includes(st.phase) && st.pid !== null && st.pid !== pidBefore) restarted = true
}
check('restart spawned a new process', restarted, JSON.stringify((await api(`state?server=${SERVER_ID}`)).body.value))

out = await tool.execute({ action: 'stop' }, {})
check('tool stop ok', out.ok === true, JSON.stringify(out))
for (let i = 0; i < 30; i++) {
  await delay(200)
  const st = await api(`state?server=${SERVER_ID}`)
  if (st.body.value.phase === 'stopped') break
}
out = await tool.execute({ action: 'command', command: 'list' }, {})
check('tool command refused when stopped', out.ok === false, JSON.stringify(out))

// --- module replacement must keep the same manager (orphan prevention) ---
const registryRef = globalThis.__dshMcServerConsoleRegistry
check('registry registered on globalThis', registryRef !== undefined)
const managerRef = registryRef.find(SERVER_ID)
check('server entry reachable through the registry', managerRef !== undefined)
r = await api('bind', { method: 'POST', body: { server: SERVER_ID, dir: FAKE_DIR } })
check('bind fake server for reload test', r.body.ok === true, JSON.stringify(r.body))
r = await api('start', { method: 'POST', body: { server: SERVER_ID } })
check('start fake server for reload test', r.body.ok === true, JSON.stringify(r.body))
await delay(400)
const runningBefore = (await api(`state?server=${SERVER_ID}`)).body.value
const routes2 = new Map()
const tools2 = new Map()
const ctx2 = {
  get: (name) => (name === 'connection'
    ? { fetch: { register: (route) => { routes2.set(route.path, route); return async () => {} } } }
    : undefined),
  tools: { register: (tool) => { tools2.set(tool.name, tool); return () => {} } },
  effect: () => {},
}
const mod2 = await import(`${path.join(BUNDLE, 'index.js')}?reimport=1`)
mod2.apply(ctx2, {})
check('module re-import reuses the same registry', globalThis.__dshMcServerConsoleRegistry === registryRef && mod2.apply !== undefined)
check('module re-import reuses the same manager', globalThis.__dshMcServerConsoleRegistry.find(SERVER_ID) === managerRef)
const api2 = async (route, init) => {
  const [pathPart] = route.split('?')
  const handler = routes2.get(`/api/mc-server-console/${pathPart}`)
  const request = new Request(`http://localhost/api/mc-server-console/${route}${init?.query ?? ''}`, {
    method: init?.method ?? 'GET',
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    headers: init?.body !== undefined ? { 'content-type': 'application/json' } : undefined,
  })
  const response = await handler.fetch(request)
  return { status: response.status, body: await response.json() }
}
const runningAfter = (await api2(`state?server=${SERVER_ID}`)).body.value
check('manager kept the child across module re-import', ['starting', 'running'].includes(runningAfter.phase) && runningAfter.pid === runningBefore.pid, JSON.stringify(runningAfter).slice(0, 200))
await api2('stop', { method: 'POST', body: { server: SERVER_ID } })
for (let i = 0; i < 30; i++) {
  await delay(200)
  if ((await api2(`state?server=${SERVER_ID}`)).body.value.phase === 'stopped') break
}

// --- unmanaged leftover process: detect, refuse, drop --------------------
const external = spawn('bash', ['start.sh'], { cwd: FAKE_DIR, stdio: ['pipe', 'pipe', 'pipe'] })
await delay(300)
managerRef.statePid = external.pid
managerRef.persist()
managerRef.checkOrphan()
const withOrphan = (await api2(`state?server=${SERVER_ID}`)).body.value
check('orphan reported in status', withOrphan.orphan !== null && withOrphan.orphan.pid === external.pid, JSON.stringify(withOrphan.orphan))
const refused = await api2('start', { method: 'POST', body: { server: SERVER_ID } })
check('start refuses while an orphan lives', refused.body.ok === false && refused.body.error.code === 'orphan-running', JSON.stringify(refused.body))
const dropped = await api2('drop-orphan', { method: 'POST', body: { server: SERVER_ID } })
check('drop-orphan ok', dropped.body.ok === true, JSON.stringify(dropped.body))
const withoutOrphan = (await api2(`state?server=${SERVER_ID}`)).body.value
check('orphan cleared after drop', withoutOrphan.orphan === null, JSON.stringify(withoutOrphan.orphan))
let externalAlive = true
try { process.kill(external.pid, 0) } catch { externalAlive = false }
check('external process ended', !externalAlive)

// --- finally: bind the pumpkin fixture (detection only) -------------------
if (fs.existsSync('pumpkin-server')) {
  r = await api('bind', { method: 'POST', body: { server: SERVER_ID, dir: 'pumpkin-server' } })
  check('pumpkin dir binds and reports its kind', r.body.ok === true && r.body.value.kind === 'pumpkin', JSON.stringify(r.body))
}

console.log(failures.length === 0 ? '\nALL TESTS PASSED' : `\n${failures.length} FAILURES: ${failures.join(', ')}`)
process.exit(failures.length === 0 ? 0 : 1)
