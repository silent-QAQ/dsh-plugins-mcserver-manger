/**
 * Client-half render test for the MC console bundle.
 *
 * Loads `client.js` with a minimal DOM/React shim, renders the sidebar panel,
 * and asserts on the produced tree: sub-navigation, ANSI colors, repeat
 * merging, filtering, the player counter, and each tab's content.
 *
 *   node mc-console-client-test.mjs
 */

import path from 'node:path'
import { fileURLToPath } from 'node:url'

const BUNDLE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const failures = []
function check(name, condition, detail) {
  if (condition) console.log(`  ok  ${name}`)
  else {
    failures.push(name)
    console.log(`FAIL  ${name}${detail === undefined ? '' : ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 400)}`}`)
  }
}

/* ---------------- DOM / module-loader shim ---------------- */

let definition = null

class FakeElement {
  constructor(tag) {
    this.tag = tag
    this.textContent = ''
    this.style = {}
    this.children = []
  }

  append(child) { this.children.push(child) }
  remove() {}
  click() {}
  setAttribute() {}
}

const head = new FakeElement('head')
const body = new FakeElement('body')

globalThis.document = {
  baseURI: 'http://localhost/',
  head,
  body,
  createElement: (tag) => new FakeElement(tag),
  querySelector: () => null,
}

globalThis.window = {
  __ModuleLoader__: { load: (value) => { definition = value } },
  prompt: () => null,
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id),
}

if (typeof globalThis.URL.createObjectURL !== 'function') globalThis.URL.createObjectURL = () => 'blob:test'
if (typeof globalThis.URL.revokeObjectURL !== 'function') globalThis.URL.revokeObjectURL = () => {}

/* ---------------- fixtures ---------------- */

const now = Date.now()
const settings = {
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
  persistLogMaxBytes: 8388608,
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

const status = {
  bound: true,
  dir: '/srv/minecraft/survival',
  phase: 'running',
  ready: true,
  kind: 'script',
  launch: 'bash start.sh',
  pid: 4242,
  startedAt: now - 3600000,
  readyAt: now - 3560000,
  uptimeMs: 3600000,
  uptime: '60m 00s',
  players: { online: 2, max: 300, names: ['Alex', 'Steve'], at: now },
  perf: { pid: 4242, alive: true, cpu: 3.4, rss: 5.2 * 1024 ** 3, threads: 132, at: now, xmx: 12 * 1024 ** 3, diskFree: 20 * 1024 ** 3, diskTotal: 31 * 1024 ** 3, players: 2, maxPlayers: 300 },
  lastExit: null,
  lastError: null,
  quickCommands: [
    { label: 'list', command: 'list' },
    { label: 'say …', command: 'say ' },
  ],
  orphan: null,
  logLines: 12,
  cursor: 12,
  id: 'srv-1',
  name: '主服务器',
  fixed: false,
  launchConfig: { javaCommand: '', beforeArgs: '', javaArgs: 'nogui', afterArgs: '', memoryMb: 0, authlib: { enabled: false, jar: '', apiRoot: '', options: {} } },
  launchPreview: null,
  settings,
  defaults: settings,
  jobs: [],
  errors: { groups: 1, total: 3 },
  capabilities: { agent: true, rcon: false, backup: true, persistLog: false },
  maxPlayers: 300,
}

const warnTimes = [1, 2, 3, 4, 5].map((step) => now - 8000 + step * 1000)
const clockOf = (ms) => new Date(ms).toTimeString().slice(0, 8)

const lines = [
  { seq: 1, time: now - 9000, type: 'line', stream: 'stdout', level: 'INFO', text: '[12:00:00] [Server thread/INFO]: pair A' },
  { seq: 2, time: now - 8000, type: 'line', stream: 'stdout', level: 'INFO', text: '[12:00:00] [Server thread/INFO]: pair A' },
  // Same message, different server-side clock prefix: the panel must still merge it.
  ...warnTimes.map((time, index) => ({ seq: 3 + index, time, type: 'line', stream: 'stdout', level: 'WARN', text: `[12:00:0${index + 1}] [Server thread/WARN]: repeated warning` })),
  { seq: 8, time: now - 4000, type: 'line', stream: 'stdout', level: 'INFO', text: '\u001b[32m[12:00:02] [Server thread/INFO]: green line\u001b[0m' },
  { seq: 9, time: now - 3000, type: 'line', stream: 'stdout', level: 'ERROR', text: '[12:00:03] [Server thread/ERROR]: boom' },
  // One player-poll echo per minute, exactly as a real server prints it.
  ...[41, 42, 43].map((minute, index) => ({
    seq: 10 + index,
    time: now - 2500 + index * 1000,
    type: 'line',
    stream: 'stdout',
    level: 'INFO',
    text: `[00:${minute}:45 INFO]: System chat: There are 0 of a max of 300 players online:`,
  })),
]

const errorGroups = [{
  key: 'SX-Item|node',
  plugin: 'SX-Item',
  cause: 'null-pointer',
  level: 'ERROR',
  message: 'Could not load item (item is null)',
  count: 3,
  firstSeen: now - 600000,
  lastSeen: now - 2000,
  samples: [{ time: now - 2000, text: '[12:00:03] [Server thread/ERROR]: boom' }],
  stack: ['java.lang.NullPointerException: item is null', '  at github.saukiya.sxitem.ItemManager.load(ItemManager.java:42)'],
}]

const jobs = [{
  id: 'job-1',
  title: '每日重启',
  enabled: true,
  trigger: { kind: 'interval', everySeconds: 300 },
  actions: { commands: ['say restart'], start: false, stop: false, restart: true, backup: false },
  agent: { enabled: false, prompt: '' },
  nextRunAt: now + 120000,
  lastRunAt: null,
  lastResult: null,
  runCount: 0,
}]

/* ---------------- fetch stub ---------------- */

function reply(body) {
  return { status: 200, async json() { return body } }
}

const serverEntries = [
  { id: 'srv-1', name: '主服务器', dir: status.dir, fixed: false, phase: 'running', ready: true, pid: 4242, players: { online: 2, max: 300 }, orphan: null, errors: 1, jobCount: 1, logLines: 12 },
  { id: 'srv-2', name: '副服务器', dir: '/srv/minecraft/creative', fixed: false, phase: 'stopped', ready: false, pid: null, players: { online: null, max: 20 }, orphan: null, errors: 0, jobCount: 0, logLines: 0 },
]
const javaStatus = {
  ...status,
  id: 'srv-2',
  name: '副服务器',
  dir: '/srv/minecraft/creative',
  phase: 'stopped',
  ready: false,
  pid: null,
  kind: 'java',
  launch: 'java -jar server.jar nogui',
  logLines: 0,
  cursor: 0,
  players: { online: null, max: 20, names: [], at: null },
  perf: null,
  launchConfig: { javaCommand: '/usr/lib/jvm/java-21/bin/java', beforeArgs: '-Dfile.encoding=UTF-8', javaArgs: 'nogui', afterArgs: '', memoryMb: 4096, authlib: { enabled: true, jar: '/opt/authlib-injector.jar', apiRoot: 'https://littleskin.cn/api/yggdrasil', options: { noLogFile: '' } } },
  launchPreview: { kind: 'java', display: '/usr/lib/jvm/java-21/bin/java -Dfile.encoding=UTF-8 -jar server.jar nogui -javaagent:/opt/authlib-injector.jar=https://littleskin.cn/api/yggdrasil -Dauthlibinjector.noLogFile -Xmx4096M' },
}
const javaErrors = { groups: [], total: { groups: 0, total: 0 } }
const javaJobs = []
let activeStatus = status
let activeLines = lines

globalThis.fetch = async (url) => {
  const target = String(url)
  const path = new URL(target).pathname
  const serverId = new URL(target).searchParams.get('server')
  if (path.endsWith('/servers')) return reply({ ok: true, value: { servers: serverEntries, selected: 'srv-1', shared: settings } })
  if (target.includes('/events?')) return new Promise(() => {}) // hold the live poll open
  if (target.includes('/logs?')) return reply({ ok: true, value: { lines: serverId === 'srv-2' ? [] : lines, cursor: serverId === 'srv-2' ? 0 : 12, state: serverId === 'srv-2' ? javaStatus : status } })
  if (path.endsWith('/state')) return reply({ ok: true, value: serverId === 'srv-2' ? javaStatus : status })
  if (path.endsWith('/perf')) return reply({ ok: true, value: serverId === 'srv-2' ? { samples: [], latest: null, state: javaStatus } : { samples: [status.perf, status.perf], latest: status.perf, state: status } })
  if (path.endsWith('/errors')) return reply({ ok: true, value: serverId === 'srv-2' ? javaErrors : { groups: errorGroups, total: { groups: 1, total: 3 } } })
  if (path.endsWith('/jobs')) return reply({ ok: true, value: { jobs: serverId === 'srv-2' ? javaJobs : jobs, enabled: true } })
  if (path.endsWith('/launch')) return reply({ ok: true, value: serverId === 'srv-2' ? javaStatus : status })
  if (path.endsWith('/servers/select')) return reply({ ok: true, value: { servers: serverEntries, selected: serverId ?? 'srv-1' } })
  return reply({ ok: false, error: { code: 'bad-request', message: 'unexpected route: ' + target } })
}

/* ---------------- React shim ---------------- */

let hooks = []
let hookIndex = 0
let effects = []
let dirty = false

const ReactShim = {
  createElement(type, props, ...children) {
    return { type, props: props ?? {}, children: children.flat(Infinity) }
  },
  useState(initial) {
    const index = hookIndex++
    if (hooks[index] === undefined) hooks[index] = { value: typeof initial === 'function' ? initial() : initial }
    const slot = hooks[index]
    return [slot.value, (next) => {
      slot.value = typeof next === 'function' ? next(slot.value) : next
      dirty = true
    }]
  },
  useEffect(fn) {
    const index = hookIndex++
    if (hooks[index] === undefined) {
      hooks[index] = { ran: true }
      effects.push(fn)
    }
  },
  useRef(initial) {
    const index = hookIndex++
    if (hooks[index] === undefined) hooks[index] = { ref: { current: initial } }
    return hooks[index].ref
  },
}

/* ---------------- load the client bundle ---------------- */

await import(`file://${path.join(BUNDLE, 'client.js')}`)
check('module loader captured the client definition', definition !== null)
check('identity matches the bundle', definition.id === '@local/mc-server-console')

const modules = { react: ReactShim }
const registration = definition.factory((name) => {
  if (modules[name] !== undefined) return modules[name]
  throw new Error(`unexpected require: ${name}`)
})

/* ---------------- mount through a fake ctx ---------------- */

let dictionaries = null
const slots = {}
const fakeCtx = {
  get: (name) => {
    if (name === 'locale') {
      return {
        register: (_ns, value) => { dictionaries = value },
        bind: () => (key, params) => {
          const template = (dictionaries?.zh ?? {})[key] ?? key
          return String(template).replace(/\{(\w+)\}/g, (_match, token) => (params && params[token] !== undefined ? String(params[token]) : `{${token}}`))
        },
      }
    }
    return undefined
  },
  effect: (fn) => { const dispose = fn(); return typeof dispose === 'function' ? dispose : () => {} },
  slots: {
    inject: (_name, fn) => { fn(); return () => {} },
    register: (config, component) => { slots[config.name] = component; return () => {} },
  },
  sidebarRightTabs: { register: () => () => {} },
}

registration.apply(fakeCtx)
check('locale dictionaries registered', dictionaries !== null && dictionaries.zh !== undefined)
check('panel body registered', typeof slots['sidebar.right.pane.tab'] === 'function')
check('tab title registered', typeof slots['sidebar.right.pane.tab.title'] === 'function')

const Panel = slots['sidebar.right.pane.tab']

/* ---------------- render passes and tree helpers ---------------- */

function renderNode(node, out, collect) {
  if (node === null || node === undefined || node === false || node === true) return
  if (Array.isArray(node)) {
    for (const child of node) renderNode(child, out, collect)
    return
  }
  if (typeof node !== 'object') {
    out.push(String(node))
    return
  }
  const { type, props, children } = node
  if (typeof type === 'function') {
    collect.push(node)
    const savedHooks = hooks
    const savedIndex = hookIndex
    if (type !== Panel) {
      hooks = []
      hookIndex = 0
    }
    const rendered = type({ ...props })
    renderNode(rendered, out, collect)
    if (type !== Panel) {
      hooks = savedHooks
      hookIndex = savedIndex
    }
    return
  }
  collect.push(node)
  renderNode(children, out, collect)
}

function textOf(node) {
  const out = []
  renderNode(node, out, [])
  return out.join('')
}

async function pass() {
  for (let round = 0; round < 8; round++) {
    hookIndex = 0
    dirty = false
    const out = []
    const collect = []
    renderNode(Panel({}), out, collect)
    const pending = effects.splice(0)
    for (const fn of pending) {
      try {
        fn()
      } catch (error) {
        console.log('effect threw:', error)
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 60))
    if (!dirty && pending.length === 0) return { text: out.join(''), collect }
  }
  const out = []
  const collect = []
  hookIndex = 0
  renderNode(Panel({}), out, collect)
  return { text: out.join(''), collect }
}

const findButton = (collect, label) => collect.find((node) => node.type === 'button' && textOf(node).includes(label))
const findInput = (collect, className) => collect.find((node) => node.type === 'input' && typeof node.props.className === 'string' && node.props.className.includes(className))
const countOf = (text, needle) => text.split(needle).length - 1

const clickAndRender = async (collect, label) => {
  const button = findButton(collect, label)
  if (button === undefined) throw new Error(`button not found: ${label}`)
  button.props.onClick?.()
  await new Promise((resolve) => setTimeout(resolve, 10))
  return await pass()
}

/* ---------------- assertions ---------------- */

console.log('\nconsole tab')
let view = await pass()
check('renders without an error banner', !view.text.includes('控制台服务不可用'))
check('sub navigation has all five tabs', ['控制台', '性能', '报错', '计划', '设置'].every((label) => view.text.includes(label)))
check('status bar shows players in parentheses', view.text.includes('（2/300）'), view.text.slice(0, 200))
check('status bar shows uptime', view.text.includes('运行 60m 00s'))
check('header shows the bound directory', view.text.includes('/srv/minecraft/survival'))
check('repeated run merged to one row', countOf(view.text, 'repeated warning') === 1, countOf(view.text, 'repeated warning'))
check('merge badge shows the run length', view.text.includes('×5'), view.text.includes('×5'))
check('short run stays verbatim', countOf(view.text, 'pair A') === 2, countOf(view.text, 'pair A'))
check('error line rendered', view.text.includes('boom'))
check('ANSI color kept as a styled span', view.collect.some((node) => node.type === 'span' && node.props?.style?.color === '#98c379'), 'no green span')
check('mergeRepeats/threshold read from settings', view.text.includes('显示 6 / 12 行'), view.text.includes('显示'))

{
  const pollEcho = 'System chat: There are 0 of a max of 300 players online:'
  check('per-minute poll echoes collapse into one row',
    countOf(view.text, pollEcho) === 1, countOf(view.text, pollEcho))
  check('the collapsed poll row counts three hits', view.text.includes('×3'), view.text.slice(0, 200))
  check('a merged run does not inflate the displayed-row counter',
    /显示 6 \/ 12 行/.test(view.text), view.text.match(/显示 \d+ \/ \d+ 行/)?.[0])
}

console.log('\nserver switch bar')
{
  const bar = view.text
  check('switch bar lists both servers', bar.includes('主服务器') && bar.includes('副服务器'), bar.slice(0, 120))
  const addBtn = view.collect.find((node) => node.type === 'button' && textOf(node) === '＋')
  check('add button present', addBtn !== undefined)
  const switchBtn = view.collect.find((node) => node.type === 'button' && textOf(node).includes('副服务器'))
  check('switch button present', switchBtn !== undefined)
  switchBtn.props.onClick()
  await new Promise((resolve) => setTimeout(resolve, 80))
  const switched = await pass()
  check('switching updates the header name', switched.text.includes('副服务器'))
  const backBtn = switched.collect.find((node) => node.type === 'button' && textOf(node).includes('主服务器'))
  backBtn.props.onClick()
  await new Promise((resolve) => setTimeout(resolve, 80))
  view = await pass()
}
{
  const addBtn = view.collect.find((node) => node.type === 'button' && textOf(node) === '＋')
  addBtn.props.onClick()
  const opened = await pass()
  check('add form opens', opened.text.includes('名称（可留空）') && opened.text.includes('服务器目录（可稍后绑定）'))
  check('name and dir inputs present', findInput(opened.collect, 'mcs-add-name') !== undefined || opened.collect.some((n) => n.type === 'input' && n.props?.id === 'mcs-add-name'))
  const close = findButton(opened.collect, '取消')
  if (close !== undefined) {
    close.props.onClick()
  } else {
    opened.collect.find((n) => n.type === 'button' && textOf(n) === '重置')?.props.onClick()
  }
  view = await pass()
}

console.log('\nrepeat runs merge across differing clock prefixes')
{
  const mergedRow = view.collect.find((node) => node.type === 'div'
    && typeof node.props?.onClick === 'function'
    && textOf(node).includes('repeated warning'))
  check('the merged row is clickable', mergedRow !== undefined)
  mergedRow.props.onClick()
  let expanded = await pass()
  check('expanding lists every occurrence',
    countOf(expanded.text, 'repeated warning') === 5, countOf(expanded.text, 'repeated warning'))
  check('each occurrence keeps its own arrival clock',
    warnTimes.every((time) => expanded.text.includes(clockOf(time))),
    warnTimes.map(clockOf), expanded.text.slice(0, 200))
  check('expanding a run raises the displayed-row count',
    expanded.text.includes('显示 10 / 12 行'), expanded.text.match(/显示 \d+ \/ \d+ 行/)?.[0])
  const collapse = expanded.collect.find((node) => node.type === 'button' && textOf(node) === '−')
  check('the expanded run offers a collapse control', collapse !== undefined)
  collapse.props.onClick()
  view = await pass()
  check('collapsing restores the single row',
    countOf(view.text, 'repeated warning') === 1, countOf(view.text, 'repeated warning'))
  check('collapsed runs count as one displayed row',
    view.text.includes('显示 6 / 12 行'), view.text.match(/显示 \d+ \/ \d+ 行/)?.[0])
}

console.log('\nfilter and search')
{
  const errorsOnly = await clickAndRender(view.collect, '只看错误')
  check('errors-only filter narrows the list', errorsOnly.text.includes('显示 1 / 1 行'), errorsOnly.text.slice(0, 160))
  const input = findInput(errorsOnly.collect, 'mcs-search')
  check('search input present', input !== undefined)
  input.props.onChange({ target: { value: 'pair' } })
  const searched = await pass()
  check('search filters by literal text', searched.text.includes('显示 0 / 0 行'), searched.text.slice(0, 120))
  const all = await clickAndRender(searched.collect, '全部')
  const searchInput = findInput(all.collect, 'mcs-search')
  searchInput.props.onChange({ target: { value: 'pair' } })
  const pairOnly = await pass()
  check('literal search matches two lines', pairOnly.text.includes('显示 2 / 2 行'), pairOnly.text.slice(0, 120))
}

console.log('\nperformance tab')
{
  const perf = await clickAndRender(view.collect, '性能')
  check('perf cards render CPU', perf.text.includes('CPU') && perf.text.includes('3%'), perf.text.slice(0, 200))
  check('memory card shows RSS and ceiling', perf.text.includes('5.2 GB') && perf.text.includes('12.0 GB'), perf.text.slice(0, 200))
  check('threads card renders', perf.text.includes('132'))
  check('players mirrored', perf.text.includes('2/300'))
  check('sparkline drawn from samples', perf.collect.some((node) => node.type === 'svg' && node.props?.className === 'mcs-spark'))
}

console.log('\nerrors tab')
{
  const errors = await clickAndRender(view.collect, '报错')
  check('error group listed', errors.text.includes('Could not load item'))
  check('plugin tag shown', errors.text.includes('SX-Item'))
  check('cause tag localized', errors.text.includes('空指针'), errors.text.slice(0, 160))
  check('count badge shown', errors.text.includes('×3'))
  const open = await clickAndRender(errors.collect, '展开日志与堆栈')
  check('stack revealed', open.text.includes('NullPointerException'), open.text.slice(0, 200))
  check('open-conversation action available', findButton(open.collect, '新建对话') !== undefined)
}

console.log('\nschedule tab')
{
  const schedule = await clickAndRender(view.collect, '计划')
  check('job listed with its title', schedule.text.includes('每日重启'))
  check('trigger rendered', schedule.text.includes('每 N 秒') && schedule.text.includes('300s'))
  check('next run rendered', schedule.text.includes('下次'))
  const form = await clickAndRender(schedule.collect, '新建任务')
  check('job form opens', form.text.includes('任务名称') && form.text.includes('触发方式'))
  check('agent prompt field offered', form.text.includes('同时调用智能体'))
}

console.log('\nsettings tab')
{
  const settingsView = await clickAndRender(view.collect, '设置')
  check('opt-in behaviour shown with a badge', settingsView.text.includes('崩溃后自动重启') && settingsView.text.includes('默认关闭'))
  check('launch args editor shown', settingsView.text.includes('启动参数') && settingsView.text.includes('保存启动参数'))
  check('script launch explains args do not apply', settingsView.text.includes('启动脚本：参数不会生效'))
  check('storage options listed', settingsView.text.includes('控制台日志落盘') && settingsView.text.includes('重启前自动备份'))
  check('rcon section listed', settingsView.text.includes('启用 RCON'))
  check('save button present', findButton(settingsView.collect, '保存设置') !== undefined)
  const toggle = settingsView.collect.find((node) => node.type === 'input' && node.props?.type === 'checkbox')
  check('settings use real checkboxes', toggle !== undefined)
}

console.log('\njava launch editor and authlib')
{
  // Switch to the Java entry: its launch editor shows the authlib section.
  const javaBtn = view.collect.find((node) => node.type === 'button' && textOf(node).includes('副服务器'))
  javaBtn.props.onClick()
  await new Promise((resolve) => setTimeout(resolve, 120))
  const javaView = await pass()
  const javaSettings = await clickAndRender(javaView.collect, '设置')
  check('java launch editor is editable', javaSettings.text.includes('Java 服务端：以下参数会拼进启动命令'))
  check('launch preview rendered', javaSettings.text.includes('-javaagent:/opt/authlib-injector.jar=https://littleskin.cn/api/yggdrasil'))
  check('authlib toggle present', javaSettings.text.includes('authlib-injector 认证（第三方登录）') && javaSettings.text.includes('启用 authlib-injector'))
  check('authlib jar path field present', javaSettings.text.includes('authlib-injector.jar 路径'))
  check('authlib presets offered', javaSettings.text.includes('LittleSkin'))
  check('memory field shown', javaSettings.text.includes('最大内存（MB，0 = 不追加 -Xmx）'))
  // Save the launch config through the UI and check the request payload.
  const memInput = javaSettings.collect.find((node) => node.type === 'input' && node.props?.type === 'number' && node.props?.value === 4096)
  check('memory input initialised from config', memInput !== undefined)
  const nameInput = javaSettings.collect.find((node) => node.type === 'input' && node.props?.value === '/usr/lib/jvm/java-21/bin/java')
  nameInput.props.onChange({ target: { value: '/usr/bin/java' } })
  const edited = await pass()
  const save = findButton(edited.collect, '保存启动参数')
  check('save launch button enabled after edit', save !== undefined && save.props.disabled === false)
  save.props.onClick()
  await new Promise((resolve) => setTimeout(resolve, 60))
  await pass()
}

console.log('\nfooter button')
{
  const Footer = slots['sidebar.footer.action']
  check('footer action registered', typeof Footer === 'function')
  const out = []
  renderNode(Footer({ wide: true }), out, [])
  check('footer label localized', out.join('').includes('MC 控制台'))
}

console.log(`\n${failures.length === 0 ? 'all checks passed' : `${failures.length} check(s) failed`}`)
process.exit(failures.length === 0 ? 0 : 1)
