/**
 * Browser half of the MC server console bundle.
 *
 * Registers a right-Sidebar tab type (`mc-server-console`) with four areas
 * behind one sub-navigation bar:
 *
 * - 控制台 console: live output with level filter, search, ANSI colors and
 *   repeated-line merging, quick commands, command input and history,
 * - 性能 performance: CPU / RSS / threads / players / disk samples,
 * - 报错 errors: failures grouped by plugin and cause, with a one-click
 *   "open a conversation" action,
 * - 计划 schedule: interval, cron, and one-shot jobs that may also prompt an
 *   agent,
 * - 设置 settings: opt-in features (auto restart, log file, backups, RCON…).
 *
 * All server state comes from the Host half through `/api/mc-server-console/*`.
 */
window.__ModuleLoader__.load({
  id: '@local/mc-server-console',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    /* ---------------- identity and copy ---------------- */

    const NS = 'mcServerConsole'
    const ID = '@local/mc-server-console'
    const KIND = 'mc-server-console'
    const API = 'api/mc-server-console'

    const zh = {
      'tab.title': 'MC 控制台',
      'tab.guideDescription': '绑定一个 Minecraft 服务器目录（Pumpkin 可执行文件 / server.jar / start.sh），管理进程、指令、性能、报错与定时任务。',
      'footer.tooltip': '打开 MC 服务器控制台',
      'panel.addServer': '添加服务器',
      'panel.newServer': '新服务器',
      'panel.serverName': '名称（可留空）',
      'panel.serverDir': '服务器目录（可稍后绑定）',
      'panel.addServerOk': '已添加服务器',
      'panel.removeServer': '移除',
      'panel.removeServerConfirm': '移除这个服务器条目？（不会停止进程；运行中不能移除）',
      'panel.renameServer': '重命名',
      'panel.serverRunning': '运行中',
      'panel.switchBar': '服务器',
      'panel.switchEmpty': '还没有服务器，先添加一个。',
      'panel.switchAdd': '＋',
      'panel.serverPick': '选择要管理的服务器',
      'panel.launchArgs': '启动参数',
      'panel.launchPreview': '实际启动命令',
      'panel.launchSave': '保存启动参数',
      'panel.launchSaved': '启动参数已保存',
      'panel.launchKind.script': '启动脚本：参数不会生效（由脚本决定）',
      'panel.launchKind.pumpkin': 'Pumpkin：参数不会生效',
      'panel.launchKind.java': 'Java 服务端：以下参数会拼进启动命令',
      'panel.launchKind.custom': '自定义启动命令：由插件配置决定',
      'panel.javaCommand': 'Java 路径（留空用默认 java）',
      'panel.beforeArgs': '前置 JVM 参数（-jar 之前）',
      'panel.javaArgs': '服务端参数（-jar 之后）',
      'panel.afterArgs': '后置 JVM 参数（-D 等）',
      'panel.memoryMb': '最大内存（MB，0 = 不追加 -Xmx）',
      'panel.authlib': 'authlib-injector 认证（第三方登录）',
      'panel.authlibHint': '启用后会在 JVM 参数里加入 -javaagent:<jar>=<验证服务器地址>，用于离线/第三方验证服务器。',
      'panel.authlibJar': 'authlib-injector.jar 路径',
      'panel.authlibApi': '验证服务器地址（Yggdrasil API）',
      'panel.authlibApiPlaceholder': 'https://littleskin.cn/api/yggdrasil',
      'panel.authlibPresets': '常用验证服务器',
      'panel.authlibOptions': '高级选项（-Dauthlibinjector.*）',
      'panel.authlibNoLogFile': '不写 authlib-injector.log',
      'panel.authlibUsernameCheck': '校验用户名（usernameCheck）',
      'panel.authlibMojangNamespace': 'Mojang 命名空间',
      'panel.authlibHttpdPort': '内置 HTTP 端口（留空用默认）',
      'panel.authlibEnabled': '启用 authlib-injector',
      'panel.authlibBad': 'authlib-injector 配置不完整：{message}',
      'panel.addServerBad': '添加失败：{message}',
      'panel.removeServerBad': '移除失败：{message}',
      'panel.renameBad': '重命名失败：{message}',
      'panel.badDir': '目录不可用：{message}',
      'panel.notBound': '尚未绑定服务器目录',
      'panel.notBoundHint': '选择一个包含 Pumpkin 可执行文件、server.jar 或 start.sh 的目录。',
      'panel.bind': '选择目录…',
      'panel.rebind': '换目录…',
      'panel.bindPrompt': '输入服务器目录的绝对路径：',
      'panel.bindFailed': '绑定失败：{message}',
      'panel.bindRunning': '绑定失败：{message} 正在运行的条目不能改绑；请先关闭它，或用「＋」添加一个新服务器再绑定该目录。',
      'panel.actionFailed': '操作失败：{message}',
      'panel.start': '启动',
      'panel.stop': '关闭',
      'panel.restart': '重启',
      'panel.backup': '备份',
      'panel.backingUp': '备份中…',
      'panel.reset': '重置',
      'panel.send': '发送',
      'panel.commandPlaceholder': '输入指令，回车发送（↑↓ 历史）',
      'panel.commandDisabled': '启动服务器后可输入指令',
      'panel.quickCommands': '常用指令（点击填入）',
      'panel.consoleEmpty': '控制台暂无输出',
      'panel.jumpLatest': '回到底部',
      'panel.logDropped': '（部分较早的日志已被丢弃）',
      'panel.launch': '启动方式',
      'panel.pid': '进程',
      'panel.phase.stopped': '已关闭',
      'panel.phase.starting': '启动中',
      'panel.phase.running': '运行中',
      'panel.phase.stopping': '关闭中',
      'panel.ready': '已就绪',
      'panel.notReady': '加载中',
      'panel.systemUnavailable': '控制台服务不可用，请检查插件是否已启用。',
      'panel.orphan': '检测到遗留服务器进程（pid {pid}），面板无法管理它，也无法启动新实例。',
      'panel.dropOrphan': '结束该进程',
      'panel.agentUnavailable': '当前 Host 不提供会话创建能力，无法新建对话。',
      'panel.tab.console': '控制台',
      'panel.tab.perf': '性能',
      'panel.tab.errors': '报错',
      'panel.tab.schedule': '计划',
      'panel.tab.settings': '设置',
      'status.players': '（{online}/{max}）',
      'status.playersUnknown': '（–/{max}）',
      'status.playersNone': '（–/–）',
      'status.uptime': '运行 {duration}',
      'status.cpu': 'CPU {cpu}',
      'status.mem': '内存 {rss}/{xmx}',
      'status.lines': '{count} 行',
      'console.filter.all': '全部',
      'console.filter.errors': '只看错误',
      'console.searchPlaceholder': '搜索日志…',
      'console.regex': '.*',
      'console.regexTitle': '正则模式',
      'console.clear': '清屏',
      'console.export': '导出',
      'console.count': '显示 {shown} / {total} 行',
      'console.countTitle': '显示行数 / 命中行数；合并的重复行按 1 行计',
      'console.merged': '×{count}',
      'console.mergedTitle': '重复 {count} 次（{from} – {to}），点击展开',
      'console.mergedTitleOpen': '重复 {count} 次（{from} – {to}），点击收起',
      'console.noMatch': '没有匹配的行',
      'perf.title': '性能',
      'perf.cpu': 'CPU',
      'perf.memory': '内存',
      'perf.threads': '线程',
      'perf.uptime': '运行时长',
      'perf.players': '在线人数',
      'perf.disk': '磁盘剩余',
      'perf.samples': '采样 {count} 次',
      'perf.metricsOff': '性能采样已在设置中关闭。',
      'perf.enable': '开启采样',
      'perf.noProcess': '当前没有服务器进程，数据为空。',
      'perf.since': '最近 {minutes} 分钟',
      'perf.cpuSeries': 'CPU %',
      'perf.memSeries': '内存',
      'errors.title': '报错收集',
      'errors.empty': '还没有收集到报错。',
      'errors.total': '{groups} 组 / {count} 次',
      'errors.clear': '清空',
      'errors.newTask': '新建对话',
      'errors.newTaskAll': '全部新建对话',
      'errors.taskTitle': 'MC 报错分析',
      'errors.taskCreated': '已新建对话：{title}',
      'errors.expand': '展开日志与堆栈',
      'errors.collapse': '收起',
      'errors.count': '×{count}',
      'errors.lastSeen': '最近 {time}',
      'errors.pluginUnknown': '未识别插件',
      'errors.cause.other': '其他',
      'errors.cause.null-pointer': '空指针',
      'errors.cause.class-cast': '类型转换',
      'errors.cause.concurrent-modification': '并发修改',
      'errors.cause.out-of-memory': '内存不足',
      'errors.cause.dependency-missing': '依赖缺失',
      'errors.cause.network': '网络',
      'errors.cause.database': '数据库',
      'errors.cause.scheduler': '调度器',
      'errors.cause.configuration': '配置',
      'errors.cause.permission': '权限',
      'errors.cause.world': '世界/区块',
      'errors.cause.protocol': '协议',
      'errors.cause.startup': '启动',
      'schedule.title': '计划任务',
      'schedule.enabled': '启用计划任务',
      'schedule.empty': '还没有任务。',
      'schedule.new': '新建任务',
      'schedule.edit': '编辑',
      'schedule.cancel': '取消',
      'schedule.save': '保存任务',
      'schedule.run': '立即运行',
      'schedule.delete': '删除',
      'schedule.next': '下次 {time}',
      'schedule.last': '上次 {time}',
      'schedule.never': '未运行',
      'schedule.titleField': '任务名称',
      'schedule.trigger': '触发方式',
      'schedule.trigger.interval': '每 N 秒',
      'schedule.trigger.cron': 'Cron 表达式',
      'schedule.trigger.at': '指定时间',
      'schedule.everySeconds': '间隔（秒）',
      'schedule.cronHint': '分 时 日 月 周，例如 */30 * * * *',
      'schedule.commands': '控制台指令（每行一条）',
      'schedule.serverActions': '服务器动作',
      'schedule.action.start': '启动',
      'schedule.action.stop': '关闭',
      'schedule.action.restart': '重启',
      'schedule.action.backup': '备份世界',
      'schedule.agent': '同时调用智能体',
      'schedule.agentPrompt': '给智能体的提示词（可用 {dir} {phase} {players} {maxPlayers} {errors} {time}）',
      'schedule.result': '结果：{result}',
      'schedule.disabled': '计划任务已关闭，任务不会触发。',
      'schedule.saved': '任务已保存',
      'settings.title': '设置',
      'settings.save': '保存设置',
      'settings.saved': '设置已保存',
      'settings.section.behavior': '行为',
      'settings.section.storage': '存储',
      'settings.section.observe': '观测',
      'settings.section.ui': '界面',
      'settings.section.rcon': 'RCON（外部进程）',
      'settings.section.agent': '智能体',
      'settings.optIn': '默认关闭',
      'settings.autoRestart': '崩溃后自动重启',
      'settings.autoRestartHint': '非正常退出时按退避重试，成功就绪后清零。',
      'settings.autoRestartMax': '最大重启次数',
      'settings.autostart': '激活时自动启动服务器',
      'settings.autostartHint': '插件加载后自动启动已绑定的服务器。',
      'settings.stopSequence': '优雅关闭编排',
      'settings.stopSequenceHint': '先 say 倒计时、save-all flush，再 stop。',
      'settings.stopWarnSeconds': '关闭倒计时（秒）',
      'settings.stopTimeoutMs': '优雅关闭超时（毫秒）',
      'settings.backupBeforeRestart': '重启前自动备份',
      'settings.backupBeforeRestartHint': 'tar 打包世界目录，失败则中止重启。',
      'settings.backupKeep': '保留备份份数',
      'settings.backupDir': '备份目录（留空自动选择）',
      'settings.persistLog': '控制台日志落盘',
      'settings.persistLogHint': '写入 $DSH_HOME，单文件轮转，会占用磁盘。',
      'settings.persistLogMaxBytes': '日志文件上限（字节）',
      'settings.metrics': '性能采样',
      'settings.metricsHint': '读取 /proc 计算 CPU 与 RSS，开销很小。',
      'settings.metricsIntervalMs': '采样间隔（毫秒）',
      'settings.playerPoll': '定时 list 统计人数',
      'settings.playerPollHint': '每段时间发送一次 list，用于状态栏人数。',
      'settings.playerPollMs': '人数刷新间隔（毫秒）',
      'settings.errorCollection': '报错收集',
      'settings.errorCollectionHint': '按插件与原因分组，仅保存在内存。',
      'settings.errorRetention': '最多保留分组',
      'settings.keepAnsi': '保留 ANSI 颜色',
      'settings.mergeRepeats': '合并重复行',
      'settings.mergeThreshold': '合并阈值（连续相同行数）',
      'settings.rconEnabled': '启用 RCON',
      'settings.rconHint': '管理在面板之外启动的服务器。',
      'settings.rconHost': '主机',
      'settings.rconPort': '端口',
      'settings.rconPassword': '密码',
      'settings.rconTest': '测试连接',
      'settings.rconOk': 'RCON 连接成功',
      'settings.agentPreset': '智能体会话预设（留空用默认）',
      'settings.agentCwd': '智能体工作目录（留空用服务器目录）',
      'error.not-bound': '尚未绑定服务器目录，请先绑定。',
      'error.invalid-dir': '目录不可用：{message}',
      'error.already-running': '服务器已在运行中；停止后才能更换目录或启动参数。',
      'error.not-running': '服务器未在运行。',
      'error.no-launcher': '未找到启动方式：{message}',
      'error.spawn-failed': '启动失败：{message}',
      'error.bad-request': '请求无效：{message}',
      'error.orphan-running': '还有上次遗留的服务器进程占着端口，请先在面板里结束它。',
      'error.eula-missing': 'EULA 未接受：{message}',
      'error.port-busy': '端口被占用：{message}',
      'error.backup-failed': '备份失败：{message}',
      'error.rcon-disabled': 'RCON 未启用。',
      'error.rcon-failed': 'RCON 失败：{message}',
      'error.no-agent': '无法新建对话：{message}',
      'line.state-save-failed': '（绑定状态保存失败：{message}）',
      'line.starting': '[mc-server-console] 启动中：{launch}（目录 {dir}）',
      'line.ready': '[mc-server-console] 服务器已就绪（{elapsed}，{source}）',
      'line.ready-timeout': '[mc-server-console] 就绪检测超时（{seconds}s），按已启动处理',
      'line.spawn-failed': '[mc-server-console] 启动失败：{message}',
      'line.process-error': '[mc-server-console] 进程错误：{message}',
      'line.exited': '[mc-server-console] 服务器已退出（代码 {code}，信号 {signal}）',
      'line.restart-failed': '[mc-server-console] 重启失败：{message}',
      'line.auto-restart': '[mc-server-console] 检测到崩溃，{seconds}s 后重启（第 {attempt}/{max} 次）',
      'line.stop-countdown': '[mc-server-console] 已通知玩家，{seconds}s 后关闭',
      'line.preflight-warning': '[mc-server-console] 提示：{message}',
      'line.backup-start': '[mc-server-console] 正在打包世界到 {target}（{reason}）',
      'line.backup-done': '[mc-server-console] 备份完成：{file}（{size}）',
      'line.backup-failed': '[mc-server-console] 备份失败：{message}',
      'line.drop-orphan': '[mc-server-console] 正在结束遗留进程（pid {pid}）',
      'line.rcon-reply': '[mc-server-console] rcon：{reply}',
      'line.rcon-failed': '[mc-server-console] rcon 失败：{message}',
      'line.agent-task': '[mc-server-console] 已新建对话任务：{title}（{sessionId}）',
      'line.job-run': '[mc-server-console] 执行任务：{title}',
      'line.job-failed': '[mc-server-console] 任务「{title}」失败：{message}',
      'picker.title': '选择服务器目录',
      'picker.cancel': '取消',
      'picker.bind': '绑定此目录',
      'picker.up': '上级',
      'picker.loading': '正在读取目录…',
      'picker.showHidden': '显示隐藏目录',
      'picker.hideHidden': '隐藏隐藏目录',
      'picker.truncated': '（子目录较多，仅显示部分）',
      'picker.empty': '（此目录没有子目录）',
      'picker.probe.pumpkin': '✓ 检测到 Pumpkin 可执行文件',
      'picker.probe.java': '✓ 检测到服务端 jar',
      'picker.probe.script': '✓ 检测到启动脚本',
      'picker.probe.custom': '✓ 将使用自定义启动命令',
      'picker.probe.none': '未检测到服务端（Pumpkin 可执行文件 / server.jar / start.sh）',
    }

    const en = {
      'tab.title': 'MC console',
      'tab.guideDescription': 'Bind a Minecraft server directory (Pumpkin binary / server.jar / start.sh) and manage the process, commands, performance, errors, and scheduled jobs.',
      'footer.tooltip': 'Open the MC server console',
      'panel.addServer': 'Add server',
      'panel.newServer': 'New server',
      'panel.serverName': 'Name (optional)',
      'panel.serverDir': 'Server directory (can bind later)',
      'panel.addServerOk': 'Server added',
      'panel.removeServer': 'Remove',
      'panel.removeServerConfirm': 'Remove this server entry? The process is not stopped; a running server cannot be removed.',
      'panel.renameServer': 'Rename',
      'panel.serverRunning': 'running',
      'panel.switchBar': 'Servers',
      'panel.switchEmpty': 'No server yet — add one first.',
      'panel.switchAdd': '+',
      'panel.serverPick': 'Select the server to manage',
      'panel.launchArgs': 'Launch arguments',
      'panel.launchPreview': 'Actual launch command',
      'panel.launchSave': 'Save launch arguments',
      'panel.launchSaved': 'Launch arguments saved',
      'panel.launchKind.script': 'Start script: arguments do not apply (the script decides)',
      'panel.launchKind.pumpkin': 'Pumpkin: arguments do not apply',
      'panel.launchKind.java': 'Java server: these arguments are spliced into the launch command',
      'panel.launchKind.custom': 'Custom launch command: set by plugin config',
      'panel.javaCommand': 'Java path (blank = default java)',
      'panel.beforeArgs': 'JVM args before -jar',
      'panel.javaArgs': 'Server args after -jar',
      'panel.afterArgs': 'JVM args after server args',
      'panel.memoryMb': 'Max memory (MB, 0 = no -Xmx)',
      'panel.authlib': 'authlib-injector authentication (third-party login)',
      'panel.authlibHint': 'Adds -javaagent:<jar>=<api root> to the JVM arguments for an offline/third-party Yggdrasil server.',
      'panel.authlibJar': 'authlib-injector.jar path',
      'panel.authlibApi': 'Authentication server (Yggdrasil API)',
      'panel.authlibApiPlaceholder': 'https://littleskin.cn/api/yggdrasil',
      'panel.authlibPresets': 'Common authentication servers',
      'panel.authlibOptions': 'Advanced (-Dauthlibinjector.*)',
      'panel.authlibNoLogFile': 'No authlib-injector.log file',
      'panel.authlibUsernameCheck': 'Check usernames (usernameCheck)',
      'panel.authlibMojangNamespace': 'Mojang namespace',
      'panel.authlibHttpdPort': 'Internal HTTP port (blank = default)',
      'panel.authlibEnabled': 'Enable authlib-injector',
      'panel.authlibBad': 'authlib-injector config incomplete: {message}',
      'panel.addServerBad': 'Add failed: {message}',
      'panel.removeServerBad': 'Remove failed: {message}',
      'panel.renameBad': 'Rename failed: {message}',
      'panel.badDir': 'Directory not usable: {message}',
      'panel.notBound': 'No server directory bound',
      'panel.notBoundHint': 'Pick a directory containing a Pumpkin binary, server.jar, or start.sh.',
      'panel.bind': 'Choose directory…',
      'panel.rebind': 'Change directory…',
      'panel.bindPrompt': 'Enter the absolute path of the server directory:',
      'panel.bindFailed': 'Binding failed: {message}',
      'panel.bindRunning': 'Binding failed: {message} A running entry cannot be rebound: stop it first, or add a new server with + and bind the directory there.',
      'panel.actionFailed': 'Action failed: {message}',
      'panel.start': 'Start',
      'panel.stop': 'Stop',
      'panel.restart': 'Restart',
      'panel.backup': 'Backup',
      'panel.backingUp': 'Backing up…',
      'panel.reset': 'Reset',
      'panel.send': 'Send',
      'panel.commandPlaceholder': 'Type a command, Enter to send (↑↓ history)',
      'panel.commandDisabled': 'Start the server to send commands',
      'panel.quickCommands': 'Quick commands (click to fill)',
      'panel.consoleEmpty': 'No console output yet',
      'panel.jumpLatest': 'Jump to latest',
      'panel.logDropped': '(some earlier console output was dropped)',
      'panel.launch': 'Launch',
      'panel.pid': 'PID',
      'panel.phase.stopped': 'Stopped',
      'panel.phase.starting': 'Starting',
      'panel.phase.running': 'Running',
      'panel.phase.stopping': 'Stopping',
      'panel.ready': 'ready',
      'panel.notReady': 'loading',
      'panel.systemUnavailable': 'Console service unavailable — check that the plugin is enabled.',
      'panel.orphan': 'A leftover server process (pid {pid}) is running outside the panel; the panel cannot manage it or start a new instance.',
      'panel.dropOrphan': 'End that process',
      'panel.agentUnavailable': 'This Host cannot create sessions, so new conversations are unavailable.',
      'panel.tab.console': 'Console',
      'panel.tab.perf': 'Performance',
      'panel.tab.errors': 'Errors',
      'panel.tab.schedule': 'Schedule',
      'panel.tab.settings': 'Settings',
      'status.players': '({online}/{max})',
      'status.playersUnknown': '(–/{max})',
      'status.playersNone': '(–/–)',
      'status.uptime': 'up {duration}',
      'status.cpu': 'CPU {cpu}',
      'status.mem': 'mem {rss}/{xmx}',
      'status.lines': '{count} lines',
      'console.filter.all': 'All',
      'console.filter.errors': 'Errors only',
      'console.searchPlaceholder': 'Search the log…',
      'console.regex': '.*',
      'console.regexTitle': 'Regular expression',
      'console.clear': 'Clear',
      'console.export': 'Export',
      'console.count': 'showing {shown} / {total}',
      'console.countTitle': 'Rows displayed / lines matched; a merged repeat run counts as one row',
      'console.merged': '×{count}',
      'console.mergedTitle': 'Repeated {count} times ({from} – {to}); click to expand',
      'console.mergedTitleOpen': 'Repeated {count} times ({from} – {to}); click to collapse',
      'console.noMatch': 'No matching line',
      'perf.title': 'Performance',
      'perf.cpu': 'CPU',
      'perf.memory': 'Memory',
      'perf.threads': 'Threads',
      'perf.uptime': 'Uptime',
      'perf.players': 'Players',
      'perf.disk': 'Disk free',
      'perf.samples': '{count} samples',
      'perf.metricsOff': 'Sampling is turned off in Settings.',
      'perf.enable': 'Turn sampling on',
      'perf.noProcess': 'No server process, so there is nothing to sample.',
      'perf.since': 'last {minutes} min',
      'perf.cpuSeries': 'CPU %',
      'perf.memSeries': 'Memory',
      'errors.title': 'Error inbox',
      'errors.empty': 'No failure collected yet.',
      'errors.total': '{groups} groups / {count} hits',
      'errors.clear': 'Clear',
      'errors.newTask': 'Open conversation',
      'errors.newTaskAll': 'Open one for all',
      'errors.taskTitle': 'MC error analysis',
      'errors.taskCreated': 'Conversation created: {title}',
      'errors.expand': 'Show log and stack',
      'errors.collapse': 'Collapse',
      'errors.count': '×{count}',
      'errors.lastSeen': 'last {time}',
      'errors.pluginUnknown': 'unknown plugin',
      'errors.cause.other': 'other',
      'errors.cause.null-pointer': 'null pointer',
      'errors.cause.class-cast': 'class cast',
      'errors.cause.concurrent-modification': 'concurrent modification',
      'errors.cause.out-of-memory': 'out of memory',
      'errors.cause.dependency-missing': 'missing dependency',
      'errors.cause.network': 'network',
      'errors.cause.database': 'database',
      'errors.cause.scheduler': 'scheduler',
      'errors.cause.configuration': 'configuration',
      'errors.cause.permission': 'permission',
      'errors.cause.world': 'world',
      'errors.cause.protocol': 'protocol',
      'errors.cause.startup': 'startup',
      'schedule.title': 'Scheduled jobs',
      'schedule.enabled': 'Scheduling enabled',
      'schedule.empty': 'No job yet.',
      'schedule.new': 'New job',
      'schedule.edit': 'Edit',
      'schedule.cancel': 'Cancel',
      'schedule.save': 'Save job',
      'schedule.run': 'Run now',
      'schedule.delete': 'Delete',
      'schedule.next': 'next {time}',
      'schedule.last': 'last {time}',
      'schedule.never': 'never',
      'schedule.titleField': 'Job title',
      'schedule.trigger': 'Trigger',
      'schedule.trigger.interval': 'Every N seconds',
      'schedule.trigger.cron': 'Cron expression',
      'schedule.trigger.at': 'One instant',
      'schedule.everySeconds': 'Interval (seconds)',
      'schedule.cronHint': 'minute hour day month weekday, e.g. */30 * * * *',
      'schedule.commands': 'Console commands (one per line)',
      'schedule.serverActions': 'Server actions',
      'schedule.action.start': 'Start',
      'schedule.action.stop': 'Stop',
      'schedule.action.restart': 'Restart',
      'schedule.action.backup': 'Back up worlds',
      'schedule.agent': 'Also prompt an agent',
      'schedule.agentPrompt': 'Prompt for the agent (may use {dir} {phase} {players} {maxPlayers} {errors} {time})',
      'schedule.result': 'Result: {result}',
      'schedule.disabled': 'Scheduling is off, so jobs never fire.',
      'schedule.saved': 'Job saved',
      'settings.title': 'Settings',
      'settings.save': 'Save settings',
      'settings.saved': 'Settings saved',
      'settings.section.behavior': 'Behavior',
      'settings.section.storage': 'Storage',
      'settings.section.observe': 'Observation',
      'settings.section.ui': 'Interface',
      'settings.section.rcon': 'RCON (external process)',
      'settings.section.agent': 'Agent',
      'settings.optIn': 'off by default',
      'settings.autoRestart': 'Restart after a crash',
      'settings.autoRestartHint': 'Retries with backoff; the counter resets once the server is ready.',
      'settings.autoRestartMax': 'Maximum restarts',
      'settings.autostart': 'Start the server when the plugin activates',
      'settings.autostartHint': 'Starts the bound server right after the plugin loads.',
      'settings.stopSequence': 'Staged shutdown',
      'settings.stopSequenceHint': 'Warn players with say, run save-all flush, then stop.',
      'settings.stopWarnSeconds': 'Countdown (seconds)',
      'settings.stopTimeoutMs': 'Graceful stop timeout (ms)',
      'settings.backupBeforeRestart': 'Back up before restart',
      'settings.backupBeforeRestartHint': 'Archives the world folders with tar; aborts the restart on failure.',
      'settings.backupKeep': 'Archives kept',
      'settings.backupDir': 'Backup directory (blank = automatic)',
      'settings.persistLog': 'Persist console log',
      'settings.persistLogHint': 'Writes under $DSH_HOME with one rotated generation; uses disk.',
      'settings.persistLogMaxBytes': 'Log file limit (bytes)',
      'settings.metrics': 'Performance sampling',
      'settings.metricsHint': 'Reads /proc for CPU and RSS; negligible cost.',
      'settings.metricsIntervalMs': 'Sample interval (ms)',
      'settings.playerPoll': 'Poll the player list',
      'settings.playerPollHint': 'Sends list periodically to keep the player counter fresh.',
      'settings.playerPollMs': 'Player refresh interval (ms)',
      'settings.errorCollection': 'Collect failures',
      'settings.errorCollectionHint': 'Groups them by plugin and cause; memory only.',
      'settings.errorRetention': 'Groups kept',
      'settings.keepAnsi': 'Keep ANSI colors',
      'settings.mergeRepeats': 'Merge repeated lines',
      'settings.mergeThreshold': 'Merge threshold (identical lines)',
      'settings.rconEnabled': 'Enable RCON',
      'settings.rconHint': 'Manage a server started outside the panel.',
      'settings.rconHost': 'Host',
      'settings.rconPort': 'Port',
      'settings.rconPassword': 'Password',
      'settings.rconTest': 'Test connection',
      'settings.rconOk': 'RCON connection works',
      'settings.agentPreset': 'Agent preset for new sessions (blank = default)',
      'settings.agentCwd': 'Agent working directory (blank = server directory)',
      'error.not-bound': 'No server directory is bound yet.',
      'error.invalid-dir': 'Directory not usable: {message}',
      'error.already-running': 'The server is running; stop it before changing its directory or launch arguments.',
      'error.not-running': 'The server is not running.',
      'error.no-launcher': 'No way to launch the server: {message}',
      'error.spawn-failed': 'Could not start the server: {message}',
      'error.bad-request': 'Invalid request: {message}',
      'error.orphan-running': 'A leftover server process still holds the ports; end it from the panel first.',
      'error.eula-missing': 'EULA not accepted: {message}',
      'error.port-busy': 'Port already in use: {message}',
      'error.backup-failed': 'Backup failed: {message}',
      'error.rcon-disabled': 'RCON is not enabled.',
      'error.rcon-failed': 'RCON failed: {message}',
      'error.no-agent': 'Could not open a conversation: {message}',
      'line.state-save-failed': '(could not save binding state: {message})',
      'line.starting': '[mc-server-console] starting: {launch} (dir {dir})',
      'line.ready': '[mc-server-console] server is ready ({elapsed}, via {source})',
      'line.ready-timeout': '[mc-server-console] readiness timed out ({seconds}s); treating the process as started',
      'line.spawn-failed': '[mc-server-console] spawn failed: {message}',
      'line.process-error': '[mc-server-console] process error: {message}',
      'line.exited': '[mc-server-console] server exited (code {code}, signal {signal})',
      'line.restart-failed': '[mc-server-console] restart failed: {message}',
      'line.auto-restart': '[mc-server-console] crash detected; restarting in {seconds}s (attempt {attempt}/{max})',
      'line.stop-countdown': '[mc-server-console] players warned; stopping in {seconds}s',
      'line.preflight-warning': '[mc-server-console] note: {message}',
      'line.backup-start': '[mc-server-console] archiving worlds to {target} ({reason})',
      'line.backup-done': '[mc-server-console] backup done: {file} ({size})',
      'line.backup-failed': '[mc-server-console] backup failed: {message}',
      'line.drop-orphan': '[mc-server-console] ending leftover process (pid {pid})',
      'line.rcon-reply': '[mc-server-console] rcon: {reply}',
      'line.rcon-failed': '[mc-server-console] rcon failed: {message}',
      'line.agent-task': '[mc-server-console] created agent task: {title} ({sessionId})',
      'line.job-run': '[mc-server-console] running job: {title}',
      'line.job-failed': '[mc-server-console] job "{title}" failed: {message}',
      'picker.title': 'Choose server directory',
      'picker.cancel': 'Cancel',
      'picker.bind': 'Bind this directory',
      'picker.up': 'Parent',
      'picker.loading': 'Reading directory…',
      'picker.showHidden': 'Show hidden directories',
      'picker.hideHidden': 'Hide hidden directories',
      'picker.truncated': '(too many entries; only part is shown)',
      'picker.empty': '(no subdirectories here)',
      'picker.probe.pumpkin': '✓ Pumpkin binary detected',
      'picker.probe.java': '✓ Server jar detected',
      'picker.probe.script': '✓ Start script detected',
      'picker.probe.custom': '✓ Custom launch command will be used',
      'picker.probe.none': 'No server found here (Pumpkin binary / server.jar / start.sh)',
    }

    /* ---------------- styles ---------------- */

    const CSS = `
.mcs-panel { display: flex; flex-direction: column; height: 100%; min-height: 0; gap: 8px; padding: 10px; box-sizing: border-box; color: var(--dsw-alias-label-primary); font-size: 13px; overflow: hidden; }
.mcs-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.mcs-badge { display: inline-flex; align-items: center; gap: 6px; padding: 2px 10px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); white-space: nowrap; }
.mcs-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--dsw-alias-state-idle-primary); }
.mcs-dot.mcs-run { background: var(--dsw-alias-state-success-primary); }
.mcs-dot.mcs-busy { background: var(--dsw-alias-state-warn-primary); }
.mcs-dir { flex: 1 1 120px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsw-alias-label-secondary); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; }
.mcs-actions { display: flex; gap: 6px; flex-wrap: wrap; }
.mcs-btn { padding: 4px 10px; border-radius: 6px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font-size: 12px; line-height: 1.5; cursor: pointer; flex-shrink: 0; }
.mcs-btn:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2); }
.mcs-btn:disabled { opacity: 0.45; cursor: default; }
.mcs-btn.mcs-primary { border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-brand-primary); }
.mcs-btn.mcs-danger { border-color: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); }
.mcs-statusbar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 4px 8px; border-radius: 6px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary); font-size: 12px; }
.mcs-statusbar .mcs-players { color: var(--dsw-alias-label-primary); font-weight: 600; }
.mcs-error { padding: 6px 10px; border-radius: 6px; border: 1px solid var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); }
.mcs-notice { padding: 6px 10px; border-radius: 6px; border: 1px solid var(--dsw-alias-brand-primary); color: var(--dsw-alias-brand-primary); }
.mcs-subnav { display: flex; gap: 4px; flex-wrap: wrap; border-bottom: 1px solid var(--dsw-alias-border-l1); padding-bottom: 4px; }
.mcs-navbtn { padding: 3px 10px; border-radius: 6px 6px 0 0; border: 1px solid transparent; background: transparent; color: var(--dsw-alias-label-secondary); font-size: 12px; cursor: pointer; }
.mcs-navbtn:hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-1); }
.mcs-navbtn.mcs-active { color: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-border-l1); border-bottom-color: transparent; background: var(--dsw-alias-bg-layer-1); }
.mcs-navbtn .mcs-pill { display: inline-block; min-width: 16px; margin-left: 4px; padding: 0 4px; border-radius: 999px; background: var(--dsw-alias-state-error-primary); color: #fff; font-size: 10px; line-height: 15px; }
.mcs-body { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; gap: 6px; overflow: hidden; }
.mcs-console-wrap { position: relative; flex: 1 1 auto; min-height: 80px; display: flex; }
.mcs-console { flex: 1; min-width: 0; overflow: auto; padding: 8px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-base); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; line-height: 1.55; }
.mcs-line { white-space: pre-wrap; word-break: break-word; }
.mcs-time { color: var(--dsw-alias-label-dimmed); margin-right: 6px; }
.mcs-out { color: var(--dsw-alias-label-primary); }
.mcs-err { color: var(--dsw-alias-state-error-primary); }
.mcs-warn { color: var(--dsw-alias-state-warn-primary); }
.mcs-sys { color: var(--dsw-alias-label-secondary); font-style: italic; }
.mcs-cmd { color: var(--dsw-alias-brand-primary); }
.mcs-count { margin-left: 6px; padding: 0 5px; border-radius: 999px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-size: 10px; }
.mcs-merge { cursor: pointer; }
.mcs-merged-group { display: flex; flex-direction: column; }
.mcs-merged-member { border-left: 2px solid var(--dsw-alias-border-l1); padding-left: 8px; margin-left: 2px; }
.mcs-count-btn { border: none; cursor: pointer; font: inherit; font-size: 10px; line-height: 15px; }
.mcs-count-btn:hover { color: var(--dsw-alias-label-primary); }
.mcs-jump { position: absolute; right: 16px; bottom: 16px; }
.mcs-toolbar { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
.mcs-filter { display: flex; gap: 4px; }
.mcs-search { flex: 1 1 120px; min-width: 90px; padding: 3px 8px; border-radius: 6px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font-size: 12px; }
.mcs-search:focus { outline: none; border-color: var(--dsw-alias-brand-primary); }
.mcs-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.mcs-chip { padding: 2px 9px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary); font-size: 11px; cursor: pointer; }
.mcs-chip:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.mcs-chip:disabled { opacity: 0.45; cursor: default; }
.mcs-inputrow { display: flex; gap: 6px; }
.mcs-input { flex: 1; min-width: 0; padding: 5px 9px; border-radius: 6px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; }
.mcs-input:focus { outline: none; border-color: var(--dsw-alias-brand-primary); }
.mcs-empty { color: var(--dsw-alias-label-secondary); }
.mcs-section { display: flex; flex-direction: column; gap: 6px; overflow: auto; padding-right: 2px; }
.mcs-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(96px, 1fr)); gap: 8px; }
.mcs-card { padding: 8px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); display: flex; flex-direction: column; gap: 2px; }
.mcs-card-label { color: var(--dsw-alias-label-secondary); font-size: 11px; }
.mcs-card-value { font-size: 15px; font-weight: 600; }
.mcs-bar { height: 6px; border-radius: 3px; background: var(--dsw-alias-bg-base); overflow: hidden; }
.mcs-bar > span { display: block; height: 100%; background: var(--dsw-alias-brand-primary); }
.mcs-spark { width: 100%; height: 40px; display: block; }
.mcs-rowlist { display: flex; flex-direction: column; gap: 6px; }
.mcs-row { border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; padding: 8px; background: var(--dsw-alias-bg-layer-1); display: flex; flex-direction: column; gap: 4px; }
.mcs-row-head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.mcs-tag { padding: 0 6px; border-radius: 4px; border: 1px solid var(--dsw-alias-border-l1); color: var(--dsw-alias-label-secondary); font-size: 11px; }
.mcs-tag.mcs-tag-err { border-color: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); }
.mcs-tag.mcs-tag-warn { border-color: var(--dsw-alias-state-warn-primary); color: var(--dsw-alias-state-warn-primary); }
.mcs-row-msg { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; word-break: break-word; }
.mcs-pre { margin: 0; padding: 6px; border-radius: 6px; background: var(--dsw-alias-bg-base); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; white-space: pre-wrap; word-break: break-word; max-height: 180px; overflow: auto; }
.mcs-form { display: flex; flex-direction: column; gap: 6px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; padding: 8px; background: var(--dsw-alias-bg-layer-1); }
.mcs-field { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12px; }
.mcs-field > label { flex: 0 0 auto; color: var(--dsw-alias-label-secondary); }
.mcs-field > input[type=text], .mcs-field > input[type=number], .mcs-field > input[type=datetime-local], .mcs-field > select { flex: 1 1 100px; min-width: 0; padding: 3px 8px; border-radius: 6px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font-size: 12px; }
.mcs-textarea { width: 100%; box-sizing: border-box; min-height: 54px; padding: 5px 8px; border-radius: 6px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; resize: vertical; }
.mcs-toggle { display: inline-flex; align-items: center; gap: 6px; cursor: pointer; font-size: 12px; }
.mcs-toggle input { accent-color: var(--dsw-alias-brand-primary); }
.mcs-hint { flex: 1 1 100%; color: var(--dsw-alias-label-secondary); font-size: 11px; }
.mcs-note { color: var(--dsw-alias-label-secondary); font-size: 11px; }
.mcs-footer-btn { display: flex; align-items: center; gap: 8px; width: 100%; padding: 6px 8px; border-radius: 6px; border: none; background: transparent; color: var(--dsw-alias-label-primary); font-size: 13px; cursor: pointer; flex-shrink: 0; }
.mcs-footer-btn:hover { background: var(--dsw-alias-bg-layer-2); }
.mcs-footer-btn.mcs-failed { color: var(--dsw-alias-state-error-primary); }
.mcs-glyph { width: 18px; height: 18px; flex-shrink: 0; }
.mcs-switchbar { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; padding: 4px 6px; border-radius: 8px; background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); }
.mcs-switch-label { color: var(--dsw-alias-label-secondary); font-size: 11px; white-space: nowrap; }
.mcs-switch-list { display: flex; gap: 4px; flex-wrap: wrap; flex: 1 1 auto; min-width: 0; }
.mcs-switch-btn { display: inline-flex; align-items: center; gap: 5px; padding: 2px 8px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font-size: 12px; cursor: pointer; max-width: 160px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mcs-switch-btn:hover { background: var(--dsw-alias-bg-layer-2); }
.mcs-switch-btn.mcs-active { border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-brand-primary); font-weight: 600; }
.mcs-switch-add { flex-shrink: 0; width: 22px; height: 22px; line-height: 18px; padding: 0; border-radius: 50%; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-secondary); font-size: 14px; cursor: pointer; }
.mcs-switch-add:hover { color: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); }
.mcs-addserver { border-color: var(--dsw-alias-brand-primary); }
.mcs-launch { display: flex; flex-direction: column; gap: 6px; }
.mcs-launch-display { display: block; padding: 5px 8px; border-radius: 6px; background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l1); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; word-break: break-all; white-space: pre-wrap; }
.mcs-authlib { display: flex; flex-direction: column; gap: 6px; padding: 8px; border-radius: 8px; border: 1px dashed var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); }
.mcs-picker { position: absolute; inset: 0; z-index: 5; display: flex; flex-direction: column; gap: 8px; padding: 10px; box-sizing: border-box; background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; }
.mcs-picker-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.mcs-picker-title { font-weight: 600; }
.mcs-picker-path { flex: 1 1 100%; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; color: var(--dsw-alias-label-secondary); word-break: break-all; }
.mcs-picker-list { flex: 1 1 auto; min-height: 80px; overflow: auto; border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px; background: var(--dsw-alias-bg-base); }
.mcs-picker-row { display: flex; align-items: center; gap: 8px; width: 100%; padding: 5px 10px; border: none; background: transparent; color: var(--dsw-alias-label-primary); font-size: 13px; text-align: left; cursor: pointer; }
.mcs-picker-row:hover { background: var(--dsw-alias-bg-layer-2); }
.mcs-picker-row.mcs-hidden { color: var(--dsw-alias-label-secondary); }
.mcs-picker-foot { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.mcs-picker-hint { flex: 1 1 100%; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.mcs-picker-hint.mcs-ok { color: var(--dsw-alias-state-success-primary); }
`

    /** Insert one stylesheet; the module system claims and cleans it with the run. */
    function insertStyle(css) {
      const tag = document.createElement('style')
      tag.textContent = css
      document.head.append(tag)
      return () => { tag.remove() }
    }

    /* ---------------- host API ---------------- */

    const carrier = typeof globalThis.__DSH_TRANSPORT__ === 'object' && globalThis.__DSH_TRANSPORT__ !== null
      ? globalThis.__DSH_TRANSPORT__.fetch
      : undefined

    /** Current server selection; set by Panel, read by the api helper. */
    let currentServer = null

    /** One request against a Host route, JSON in and out. */
    async function api(route, init) {
      const url = new URL(`${API}/${route}`, document.baseURI)
      const method = init?.method ?? 'GET'
      const options = { method, ...init }
      if (currentServer !== null && currentServer !== '') {
        if (method === 'GET') url.searchParams.set('server', currentServer)
        else if (options.body !== undefined) {
          try {
            const parsed = JSON.parse(options.body)
            if (parsed !== null && typeof parsed === 'object' && parsed.server === undefined) {
              options.body = JSON.stringify({ ...parsed, server: currentServer })
              options.headers = { 'content-type': 'application/json', ...(init?.headers ?? {}) }
            }
          } catch {
            // Not JSON: leave the body alone.
          }
        }
      }
      const response = carrier === undefined
        ? await fetch(url, options)
        : await carrier(url.href, options)
      if (response.status !== 200 && response.status !== 409 && response.status !== 400) {
        throw new Error(`HTTP ${response.status}`)
      }
      return await response.json()
    }

    /** One request with an explicit server target (used while switching). */
    async function apiFor(serverId, route, init) {
      const previous = currentServer
      currentServer = serverId
      try {
        return await api(route, init)
      } finally {
        currentServer = previous
      }
    }

    /** Raise a failed envelope as an Error carrying its message. */
    function unwrap(result) {
      if (result && result.ok === true) return result.value
      throw new Error(result && result.error ? result.error.message : 'unknown error')
    }

    /** Host error codes that carry localized copy. */
    const ERROR_CODES = new Set([
      'not-bound', 'invalid-dir', 'already-running', 'not-running', 'no-launcher', 'spawn-failed',
      'bad-request', 'orphan-running', 'eula-missing', 'port-busy', 'backup-failed',
      'rcon-disabled', 'rcon-failed', 'no-agent', 'invalid-launch',
    ])

    /** Localize a Host failure envelope; unknown codes fall back to the Host's own text. */
    function localizedError(error) {
      const code = error !== null && error !== undefined && typeof error.code === 'string' ? error.code : ''
      const message = error !== null && error !== undefined && error.message !== undefined ? String(error.message) : 'unknown error'
      return ERROR_CODES.has(code) ? t(`error.${code}`, { message }) : message
    }

    /* ---------------- formatting and log helpers ---------------- */

    /** ANSI SGR color table (standard + bright). */
    const ANSI_COLORS = {
      30: '#8b8f98', 31: '#e06c75', 32: '#98c379', 33: '#e5c07b',
      34: '#61afef', 35: '#c678dd', 36: '#56b6c2', 37: '#dcdfe4',
      90: '#7f848e', 91: '#ef7b83', 92: '#a9d67e', 93: '#f0cf86',
      94: '#74b9f7', 95: '#d38ce8', 96: '#6fd0da', 97: '#ffffff',
    }

    const SGR = /\x1b\[([0-9;]*)m/g
    const ANSI_ANY = /\x1b\[[0-9;?]*[ -/]*[@-~]/g

    /** Remove every escape sequence (used for search, merging and export). */
    function stripAnsi(text) {
      return String(text ?? '').replace(ANSI_ANY, '')
    }

    /**
     * Turn a raw line into `{ text, style }` segments.
     * Only SGR colors/weights are interpreted; other sequences are dropped.
     * @param {string} raw raw line.
     * @returns {Array<{ text: string, style: object }>} segments.
     */
    function ansiSegments(raw) {
      const input = String(raw ?? '')
      const segments = []
      let style = {}
      let last = 0
      SGR.lastIndex = 0
      let match
      const push = (text) => {
        if (text !== '') segments.push({ text, style: { ...style } })
      }
      while ((match = SGR.exec(input)) !== null) {
        push(input.slice(last, match.index))
        const codes = match[1] === '' ? [0] : match[1].split(';').filter((part) => part !== '').map(Number)
        for (const code of codes) {
          if (code === 0) style = {}
          else if (code === 1) style.bold = true
          else if (code === 2) style.dim = true
          else if (code === 4) style.underline = true
          else if (code === 22) { delete style.bold; delete style.dim }
          else if (code === 24) delete style.underline
          else if (ANSI_COLORS[code] !== undefined) style.color = ANSI_COLORS[code]
          else if (code === 39) delete style.color
        }
        last = SGR.lastIndex
      }
      push(input.slice(last))
      if (segments.length === 0) segments.push({ text: '', style: {} })
      return segments
    }

    const DATE_PREFIX = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?\s*/
    const TIME_PREFIX = /^\[\d{1,2}:\d{2}:\d{2}(?:[ .]\w+)?\]:?\s*/
    const THREAD_PREFIX = /^\[[^\[\]]{1,80}\/(?:INFO|WARN|ERROR|DEBUG|TRACE|FATAL|SEVERE)\]:\s*/i

    /**
     * Reduce a console line to the text that repeat detection compares.
     *
     * The server prefixes every line with its own clock (`[00:41:45 INFO]:`), so
     * two identical messages never share raw text. Those prefixes — plus an
     * optional thread tag and date — are removed; the rest is whitespace
     * collapsed. Plugin tags such as `[SX-Item]` are content and stay.
     * @param {string} raw line text.
     * @returns {string} comparison key text.
     */
    function normalizeForMerge(raw) {
      let text = stripAnsi(String(raw ?? '')).replace(DATE_PREFIX, '')
      for (let round = 0; round < 3; round++) {
        const before = text
        text = text.replace(TIME_PREFIX, '').replace(THREAD_PREFIX, '')
        if (text === before) break
      }
      return text.replace(/\s+/g, ' ').trim()
    }

    /** `12:25:34` from an epoch timestamp. */
    function formatClock(ms) {
      const date = new Date(ms)
      const pad = (value) => String(value).padStart(2, '0')
      return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
    }

    /** `1h 02m` / `12m 04s` / `8s`. */
    function formatDuration(ms) {
      if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return '—'
      const seconds = Math.floor(ms / 1000)
      if (seconds < 60) return `${seconds}s`
      const minutes = Math.floor(seconds / 60)
      if (minutes < 60) return `${minutes}m ${String(seconds % 60).padStart(2, '0')}s`
      return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`
    }

    /** `4.8 GB` / `512 MB` / `12 KB`. */
    function formatBytes(bytes) {
      if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return '—'
      const units = ['B', 'KB', 'MB', 'GB', 'TB']
      let value = bytes
      let index = 0
      while (value >= 1024 && index < units.length - 1) {
        value /= 1024
        index += 1
      }
      return `${value >= 100 ? value.toFixed(0) : value.toFixed(1)} ${units[index]}`
    }

    /** Localized `HH:MM:SS` of an epoch timestamp, or a dash. */
    function formatWhen(ms) {
      if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return '—'
      const date = new Date(ms)
      const pad = (value) => String(value).padStart(2, '0')
      return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
    }

    /** Effective level of one console entry. */
    function levelOf(line) {
      if (line.type === 'command') return 'CMD'
      if (typeof line.level === 'string' && line.level !== '') return line.level
      if (line.stream === 'system') return 'SYS'
      return 'INFO'
    }

    /** CSS class for one console entry. */
    function lineClass(line) {
      const level = levelOf(line)
      if (level === 'CMD') return 'mcs-cmd'
      if (level === 'SYS') return 'mcs-sys'
      if (level === 'ERROR' || level === 'SEVERE' || level === 'FATAL') return 'mcs-err'
      if (level === 'WARN') return 'mcs-warn'
      return 'mcs-out'
    }

    /**
     * Filter console entries by level and a literal/regex query.
     * @param {object[]} entries console entries.
     * @param {string} level `all`, `WARN`, `ERROR`…
     * @param {string} query search text.
     * @param {boolean} regex treat the query as a regular expression.
     * @returns {object[]} matching entries.
     */
    function filterEntries(entries, level, query, regex) {
      const text = query.trim()
      let pattern = null
      if (text !== '') {
        if (regex) {
          try {
            pattern = new RegExp(text, 'i')
          } catch {
            pattern = null
          }
        }
      }
      return entries.filter((entry) => {
        if (level !== 'all') {
          const entryLevel = levelOf(entry)
          if (level === 'ERROR') {
            if (!['ERROR', 'SEVERE', 'FATAL'].includes(entryLevel)) return false
          } else if (entryLevel !== level) {
            return false
          }
        }
        if (text === '') return true
        const plain = stripAnsi(entry.type === 'command' ? `> ${entry.text}` : entry.text)
        if (pattern !== null) return pattern.test(plain)
        return plain.toLowerCase().includes(text.toLowerCase())
      })
    }

    /**
     * Collapse runs of identical consecutive lines once they reach `threshold`.
     *
     * Runs shorter than the threshold stay verbatim; longer runs render once
     * with a count badge that expands on click.
     * @param {object[]} entries console entries.
     * @param {number} threshold minimum run length.
     * @returns {Array<{ key: string, entry: object, count: number, startSeq: number, members: object[] }>} display rows.
     */
    function mergeEntries(entries, threshold) {
      const rows = []
      let run = null
      for (const entry of entries) {
        const base = entry.type === 'command'
          ? `cmd:${normalizeForMerge(entry.text)}`
          : `${levelOf(entry)}|${normalizeForMerge(entry.text)}`
        if (run !== null && run.base === base) {
          run.count += 1
          run.members.push(entry)
          continue
        }
        run = { base, entry, count: 1, members: [entry], startSeq: entry.seq }
        rows.push(run)
      }
      const rowsOut = []
      for (const row of rows) {
        if (row.count >= threshold) {
          rowsOut.push({ merged: true, key: `m${row.startSeq}`, entry: row.members[row.members.length - 1], count: row.count, members: row.members })
        } else {
          for (const member of row.members) {
            rowsOut.push({ merged: false, key: `s${member.seq}`, entry: member, count: 1, members: [member] })
          }
        }
      }
      return rowsOut
    }

    /* ---------------- components ---------------- */

    /**
     * Build the console line element, honoring ANSI colors when enabled.
     * @param {object} props props.
     * @returns {object} element.
     */
    function ConsoleLine(props) {
      const { entry, keepAnsi } = props
      const prefix = entry.type === 'command' ? '> ' : ''
      const text = typeof entry.code === 'string' ? t(entry.code, entry.params) : String(entry.text ?? '')
      let body
      if (keepAnsi && entry.type !== 'command' && /\x1b\[/.test(text)) {
        body = ansiSegments(text).map((segment, index) => h('span', {
          key: index,
          style: {
            ...(segment.style.color === undefined ? {} : { color: segment.style.color }),
            ...(segment.style.bold === true ? { fontWeight: 600 } : {}),
            ...(segment.style.dim === true ? { opacity: 0.7 } : {}),
            ...(segment.style.underline === true ? { textDecoration: 'underline' } : {}),
          },
        }, segment.text))
      } else {
        body = stripAnsi(text)
      }
      return h('span', null, prefix, body)
    }

    /** Small toggle with a native checkbox. */
    function Toggle(props) {
      return h('label', { className: 'mcs-toggle' },
        h('input', { type: 'checkbox', checked: props.checked === true, onChange: (event) => props.onChange(event.target.checked) }),
        props.label,
      )
    }

    /** Sparkline of a numeric series. */
    function Sparkline(props) {
      const values = props.values.filter((value) => typeof value === 'number' && Number.isFinite(value))
      if (values.length < 2) return h('div', { className: 'mcs-note' }, '—')
      const width = 200
      const height = props.height ?? 40
      const max = Math.max(1, ...values)
      const step = width / (values.length - 1)
      const points = values.map((value, index) => `${(index * step).toFixed(1)},${(height - 2 - (Math.max(0, value) / max) * (height - 6)).toFixed(1)}`).join(' ')
      return h('svg', { className: 'mcs-spark', viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: 'none', 'aria-hidden': true },
        h('polyline', { points, fill: 'none', stroke: props.color, strokeWidth: 1.5, strokeLinejoin: 'round' }),
      )
    }

    /** A labelled value card, optionally with a bar. */
    function Card(props) {
      return h('div', { className: 'mcs-card' },
        h('span', { className: 'mcs-card-label' }, props.label),
        h('span', { className: 'mcs-card-value' }, props.value),
        props.ratio === undefined ? null : h('div', { className: 'mcs-bar' },
          h('span', { style: { width: `${Math.max(0, Math.min(100, props.ratio * 100)).toFixed(1)}%` } })),
        props.hint === undefined ? null : h('span', { className: 'mcs-note' }, props.hint),
      )
    }

    /** The console body registered as the tab's `sidebar.right.pane.tab` seat. */
    function Panel() {
      const [status, setStatus] = React.useState(null)
      const [lines, setLines] = React.useState([])
      const [error, setError] = React.useState(null)
      const [notice, setNotice] = React.useState(null)
      const [tab, setTab] = React.useState('console')
      const [input, setInput] = React.useState('')
      const [history, setHistory] = React.useState([])
      const [historyIndex, setHistoryIndex] = React.useState(-1)
      const [autoScroll, setAutoScroll] = React.useState(true)
      const [offline, setOffline] = React.useState(false)
      const [picker, setPicker] = React.useState(null)
      const [level, setLevel] = React.useState('all')
      const [query, setQuery] = React.useState('')
      const [useRegex, setUseRegex] = React.useState(false)
      const [perfSamples, setPerfSamples] = React.useState([])
      const [errors, setErrors] = React.useState({ groups: [], total: { groups: 0, total: 0 } })
      const [jobs, setJobs] = React.useState([])
      const [settingsDraft, setSettingsDraft] = React.useState(null)
      const [busy, setBusy] = React.useState('')
      const [expanded, setExpanded] = React.useState({})
      const [jobDraft, setJobDraft] = React.useState(null)
      const [servers, setServers] = React.useState([])
      const [serverId, setServerId] = React.useState(null)
      const [launchDraft, setLaunchDraft] = React.useState(null)
      const [addingServer, setAddingServer] = React.useState(false)
      const consoleRef = React.useRef(null)
      const inputRef = React.useRef(null)
      const stateRef = React.useRef({ cursor: 0 })
      const pickerRef = React.useRef(null)
      pickerRef.current = picker
      const pageRef = React.useRef(null)
      const serverIdRef = React.useRef(null)
      serverIdRef.current = serverId
      const serverAddRef = React.useRef({ name: '', dir: '' })
      const tabIdRef = React.useRef(null)
      if (tabIdRef.current === null) tabIdRef.current = `tab-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`
      const tabId = tabIdRef.current

      const loadServers = async () => {
        try {
          const result = unwrap(await api('servers'))
          setServers(result.servers)
          if (serverIdRef.current === null || !result.servers.some((entry) => entry.id === serverIdRef.current)) {
            setServerId(result.selected ?? result.servers[0]?.id ?? null)
          }
        } catch {
          // The switch bar is optional; the console keeps working.
        }
      }

      /** The server the side panes should read from: explicit id or the selection. */
      const scoped = (target) => target ?? serverIdRef.current

      const loadErrors = async (target) => {
        const id = scoped(target)
        if (id === null || id === undefined) return
        try {
          const result = unwrap(await apiFor(id, 'errors'))
          setErrors({ groups: result.groups, total: result.total })
        } catch {
          // The inbox is optional; the console keeps working.
        }
      }
      const loadJobs = async (target) => {
        const id = scoped(target)
        if (id === null || id === undefined) return
        try {
          const result = unwrap(await apiFor(id, 'jobs'))
          setJobs(result.jobs)
        } catch {
          // Same as above.
        }
      }
      const loadPerf = async (target) => {
        const id = scoped(target)
        if (id === null || id === undefined) return
        try {
          const result = unwrap(await apiFor(id, 'perf'))
          setPerfSamples(result.samples)
        } catch {
          // Same as above.
        }
      }

      // First paint loads the server list; then one long-poll loop at a time,
      // restarted whenever the selected server changes.
      React.useEffect(() => {
        const controller = new AbortController()
        let stopped = false
        const appendEvents = (events) => {
          const printable = events.filter((event) => event.type === 'line' || event.type === 'command')
          const perfRows = events.filter((event) => event.type === 'perf')
          if (printable.length > 0) {
            setLines((current) => {
              const next = current.concat(printable)
              return next.length > 4000 ? next.slice(next.length - 4000) : next
            })
          }
          if (perfRows.length > 0) {
            setPerfSamples((current) => {
              const next = current.concat(perfRows.map((row) => row.perf))
              return next.length > 240 ? next.slice(next.length - 240) : next
            })
          }
          for (const event of events) {
            if (event.type === 'state') setStatus(event.state)
          }
        }
        const loop = async (target) => {
          let failures = 0
          while (!stopped) {
            try {
              const result = unwrap(await apiFor(target, `events?since=${stateRef.current.cursor}&wait=20000`, { signal: controller.signal }))
              if (stopped) return
              if (result.overflow === true) {
                appendEvents([{ seq: `x${Date.now()}`, time: Date.now(), type: 'line', stream: 'system', text: t('panel.logDropped') }])
              }
              appendEvents(result.events)
              stateRef.current.cursor = result.cursor
              if (result.state) setStatus(result.state)
              failures = 0
              setOffline(false)
              setError(null)
            } catch (err) {
              if (stopped || (err && err.name === 'AbortError')) return
              failures += 1
              if (failures >= 3) setOffline(true)
              await new Promise((resolve) => setTimeout(resolve, 2000))
            }
          }
        }
        const bootstrap = async () => {
          try {
            const serverResult = await api('servers', { signal: controller.signal })
            if (stopped) return
            const serverValue = unwrap(serverResult)
            setServers(serverValue.servers)
            const initial = serverValue.selected !== null && serverValue.selected !== undefined
              ? serverValue.selected
              : (serverValue.servers[0]?.id ?? null)
            setServerId(initial)
            stateRef.current.server = initial
            if (initial === null) return
            void loadInitial(initial)
            void loop(initial)
          } catch (err) {
            if (!stopped && err && err.name !== 'AbortError') setError(String(err.message || err))
          }
        }
        // Prime one server: its snapshot, the recent buffer, and the side panes.
        const loadInitial = async (target) => {
          try {
            const previous = currentServer
            currentServer = target
            const [stateResult, logsResult] = await Promise.all([
              api('state', { signal: controller.signal }),
              api('logs?since=0&limit=500', { signal: controller.signal }),
            ])
            currentServer = previous
            if (stopped) return
            const stateValue = unwrap(stateResult)
            if (stateValue === null) return
            setStatus(stateValue)
            const logs = unwrap(logsResult)
            appendEvents(logs.lines)
            stateRef.current.cursor = logs.cursor
            void loadErrors(target)
            void loadJobs(target)
            void loadPerf(target)
          } catch (err) {
            if (!stopped && err && err.name !== 'AbortError') setError(String(err.message || err))
          }
        }
        void bootstrap()
        return () => {
          stopped = true
          controller.abort()
        }
      }, [])

      // Follow the tail while the user has not scrolled away.
      React.useEffect(() => {
        if (!autoScroll) return
        const el = consoleRef.current
        if (el !== null) el.scrollTop = el.scrollHeight
      }, [lines, autoScroll])

      // Refresh the error inbox when the Host's counter moves.
      const errorTotal = status === null ? 0 : (status.errors ? status.errors.total : 0)
      React.useEffect(() => {
        if (tab === 'errors') void loadErrors(serverIdRef.current)
      }, [tab, errorTotal])

      React.useEffect(() => {
        if (tab === 'schedule') void loadJobs(serverIdRef.current)
      }, [tab])

      React.useEffect(() => {
        if (tab === 'perf') void loadPerf(serverIdRef.current)
      }, [tab])

      React.useEffect(() => {
        if (status !== null && settingsDraft === null) setSettingsDraft(status.settings)
      }, [status, settingsDraft])

      // A selected entry's launch config becomes the editor draft when none exists.
      React.useEffect(() => {
        if (status !== null && launchDraft === null && status.launchConfig !== undefined) {
          // Keep the panel's editor in sync after a switch; edits set launchDraft.
        }
      }, [status])

      /** Switch the panel to another server entry: reset view state, reload. */
      const switchServer = async (id) => {
        if (id === null || id === undefined || id === serverIdRef.current) return
        setServerId(id)
        stateRef.current.server = id
        stateRef.current.cursor = 0
        serverIdRef.current = id
        setStatus(null)
        setLines([])
        setPerfSamples([])
        setErrors({ groups: [], total: { groups: 0, total: 0 } })
        setJobs([])
        setSettingsDraft(null)
        setLaunchDraft(null)
        setError(null)
        setNotice(null)
        try {
          await api('servers/select', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ tab: tabId, server: id }),
          })
        } catch {
          // Selection persistence is a nicety; the local state still switched.
        }
        // Prime the new server's snapshot, buffer and panes.
        try {
          const stateResult = await apiFor(id, 'state')
          setStatus(unwrap(stateResult))
          const logs = unwrap(await apiFor(id, 'logs?since=0&limit=500'))
          const printable = logs.lines.filter((event) => event.type === 'line' || event.type === 'command')
          setLines(printable.slice(-4000))
          stateRef.current.cursor = logs.cursor
          const errorsResult = unwrap(await apiFor(id, 'errors'))
          setErrors({ groups: errorsResult.groups, total: errorsResult.total })
          const jobsResult = unwrap(await apiFor(id, 'jobs'))
          setJobs(jobsResult.jobs)
          const perfResult = unwrap(await apiFor(id, 'perf'))
          setPerfSamples(perfResult.samples)
        } catch (err) {
          setError(String(err?.message || err))
        }
      }

      const onConsoleScroll = () => {
        const el = consoleRef.current
        if (el === null) return
        const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 24
        setAutoScroll(atBottom)
      }

      const refreshState = async () => {
        try {
          setStatus(unwrap(await api('state')))
        } catch (err) {
          setError(String(err.message || err))
        }
      }

      const act = async (route, body, label) => {
        setError(null)
        setNotice(null)
        if (typeof label === 'string') setBusy(label)
        try {
          const result = await api(route, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body ?? {}),
          })
          if (result.ok === true) {
            if (result.value && result.value.phase !== undefined) setStatus(result.value)
            return true
          }
          setError(t('panel.actionFailed', { message: localizedError(result.error) }))
          await refreshState()
          return false
        } catch (err) {
          setError(t('panel.actionFailed', { message: String(err.message || err) }))
          return false
        } finally {
          setBusy('')
        }
      }

      const bindPath = async (dir) => {
        try {
          const result = await api('bind', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ dir }),
          })
          if (result.ok === true) {
            setStatus(result.value)
            setPicker(null)
            return true
          }
          const localized = localizedError(result.error)
          const message = result.error && result.error.code === 'already-running'
            ? t('panel.bindRunning', { message: localized })
            : t('panel.bindFailed', { message: localized })
          if (pickerRef.current !== null) setPicker((current) => (current === null ? null : { ...current, error: message }))
          else setError(message)
          return false
        } catch (err) {
          const message = t('panel.bindFailed', { message: String(err.message || err) })
          if (pickerRef.current !== null) setPicker((current) => (current === null ? null : { ...current, error: message }))
          else setError(message)
          return false
        }
      }

      // Browse one directory level for the in-panel picker, then probe it.
      const loadPicker = async (path) => {
        const workspace = ctx.get('uiWorkspace')
        if (workspace === undefined || typeof workspace.listDirectory !== 'function') {
          const dir = typeof window !== 'undefined' && typeof window.prompt === 'function' ? window.prompt(t('panel.bindPrompt')) : null
          if (dir !== null && dir !== undefined && dir !== '') await bindPath(dir)
          return
        }
        setPicker((current) => ({ ...(current ?? {}), loading: true, error: null }))
        try {
          const listing = await workspace.listDirectory(path)
          setPicker({
            loading: false,
            error: null,
            path: listing.path,
            home: listing.home,
            crumbs: Array.isArray(listing.crumbs) ? listing.crumbs : [],
            entries: Array.isArray(listing.entries) ? listing.entries : [],
            truncated: listing.truncated === true,
            showHidden: pickerRef.current !== null && pickerRef.current !== undefined ? pickerRef.current.showHidden === true : false,
            probe: null,
          })
          void probePicker(listing.path)
        } catch (err) {
          setPicker((current) => ({ ...(current ?? {}), loading: false, error: String(err.message || err) }))
        }
      }

      // Ask the Host what kind of server lives in this directory (read-only).
      const probePicker = async (dir) => {
        try {
          const result = await api(`probe?dir=${encodeURIComponent(dir)}`)
          const value = result.ok === true ? result.value : { kind: 'none' }
          setPicker((current) => (current === null || current.path !== dir ? current : { ...current, probe: value.kind ?? 'none' }))
        } catch {
          // The hint is optional; the bind call re-validates anyway.
        }
      }

      const openPicker = async () => {
        setError(null)
        setPicker({ loading: true, error: null, path: null, home: null, crumbs: [], entries: [], truncated: false, showHidden: false, probe: null })
        const startPath = status !== null && status.bound && typeof status.dir === 'string' ? status.dir : undefined
        await loadPicker(startPath)
      }

      const bindDirectory = async () => {
        setError(null)
        // A running server owns its directory: rebinding would change what the
        // panel is managing mid-flight. Say so before opening the picker.
        if (status !== null && (status.phase === 'running' || status.phase === 'starting' || status.phase === 'stopping')) {
          setError(t('panel.bindRunning', { message: t('error.already-running') }))
          return
        }
        const workspace = ctx.get('uiWorkspace')
        if (workspace !== undefined && typeof workspace.pickDirectory === 'function') {
          try {
            const dir = await workspace.pickDirectory()
            if (dir === null || dir === undefined || dir === '') return
            await bindPath(dir)
            return
          } catch {
            // This deployment serves only the browse capability: fall through.
          }
        }
        await openPicker()
      }

      const addServer = async (name, dir) => {
        setError(null)
        const body = {}
        if (typeof name === 'string' && name.trim() !== '') body.name = name.trim()
        if (typeof dir === 'string' && dir.trim() !== '') body.dir = dir.trim()
        try {
          const result = await api('servers/add', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
          if (result.ok === true) {
            setAddingServer(false)
            setNotice(t('panel.addServerOk'))
            setServers(result.value.servers)
            await switchServer(result.value.id)
            return true
          }
          setError(t('panel.addServerBad', { message: localizedError(result.error) }))
          return false
        } catch (err) {
          setError(t('panel.addServerBad', { message: String(err.message || err) }))
          return false
        }
      }

      const removeServer = async (id) => {
        if (typeof window !== 'undefined' && typeof window.confirm === 'function' && !window.confirm(t('panel.removeServerConfirm'))) return
        try {
          const result = await apiFor(id, 'servers/remove', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ server: id }) })
          if (result.ok === true) {
            setServers(result.value.servers)
            if (id === serverIdRef.current) {
              const next = result.value.servers[0]?.id ?? null
              if (next !== null) await switchServer(next)
              else {
                setServerId(null)
                stateRef.current.server = null
                setStatus(null)
              }
            }
            return
          }
          setError(t('panel.removeServerBad', { message: localizedError(result.error) }))
        } catch (err) {
          setError(t('panel.removeServerBad', { message: String(err.message || err) }))
        }
      }

      const renameServer = async (id, name) => {
        try {
          const result = await apiFor(id, 'servers/rename', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ server: id, name }) })
          if (result.ok === true) {
            setServers((current) => current.map((entry) => (entry.id === id ? { ...entry, name: result.value.server.name } : entry)))
            if (id === serverIdRef.current) setStatus(result.value.server)
            return
          }
          setError(t('panel.renameBad', { message: localizedError(result.error) }))
        } catch (err) {
          setError(t('panel.renameBad', { message: String(err.message || err) }))
        }
      }

      const sendCommand = async () => {
        const command = input.trim()
        if (command === '') return
        setInput('')
        setHistory((current) => current.filter((entry) => entry !== command).concat(command).slice(-100))
        setHistoryIndex(-1)
        const sent = await act('command', { command })
        if (!sent) setInput(command)
      }

      const onInputKeyDown = (event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          void sendCommand()
        } else if (event.key === 'ArrowUp') {
          event.preventDefault()
          const nextIndex = historyIndex < 0 ? history.length - 1 : Math.max(0, historyIndex - 1)
          if (nextIndex >= 0 && nextIndex < history.length) {
            setHistoryIndex(nextIndex)
            setInput(history[nextIndex])
          }
        } else if (event.key === 'ArrowDown') {
          event.preventDefault()
          if (historyIndex >= 0 && historyIndex < history.length - 1) {
            setHistoryIndex(historyIndex + 1)
            setInput(history[historyIndex + 1])
          } else {
            setHistoryIndex(-1)
            setInput('')
          }
        }
      }

      const toggleExpanded = (key) => {
        setExpanded((current) => ({ ...current, [key]: current[key] !== true }))
      }

      const exportLog = () => {
        const rows = filterEntries(lines, level, query, useRegex)
          .map((entry) => `${formatClock(entry.time)} ${entry.type === 'command' ? '> ' : ''}${stripAnsi(entry.text)}`)
        const blob = new Blob([`${rows.join('\n')}\n`], { type: 'text/plain;charset=utf-8' })
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = `mc-console-${new Date().toISOString().replace(/[:.]/g, '-')}.log`
        document.body.append(link)
        link.click()
        link.remove()
        URL.revokeObjectURL(url)
      }

      const saveLaunch = async () => {
        if (launchDraft === null) return
        setError(null)
        try {
          const result = await api('launch', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ launch: launchDraft }) })
          if (result.ok === true) {
            setStatus(result.value)
            setLaunchDraft(null)
            setNotice(t('panel.launchSaved'))
            return true
          }
          setError(t('panel.actionFailed', { message: localizedError(result.error) }))
          return false
        } catch (err) {
          setError(t('panel.actionFailed', { message: String(err.message || err) }))
          return false
        }
      }

      const saveSettings = async () => {
        if (settingsDraft === null) return
        const okDone = await act('settings/save', { settings: settingsDraft }, 'settings')
        if (okDone) {
          setNotice(t('settings.saved'))
          await refreshState()
        }
      }

      const openAgentTask = async (keys, title) => {
        setError(null)
        setNotice(null)
        const result = await api('errors/agent-task', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(keys === null ? {} : { keys, title }),
        })
        if (result.ok === true) setNotice(t('errors.taskCreated', { title: result.value.title }))
        else setError(t('errors.taskTitle') + ': ' + localizedError(result.error))
      }

      const saveJob = async (job) => {
        const result = await api('jobs/save', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ job }),
        })
        if (result.ok === true) {
          setJobDraft(null)
          setNotice(t('schedule.saved'))
          setJobs(result.value.jobs)
        } else {
          setError(t('panel.actionFailed', { message: localizedError(result.error) }))
        }
      }

      const deleteJob = async (id) => {
        const result = await api('jobs/delete', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id }) })
        if (result.ok === true) setJobs(result.value.jobs)
        else setError(t('panel.actionFailed', { message: localizedError(result.error) }))
      }

      const toggleJob = async (id, enabled) => {
        const result = await api('jobs/toggle', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, enabled }) })
        if (result.ok === true) setJobs(result.value.jobs)
        else setError(t('panel.actionFailed', { message: localizedError(result.error) }))
      }

      const runJob = async (id) => {
        setBusy(`job:${id}`)
        try {
          const result = await api('jobs/run', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id }) })
          if (result.ok === true) setJobs(result.value.jobs)
          else setError(t('panel.actionFailed', { message: localizedError(result.error) }))
        } finally {
          setBusy('')
        }
      }

      const phase = status === null ? 'stopped' : status.phase
      const running = phase === 'running' || phase === 'starting'
      const stopped = phase === 'stopped'
      const ready = status !== null && status.ready === true
      const quickCommands = (status && Array.isArray(status.quickCommands)) ? status.quickCommands : []
      const settings = status === null ? null : status.settings
      const keepAnsi = settings === null || settings.keepAnsi !== false
      const mergeThreshold = settings === null ? 3 : (settings.mergeThreshold ?? 3)
      const canBackup = status !== null && status.bound && !busy.startsWith('backup')

      /* ---------------- server switch bar ---------------- */

      const currentEntry = servers.find((entry) => entry.id === serverId) ?? null
      const switchBar = h('div', { className: 'mcs-switchbar' },
        h('span', { className: 'mcs-switch-label' }, t('panel.switchBar')),
        servers.length === 0
          ? h('span', { className: 'mcs-note' }, t('panel.switchEmpty'))
          : h('div', { className: 'mcs-switch-list' }, servers.map((entry) => h('button', {
            key: entry.id,
            className: `mcs-switch-btn${entry.id === serverId ? ' mcs-active' : ''}`,
            title: entry.dir ?? t('panel.notBoundHint'),
            onClick: () => void switchServer(entry.id),
          },
          h('span', { className: `mcs-dot ${entry.phase === 'running' && entry.ready ? 'mcs-run' : entry.phase === 'starting' || entry.phase === 'stopping' ? 'mcs-busy' : ''}` }),
          entry.name,
          entry.phase === 'running' || entry.phase === 'starting' ? h('span', { className: 'mcs-note' }, t('panel.serverRunning')) : null,
          ))),
        h('button', {
          className: 'mcs-switch-add',
          title: t('panel.addServer'),
          onClick: () => setAddingServer((value) => !value),
        }, t('panel.switchAdd')),
      )

      const addServerForm = !addingServer ? null : h('div', { className: 'mcs-form mcs-addserver' },
        h('div', { className: 'mcs-field' },
          h('label', null, t('panel.serverName')),
          h('input', {
            type: 'text',
            id: 'mcs-add-name',
            placeholder: t('panel.newServer'),
            title: t('panel.newServer'),
            onChange: (event) => { serverAddRef.current.name = event.target.value },
            onKeyDown: (event) => { if (event.key === 'Enter') void addServer(serverAddRef.current.name, serverAddRef.current.dir) },
          }),
        ),
        h('div', { className: 'mcs-field' },
          h('label', null, t('panel.serverDir')),
          h('input', {
            type: 'text',
            id: 'mcs-add-dir',
            placeholder: '/path/to/server',
            title: '/path/to/server',
            onChange: (event) => { serverAddRef.current.dir = event.target.value },
          }),
        ),
        h('div', { className: 'mcs-row-head' },
          h('button', {
            className: 'mcs-btn mcs-primary',
            onClick: () => {
              const nameEl = typeof document !== 'undefined' ? document.getElementById('mcs-add-name') : null
              const dirEl = typeof document !== 'undefined' ? document.getElementById('mcs-add-dir') : null
              void addServer(nameEl?.value ?? '', dirEl?.value ?? '')
            },
          }, t('panel.addServer')),
          h('button', {
            className: 'mcs-btn',
            onClick: () => {
              if (ctx.get('uiWorkspace')?.pickDirectory !== undefined) {
                void (async () => {
                  try {
                    const dir = await ctx.get('uiWorkspace').pickDirectory()
                    if (dir !== null && dir !== undefined && dir !== '') {
                      const nameEl = typeof document !== 'undefined' ? document.getElementById('mcs-add-name') : null
                      if (nameEl !== null && nameEl !== undefined) nameEl.value = dir.split(/[\\/]/).filter(Boolean).pop() ?? ''
                      const dirInput = document.getElementById('mcs-add-dir')
                      if (dirInput !== null && dirInput !== undefined) dirInput.value = dir
                    }
                  } catch {
                    // Fall back to typing the path.
                  }
                })()
              }
            },
          }, t('panel.bind')),
          h('button', { className: 'mcs-btn', onClick: () => setAddingServer(false) }, t('panel.reset')),
        ),
      )

      /* ---------------- header and status bar ---------------- */

      const header = h('div', { className: 'mcs-head' },
        h('span', { className: 'mcs-badge' },
          h('span', { className: `mcs-dot ${running && !offline ? 'mcs-run' : phase === 'stopping' ? 'mcs-busy' : ''}` }),
          t(`panel.phase.${phase}`),
        ),
        status !== null && status.bound
          ? h('span', { className: 'mcs-dir', title: status.dir }, status.dir)
          : h('span', { className: 'mcs-dir' }, t('panel.notBound')),
        currentEntry !== null && currentEntry.fixed !== true
          ? h('button', {
            className: 'mcs-chip',
            title: t('panel.removeServer'),
            disabled: phase !== 'stopped',
            onClick: () => void removeServer(currentEntry.id),
          }, t('panel.removeServer'))
          : null,
        h('div', { className: 'mcs-actions' },
          h('button', {
            className: 'mcs-btn',
            disabled: !stopped,
            onClick: () => void bindDirectory(),
          }, status !== null && status.bound ? t('panel.rebind') : t('panel.bind')),
          h('button', { className: 'mcs-btn mcs-primary', disabled: !stopped || (status !== null && !status.bound), onClick: () => void act('start', {}, 'start') }, t('panel.start')),
          h('button', { className: 'mcs-btn', disabled: stopped || phase === 'stopping', onClick: () => void act('stop', {}, 'stop') }, t('panel.stop')),
          h('button', { className: 'mcs-btn', disabled: !running || busy !== '', onClick: () => void act('restart', {}, 'restart') }, t('panel.restart')),
          h('button', { className: 'mcs-btn', disabled: !canBackup, onClick: () => void act('backup', {}, 'backup') }, busy === 'backup' ? t('panel.backingUp') : t('panel.backup')),
        ),
      )

      const players = status === null ? null : status.players
      const playerText = players === null || players.online === null
        ? (players !== null && players.max !== null && players.max !== undefined
          ? t('status.playersUnknown', { max: String(players.max) })
          : t('status.playersNone'))
        : t('status.players', { online: String(players.online), max: String(players.max ?? '?') })
      const perf = status === null ? null : status.perf
      const statusParts = []
      if (status !== null && status.bound) {
        statusParts.push(h('span', { key: 'players', className: 'mcs-players' }, playerText))
        if (status.phase !== 'stopped' && status.uptime !== null) {
          statusParts.push(h('span', { key: 'uptime' }, t('status.uptime', { duration: status.uptime })))
        }
        if (status.ready && status.phase === 'running') statusParts.push(h('span', { key: 'ready' }, t('panel.ready')))
        else if (status.phase === 'starting') statusParts.push(h('span', { key: 'loading' }, t('panel.notReady')))
        if (perf !== null && perf !== undefined && typeof perf.cpu === 'number') {
          statusParts.push(h('span', { key: 'cpu' }, t('status.cpu', { cpu: `${perf.cpu.toFixed(0)}%` })))
        }
        if (perf !== null && perf !== undefined && typeof perf.rss === 'number') {
          statusParts.push(h('span', { key: 'mem' }, t('status.mem', {
            rss: formatBytes(perf.rss),
            xmx: perf.xmx === null || perf.xmx === undefined ? '—' : formatBytes(perf.xmx),
          })))
        }
        statusParts.push(h('span', { key: 'lines' }, t('status.lines', { count: String(status.logLines) })))
      }
      const statusBar = h('div', { className: 'mcs-statusbar' }, ...statusParts)

      /* ---------------- sub navigation ---------------- */

      const tabDefs = [
        ['console', t('panel.tab.console'), 0],
        ['perf', t('panel.tab.perf'), 0],
        ['errors', t('panel.tab.errors'), status === null ? 0 : status.errors.groups],
        ['schedule', t('panel.tab.schedule'), 0],
        ['settings', t('panel.tab.settings'), 0],
      ]
      const subnav = h('div', { className: 'mcs-subnav' }, tabDefs.map(([key, label, count]) => h('button', {
        key,
        className: `mcs-navbtn${tab === key ? ' mcs-active' : ''}`,
        onClick: () => setTab(key),
      }, label, count > 0 ? h('span', { className: 'mcs-pill' }, String(count)) : null)))

      /* ---------------- console tab ---------------- */

      const filtered = filterEntries(lines, level, query, useRegex)
      // A huge threshold disables collapsing while keeping the same code path.
      const mergeLimit = (settings === null || settings.mergeRepeats !== false) ? Math.max(2, mergeThreshold) : 1e9
      const rows = mergeEntries(filtered, mergeLimit)
      // Rows actually painted: a collapsed run occupies one slot, an expanded one
      // occupies as many as it holds.
      const shownRows = rows.reduce((sum, row) => sum + (row.merged && expanded[row.key] === true ? row.count : 1), 0)
      const levelChips = [
        ['all', t('console.filter.all')],
        ['INFO', 'INFO'],
        ['WARN', 'WARN'],
        ['ERROR', t('console.filter.errors')],
      ]
      const consoleTab = h('div', { className: 'mcs-body' },
        h('div', { className: 'mcs-toolbar' },
          h('div', { className: 'mcs-filter' }, levelChips.map(([value, label]) => h('button', {
            key: value,
            className: `mcs-chip${level === value ? ' mcs-active' : ''}`,
            style: level === value ? { borderColor: 'var(--dsw-alias-brand-primary)', color: 'var(--dsw-alias-brand-primary)' } : undefined,
            onClick: () => setLevel(value),
          }, label))),
          h('input', {
            className: 'mcs-search',
            value: query,
            placeholder: t('console.searchPlaceholder'),
            onChange: (event) => setQuery(event.target.value),
          }),
          h('button', {
            className: 'mcs-chip',
            title: t('console.regexTitle'),
            style: useRegex ? { borderColor: 'var(--dsw-alias-brand-primary)', color: 'var(--dsw-alias-brand-primary)' } : undefined,
            onClick: () => setUseRegex((value) => !value),
          }, t('console.regex')),
          h('button', { className: 'mcs-chip', onClick: () => { setLines([]); setQuery(''); setLevel('all') } }, t('console.clear')),
          h('button', { className: 'mcs-chip', onClick: exportLog }, t('console.export')),
          h('span', { className: 'mcs-note', title: t('console.countTitle') }, t('console.count', { shown: String(shownRows), total: String(filtered.length) })),
        ),
        h('div', { className: 'mcs-console-wrap' },
          h('div', { className: 'mcs-console', ref: consoleRef, onScroll: onConsoleScroll, role: 'log', 'aria-live': 'off' },
            status !== null && !status.bound
              ? h('div', { className: 'mcs-empty' }, t('panel.notBoundHint'))
              : (rows.length === 0
                ? h('div', { className: 'mcs-empty' }, lines.length === 0 ? t('panel.consoleEmpty') : t('console.noMatch'))
                : rows.flatMap((row) => {
                  const first = row.members[0]
                  const last = row.members[row.members.length - 1]
                  const from = formatClock(first.time)
                  const to = formatClock(last.time)
                  // An expanded run shows every occurrence with its own clock.
                  if (row.merged && expanded[row.key] === true) {
                    return [h('div', { key: row.key, className: 'mcs-merged-group' },
                      row.members.map((member, index) => h('div', {
                        key: `m-${member.seq}`,
                        className: `mcs-line mcs-merged-member ${lineClass(member)}`,
                      },
                      h('span', { className: 'mcs-time' }, formatClock(member.time)),
                      h(ConsoleLine, { entry: member, keepAnsi }),
                      index === 0
                        ? h('button', {
                          className: 'mcs-count mcs-count-btn',
                          title: t('console.mergedTitleOpen', { count: String(row.count), from, to }),
                          onClick: () => toggleExpanded(row.key),
                        }, '−')
                        : null,
                      )),
                    )]
                  }
                  return [h('div', {
                    key: row.key,
                    className: `mcs-line ${lineClass(last)}${row.merged ? ' mcs-merge' : ''}`,
                    onClick: row.merged ? () => toggleExpanded(row.key) : undefined,
                    title: row.merged ? t('console.mergedTitle', { count: String(row.count), from, to }) : undefined,
                  },
                  h('span', { className: 'mcs-time' }, formatClock(row.merged ? first.time : last.time)),
                  h(ConsoleLine, { entry: last, keepAnsi }),
                  row.merged ? h('span', { className: 'mcs-count' }, t('console.merged', { count: String(row.count) })) : null,
                  )]
                })),
          ),
          !autoScroll && rows.length > 0
            ? h('button', {
              className: 'mcs-btn mcs-jump',
              onClick: () => {
                setAutoScroll(true)
                const el = consoleRef.current
                if (el !== null) el.scrollTop = el.scrollHeight
              },
            }, t('panel.jumpLatest'))
            : null,
        ),
        quickCommands.length > 0
          ? h('div', null,
            h('div', { className: 'mcs-quick-label mcs-note' }, t('panel.quickCommands')),
            h('div', { className: 'mcs-chips' },
              quickCommands.map((entry) => h('button', {
                key: entry.label,
                className: 'mcs-chip',
                title: entry.command,
                disabled: !running,
                onClick: () => {
                  setHistory((current) => (input.trim() !== '' && input !== entry.command ? current.concat(input).slice(-100) : current))
                  setInput(entry.command)
                  if (inputRef.current !== null) {
                    inputRef.current.focus()
                    inputRef.current.setSelectionRange(entry.command.length, entry.command.length)
                  }
                },
              }, entry.label)),
            ),
          )
          : null,
        h('div', { className: 'mcs-inputrow' },
          h('input', {
            className: 'mcs-input',
            ref: inputRef,
            value: input,
            disabled: !running,
            placeholder: running ? t('panel.commandPlaceholder') : t('panel.commandDisabled'),
            onChange: (event) => setInput(event.target.value),
            onKeyDown: onInputKeyDown,
          }),
          h('button', { className: 'mcs-btn mcs-primary', disabled: !running || input.trim() === '', onClick: () => void sendCommand() }, t('panel.send')),
        ),
      )

      /* ---------------- performance tab ---------------- */

      const perfSamplesSafe = perfSamples.filter((sample) => sample !== null && sample !== undefined)
      const cpuValues = perfSamplesSafe.map((sample) => sample.cpu)
      const rssValues = perfSamplesSafe.map((sample) => sample.rss)
      const latest = perfSamplesSafe.length > 0 ? perfSamplesSafe[perfSamplesSafe.length - 1] : perf
      const perfTab = h('div', { className: 'mcs-body' },
        h('div', { className: 'mcs-section' },
          h('div', { className: 'mcs-note' }, perfSamplesSafe.length > 0
            ? t('perf.samples', { count: String(perfSamplesSafe.length) })
            : (settings !== null && settings.metrics === false ? t('perf.metricsOff') : t('perf.noProcess'))),
          h('div', { className: 'mcs-cards' },
            h(Card, { label: t('perf.cpu'), value: latest !== null && typeof latest?.cpu === 'number' ? `${latest.cpu.toFixed(0)}%` : '—' }),
            h(Card, {
              label: t('perf.memory'),
              value: latest !== null && typeof latest?.rss === 'number' ? formatBytes(latest.rss) : '—',
              ratio: latest !== null && latest?.xmx ? latest.rss / latest.xmx : undefined,
              hint: latest !== null && latest?.xmx ? `/ ${formatBytes(latest.xmx)}` : undefined,
            }),
            h(Card, { label: t('perf.threads'), value: latest !== null && typeof latest?.threads === 'number' ? String(latest.threads) : '—' }),
            h(Card, {
              label: t('perf.players'),
              value: (() => {
                const online = latest !== null && latest?.players !== null && latest?.players !== undefined ? latest.players : (players === null ? null : players.online)
                const max = latest !== null && latest?.maxPlayers ? latest.maxPlayers : (players === null ? null : players.max)
                return `${online === null ? '–' : online}/${max === null || max === undefined ? '–' : max}`
              })(),
            }),
            h(Card, { label: t('perf.uptime'), value: status === null || status.uptime === null ? '—' : status.uptime }),
            h(Card, { label: t('perf.disk'), value: latest !== null && typeof latest?.diskFree === 'number' ? formatBytes(latest.diskFree) : '—' }),
          ),
          cpuValues.filter((value) => typeof value === 'number').length > 1
            ? h('div', null,
              h('div', { className: 'mcs-note' }, t('perf.cpuSeries')),
              h(Sparkline, { values: cpuValues, color: 'var(--dsw-alias-brand-primary)' }))
            : null,
          rssValues.filter((value) => typeof value === 'number').length > 1
            ? h('div', null,
              h('div', { className: 'mcs-note' }, t('perf.memSeries')),
              h(Sparkline, { values: rssValues, color: 'var(--dsw-alias-state-success-primary)' }))
            : null,
          settings !== null && settings.metrics === false
            ? h('div', null, h('button', {
              className: 'mcs-btn mcs-primary',
              onClick: () => void act('settings/save', { settings: { metrics: true } }, 'settings'),
            }, t('perf.enable')))
            : null,
        ),
      )

      /* ---------------- errors tab ---------------- */

      const errorGroups = errors.groups
      const errorsTab = h('div', { className: 'mcs-body' },
        h('div', { className: 'mcs-toolbar' },
          h('span', { className: 'mcs-note' }, t('errors.total', {
            groups: String(errorGroups.length),
            count: String(errorGroups.reduce((sum, group) => sum + group.count, 0)),
          })),
          h('button', {
            className: 'mcs-chip',
            disabled: status === null || status.capabilities.agent !== true || errorGroups.length === 0,
            title: status !== null && status.capabilities.agent !== true ? t('panel.agentUnavailable') : undefined,
            onClick: () => void openAgentTask(null, t('errors.taskTitle')),
          }, t('errors.newTaskAll')),
          h('button', {
            className: 'mcs-chip',
            disabled: errorGroups.length === 0,
            onClick: async () => {
              const result = await api('errors/clear', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
              if (result.ok === true) setErrors({ groups: [], total: { groups: 0, total: 0 } })
            },
          }, t('errors.clear')),
        ),
        h('div', { className: 'mcs-section' },
          errorGroups.length === 0
            ? h('div', { className: 'mcs-empty' }, t('errors.empty'))
            : errorGroups.map((group) => {
              const open = expanded[group.key] === true
              return h('div', { key: group.key, className: 'mcs-row' },
                h('div', { className: 'mcs-row-head' },
                  h('span', { className: `mcs-tag ${group.level === 'WARN' ? 'mcs-tag-warn' : 'mcs-tag-err'}` }, group.level),
                  h('span', { className: 'mcs-tag' }, group.plugin ?? t('errors.pluginUnknown')),
                  h('span', { className: 'mcs-tag' }, t(`errors.cause.${group.cause}`)),
                  h('span', { className: 'mcs-count' }, t('errors.count', { count: String(group.count) })),
                  h('span', { className: 'mcs-note' }, t('errors.lastSeen', { time: formatWhen(group.lastSeen) })),
                ),
                h('div', { className: 'mcs-row-msg' }, group.message),
                h('div', { className: 'mcs-row-head' },
                  h('button', { className: 'mcs-chip', onClick: () => toggleExpanded(group.key) }, open ? t('errors.collapse') : t('errors.expand')),
                  h('button', {
                    className: 'mcs-chip',
                    disabled: status === null || status.capabilities.agent !== true,
                    title: status !== null && status.capabilities.agent !== true ? t('panel.agentUnavailable') : undefined,
                    onClick: () => void openAgentTask([group.key], `${t('errors.taskTitle')} · ${group.plugin ?? group.cause}`),
                  }, t('errors.newTask')),
                ),
                open
                  ? h('div', null,
                    h('pre', { className: 'mcs-pre' }, group.samples.map((sample) => sample.text).join('\n')),
                    group.stack.length > 0 ? h('pre', { className: 'mcs-pre' }, group.stack.join('\n')) : null)
                  : null,
              )
            }),
        ),
      )

      /* ---------------- schedule tab ---------------- */

      const triggerLabel = (trigger) => {
        if (trigger.kind === 'interval') return `${t('schedule.trigger.interval')}: ${trigger.everySeconds}s`
        if (trigger.kind === 'cron') return trigger.expression
        return formatWhen(Date.parse(trigger.at))
      }
      const emptyJob = () => ({
        title: '',
        trigger: { kind: 'interval', everySeconds: 300 },
        actions: { commands: [], start: false, stop: false, restart: false, backup: false },
        agent: { enabled: false, prompt: '' },
        enabled: true,
      })
      const draft = jobDraft ?? null
      const scheduleTab = h('div', { className: 'mcs-body' },
        h('div', { className: 'mcs-toolbar' },
          h(Toggle, {
            checked: settings !== null && settings.scheduler === true,
            label: t('schedule.enabled'),
            onChange: (checked) => void act('settings/save', { settings: { scheduler: checked } }, 'settings'),
          }),
          h('button', { className: 'mcs-btn mcs-primary', onClick: () => setJobDraft(emptyJob()) }, t('schedule.new')),
          settings !== null && settings.scheduler !== true ? h('span', { className: 'mcs-note' }, t('schedule.disabled')) : null,
        ),
        h('div', { className: 'mcs-section' },
          jobs.length === 0 && draft === null ? h('div', { className: 'mcs-empty' }, t('schedule.empty')) : null,
          jobs.map((job) => h('div', { key: job.id, className: 'mcs-row' },
            h('div', { className: 'mcs-row-head' },
              h(Toggle, { checked: job.enabled === true, label: job.title, onChange: (checked) => void toggleJob(job.id, checked) }),
              h('span', { className: 'mcs-tag' }, triggerLabel(job.trigger)),
              job.agent !== null && job.agent?.enabled === true ? h('span', { className: 'mcs-tag' }, 'agent') : null,
            ),
            h('div', { className: 'mcs-note' },
              `${t('schedule.next', { time: job.nextRunAt === null || job.nextRunAt === undefined ? '—' : formatWhen(job.nextRunAt) })} · ${t('schedule.last', { time: job.lastRunAt === null ? t('schedule.never') : formatWhen(job.lastRunAt) })}`),
            job.lastResult !== null ? h('div', { className: 'mcs-note' }, t('schedule.result', { result: job.lastResult })) : null,
            h('div', { className: 'mcs-row-head' },
              h('button', { className: 'mcs-chip', disabled: busy !== '', onClick: () => void runJob(job.id) }, t('schedule.run')),
              h('button', { className: 'mcs-chip', onClick: () => setJobDraft({ ...job }) }, t('schedule.edit')),
              h('button', { className: 'mcs-chip', onClick: () => void deleteJob(job.id) }, t('schedule.delete')),
            ),
          )),
          draft === null ? null : h('div', { className: 'mcs-form' },
            h('div', { className: 'mcs-field' },
              h('label', null, t('schedule.titleField')),
              h('input', {
                type: 'text',
                value: draft.title,
                onChange: (event) => setJobDraft({ ...draft, title: event.target.value }),
              }),
            ),
            h('div', { className: 'mcs-field' },
              h('label', null, t('schedule.trigger')),
              h('select', {
                value: draft.trigger.kind,
                onChange: (event) => {
                  const kind = event.target.value
                  setJobDraft({
                    ...draft,
                    trigger: kind === 'interval'
                      ? { kind, everySeconds: draft.trigger.everySeconds ?? 300 }
                      : kind === 'cron'
                        ? { kind, expression: draft.trigger.expression ?? '*/30 * * * *' }
                        : { kind, at: draft.trigger.at ?? new Date(Date.now() + 3600000).toISOString().slice(0, 16) },
                  })
                },
              },
              h('option', { value: 'interval' }, t('schedule.trigger.interval')),
              h('option', { value: 'cron' }, t('schedule.trigger.cron')),
              h('option', { value: 'at' }, t('schedule.trigger.at')),
              ),
            ),
            draft.trigger.kind === 'interval'
              ? h('div', { className: 'mcs-field' },
                h('label', null, t('schedule.everySeconds')),
                h('input', {
                  type: 'number',
                  min: 10,
                  value: draft.trigger.everySeconds,
                  onChange: (event) => setJobDraft({ ...draft, trigger: { ...draft.trigger, everySeconds: Number(event.target.value) } }),
                }))
              : draft.trigger.kind === 'cron'
                ? h('div', { className: 'mcs-field' },
                  h('label', null, t('schedule.trigger.cron')),
                  h('input', {
                    type: 'text',
                    value: draft.trigger.expression,
                    placeholder: '*/30 * * * *',
                    onChange: (event) => setJobDraft({ ...draft, trigger: { ...draft.trigger, expression: event.target.value } }),
                  }),
                  h('span', { className: 'mcs-hint' }, t('schedule.cronHint')))
                : h('div', { className: 'mcs-field' },
                  h('label', null, t('schedule.trigger.at')),
                  h('input', {
                    type: 'datetime-local',
                    value: String(draft.trigger.at ?? '').slice(0, 16),
                    onChange: (event) => setJobDraft({ ...draft, trigger: { ...draft.trigger, at: event.target.value } }),
                  })),
            h('div', { className: 'mcs-field' },
              h('label', null, t('schedule.commands')),
              h('textarea', {
                className: 'mcs-textarea',
                value: draft.actions.commands.join('\n'),
                onChange: (event) => setJobDraft({
                  ...draft,
                  actions: { ...draft.actions, commands: event.target.value.split('\n').map((line) => line.trim()).filter((line) => line !== '') },
                }),
              }),
            ),
            h('div', { className: 'mcs-field' },
              h('label', null, t('schedule.serverActions')),
              h(Toggle, { checked: draft.actions.start === true, label: t('schedule.action.start'), onChange: (checked) => setJobDraft({ ...draft, actions: { ...draft.actions, start: checked } }) }),
              h(Toggle, { checked: draft.actions.stop === true, label: t('schedule.action.stop'), onChange: (checked) => setJobDraft({ ...draft, actions: { ...draft.actions, stop: checked } }) }),
              h(Toggle, { checked: draft.actions.restart === true, label: t('schedule.action.restart'), onChange: (checked) => setJobDraft({ ...draft, actions: { ...draft.actions, restart: checked } }) }),
              h(Toggle, { checked: draft.actions.backup === true, label: t('schedule.action.backup'), onChange: (checked) => setJobDraft({ ...draft, actions: { ...draft.actions, backup: checked } }) }),
            ),
            h('div', { className: 'mcs-field' },
              h(Toggle, {
                checked: draft.agent.enabled === true,
                label: t('schedule.agent'),
                onChange: (checked) => setJobDraft({ ...draft, agent: { ...draft.agent, enabled: checked } }),
              }),
              h('span', { className: 'mcs-hint' }, t('schedule.agentPrompt')),
            ),
            draft.agent.enabled
              ? h('textarea', {
                className: 'mcs-textarea',
                value: draft.agent.prompt,
                onChange: (event) => setJobDraft({ ...draft, agent: { ...draft.agent, prompt: event.target.value } }),
              })
              : null,
            h('div', { className: 'mcs-row-head' },
              h('button', { className: 'mcs-btn mcs-primary', onClick: () => void saveJob(draft) }, t('schedule.save')),
              h('button', { className: 'mcs-btn', onClick: () => setJobDraft(null) }, t('schedule.cancel')),
            ),
          ),
        ),
      )

      /* ---------------- settings tab ---------------- */

      const draftSettings = settingsDraft ?? settings
      const optionBadge = (optIn) => optIn ? h('span', { className: 'mcs-tag' }, t('settings.optIn')) : null
      const setDraft = (patch) => setSettingsDraft((current) => ({ ...(current ?? settings), ...patch }))
      const setRcon = (patch) => setSettingsDraft((current) => ({ ...(current ?? settings), rcon: { ...((current ?? settings)?.rcon ?? {}), ...patch } }))
      const numField = (key, min, max, step) => h('input', {
        type: 'number',
        min,
        max,
        step: step ?? 1,
        value: draftSettings === null ? '' : draftSettings[key],
        onChange: (event) => setDraft({ [key]: Number(event.target.value) }),
      })
      const settingsTab = h('div', { className: 'mcs-body' },
        h('div', { className: 'mcs-section' },
          h('div', { className: 'mcs-form' },
            h('div', { className: 'mcs-field' }, h('strong', null, t('settings.section.behavior'))),
            h('div', { className: 'mcs-field' },
              h(Toggle, { checked: draftSettings?.autoRestart === true, label: t('settings.autoRestart'), onChange: (checked) => setDraft({ autoRestart: checked }) }),
              optionBadge(true),
              h('span', { className: 'mcs-hint' }, t('settings.autoRestartHint')),
            ),
            h('div', { className: 'mcs-field' }, h('label', null, t('settings.autoRestartMax')), numField('autoRestartMax', 0, 10)),
            h('div', { className: 'mcs-field' },
              h(Toggle, { checked: draftSettings?.autostart === true, label: t('settings.autostart'), onChange: (checked) => setDraft({ autostart: checked }) }),
              optionBadge(true),
              h('span', { className: 'mcs-hint' }, t('settings.autostartHint')),
            ),
            h('div', { className: 'mcs-field' },
              h(Toggle, { checked: draftSettings?.stopSequence === true, label: t('settings.stopSequence'), onChange: (checked) => setDraft({ stopSequence: checked }) }),
              optionBadge(true),
              h('span', { className: 'mcs-hint' }, t('settings.stopSequenceHint')),
            ),
            h('div', { className: 'mcs-field' }, h('label', null, t('settings.stopWarnSeconds')), numField('stopWarnSeconds', 0, 600)),
            h('div', { className: 'mcs-field' }, h('label', null, t('settings.stopTimeoutMs')), numField('stopTimeoutMs', 5000, 600000, 1000)),

            h('div', { className: 'mcs-field' }, h('strong', null, t('settings.section.storage'))),
            h('div', { className: 'mcs-field' },
              h(Toggle, { checked: draftSettings?.persistLog === true, label: t('settings.persistLog'), onChange: (checked) => setDraft({ persistLog: checked }) }),
              optionBadge(true),
              h('span', { className: 'mcs-hint' }, t('settings.persistLogHint')),
            ),
            h('div', { className: 'mcs-field' }, h('label', null, t('settings.persistLogMaxBytes')), numField('persistLogMaxBytes', 65536, 268435456, 1048576)),
            h('div', { className: 'mcs-field' },
              h(Toggle, { checked: draftSettings?.backupBeforeRestart === true, label: t('settings.backupBeforeRestart'), onChange: (checked) => setDraft({ backupBeforeRestart: checked }) }),
              optionBadge(true),
              h('span', { className: 'mcs-hint' }, t('settings.backupBeforeRestartHint')),
            ),
            h('div', { className: 'mcs-field' }, h('label', null, t('settings.backupKeep')), numField('backupKeep', 1, 50)),
            h('div', { className: 'mcs-field' },
              h('label', null, t('settings.backupDir')),
              h('input', {
                type: 'text',
                value: draftSettings?.backupDir ?? '',
                onChange: (event) => setDraft({ backupDir: event.target.value }),
              })),

            h('div', { className: 'mcs-field' }, h('strong', null, t('settings.section.observe'))),
            h('div', { className: 'mcs-field' },
              h(Toggle, { checked: draftSettings?.metrics === true, label: t('settings.metrics'), onChange: (checked) => setDraft({ metrics: checked }) }),
              h('span', { className: 'mcs-hint' }, t('settings.metricsHint')),
            ),
            h('div', { className: 'mcs-field' }, h('label', null, t('settings.metricsIntervalMs')), numField('metricsIntervalMs', 1000, 60000, 500)),
            h('div', { className: 'mcs-field' },
              h(Toggle, { checked: draftSettings?.playerPoll === true, label: t('settings.playerPoll'), onChange: (checked) => setDraft({ playerPoll: checked }) }),
              h('span', { className: 'mcs-hint' }, t('settings.playerPollHint')),
            ),
            h('div', { className: 'mcs-field' }, h('label', null, t('settings.playerPollMs')), numField('playerPollMs', 15000, 600000, 1000)),
            h('div', { className: 'mcs-field' },
              h(Toggle, { checked: draftSettings?.errorCollection === true, label: t('settings.errorCollection'), onChange: (checked) => setDraft({ errorCollection: checked }) }),
              h('span', { className: 'mcs-hint' }, t('settings.errorCollectionHint')),
            ),
            h('div', { className: 'mcs-field' }, h('label', null, t('settings.errorRetention')), numField('errorRetention', 10, 1000)),

            h('div', { className: 'mcs-field' }, h('strong', null, t('settings.section.ui'))),
            h('div', { className: 'mcs-field' },
              h(Toggle, { checked: draftSettings?.keepAnsi !== false, label: t('settings.keepAnsi'), onChange: (checked) => setDraft({ keepAnsi: checked }) })),
            h('div', { className: 'mcs-field' },
              h(Toggle, { checked: draftSettings?.mergeRepeats !== false, label: t('settings.mergeRepeats'), onChange: (checked) => setDraft({ mergeRepeats: checked }) })),
            h('div', { className: 'mcs-field' }, h('label', null, t('settings.mergeThreshold')), numField('mergeThreshold', 2, 20)),

            h('div', { className: 'mcs-field' }, h('strong', null, t('settings.section.rcon'))),
            h('div', { className: 'mcs-field' },
              h(Toggle, { checked: draftSettings?.rcon?.enabled === true, label: t('settings.rconEnabled'), onChange: (checked) => setRcon({ enabled: checked }) }),
              optionBadge(true),
              h('span', { className: 'mcs-hint' }, t('settings.rconHint')),
            ),
            h('div', { className: 'mcs-field' },
              h('label', null, t('settings.rconHost')),
              h('input', {
                type: 'text',
                value: draftSettings?.rcon?.host ?? '',
                onChange: (event) => setRcon({ host: event.target.value }),
              })),
            h('div', { className: 'mcs-field' }, h('label', null, t('settings.rconPort')), h('input', {
              type: 'number',
              min: 1,
              max: 65535,
              value: draftSettings?.rcon?.port ?? 25575,
              onChange: (event) => setRcon({ port: Number(event.target.value) }),
            })),
            h('div', { className: 'mcs-field' },
              h('label', null, t('settings.rconPassword')),
              h('input', {
                type: 'text',
                value: draftSettings?.rcon?.password ?? '',
                onChange: (event) => setRcon({ password: event.target.value }),
              })),
            h('div', { className: 'mcs-row-head' },
              h('button', {
                className: 'mcs-btn',
                onClick: async () => {
                  const result = await api('rcon/test', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
                  if (result.ok === true) setNotice(t('settings.rconOk'))
                  else setError(t('error.rcon-failed', { message: localizedError(result.error) }))
                },
              }, t('settings.rconTest')),
            ),

            h('div', { className: 'mcs-field' }, h('strong', null, t('settings.section.agent'))),
            h('div', { className: 'mcs-field' },
              h('label', null, t('settings.agentPreset')),
              h('input', {
                type: 'text',
                value: draftSettings?.agentPreset ?? '',
                onChange: (event) => setDraft({ agentPreset: event.target.value }),
              })),
            h('div', { className: 'mcs-field' },
              h('label', null, t('settings.agentCwd')),
              h('input', {
                type: 'text',
                value: draftSettings?.agentCwd ?? '',
                onChange: (event) => setDraft({ agentCwd: event.target.value }),
              })),

            h('div', { className: 'mcs-field' }, h('strong', null, t('panel.launchArgs'))),

            (() => {
              const base = status === null ? null : status.launchConfig
              const draft = launchDraft ?? base
              if (draft === null) return h('div', { className: 'mcs-note' }, t('panel.launchKind.custom'))
              const kind = status?.launchPreview?.kind ?? status?.kind ?? 'java'
              const authlib = draft.authlib ?? { enabled: false, jar: '', apiRoot: '', options: {} }
              const setLaunch = (patch) => setLaunchDraft({ ...draft, ...patch })
              const setAuthlib = (patch) => setLaunch({ authlib: { ...authlib, ...patch } })
              const setAuthOption = (key, value) => setAuthlib({ options: { ...(authlib.options ?? {}), [key]: value } })
              const apply = async () => {
                if (launchDraft === null) return
                setError(null)
                try {
                  const result = await api('launch', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ launch: launchDraft }) })
                  if (result.ok === true) {
                    setStatus(result.value)
                    setLaunchDraft(null)
                    setNotice(t('panel.launchSaved'))
                  } else {
                    setError(t('panel.actionFailed', { message: localizedError(result.error) }))
                  }
                } catch (err) {
                  setError(t('panel.actionFailed', { message: String(err.message || err) }))
                }
              }
              return h('div', { className: 'mcs-launch' },
                h('div', { className: 'mcs-note' }, t(`panel.launchKind.${kind}`)),
                kind === 'java'
                  ? h('div', { className: 'mcs-field' },
                    h('label', null, t('panel.launchPreview')),
                    h('code', { className: 'mcs-launch-display' }, status?.launchPreview?.display ?? '—'))
                  : null,
                kind !== 'java'
                  ? null
                  : [
                    h('div', { key: 'java', className: 'mcs-field' },
                      h('label', null, t('panel.javaCommand')),
                      h('input', { type: 'text', value: draft.javaCommand ?? '', placeholder: 'java', onChange: (event) => setLaunch({ javaCommand: event.target.value }) })),
                    h('div', { key: 'before', className: 'mcs-field' },
                      h('label', null, t('panel.beforeArgs')),
                      h('input', { type: 'text', value: draft.beforeArgs ?? '', placeholder: '-Dfile.encoding=UTF-8 -XX:+UseG1GC', onChange: (event) => setLaunch({ beforeArgs: event.target.value }) })),
                    h('div', { key: 'args', className: 'mcs-field' },
                      h('label', null, t('panel.javaArgs')),
                      h('input', { type: 'text', value: draft.javaArgs ?? '', placeholder: 'nogui', onChange: (event) => setLaunch({ javaArgs: event.target.value }) })),
                    h('div', { key: 'after', className: 'mcs-field' },
                      h('label', null, t('panel.afterArgs')),
                      h('input', { type: 'text', value: draft.afterArgs ?? '', placeholder: '-Dfoo=bar', onChange: (event) => setLaunch({ afterArgs: event.target.value }) })),
                    h('div', { key: 'mem', className: 'mcs-field' },
                      h('label', null, t('panel.memoryMb')),
                      h('input', { type: 'number', min: 0, step: 256, value: draft.memoryMb ?? 0, onChange: (event) => setLaunch({ memoryMb: Number(event.target.value) }) })),

                    h('div', { key: 'auth-title', className: 'mcs-field' },
                      h(Toggle, { checked: authlib.enabled === true, label: t('panel.authlib'), onChange: (checked) => setAuthlib({ enabled: checked }) }),
                      h('span', { className: 'mcs-tag' }, t('panel.authlibEnabled')),
                      h('span', { className: 'mcs-hint' }, t('panel.authlibHint'))),
                    authlib.enabled !== true ? null : h('div', { key: 'auth-box', className: 'mcs-authlib' },
                      h('div', { className: 'mcs-field' },
                        h('label', null, t('panel.authlibJar')),
                        h('input', { type: 'text', value: authlib.jar ?? '', placeholder: '/opt/authlib-injector.jar', onChange: (event) => setAuthlib({ jar: event.target.value }) })),
                      h('div', { className: 'mcs-field' },
                        h('label', null, t('panel.authlibApi')),
                        h('input', { type: 'text', value: authlib.apiRoot ?? '', placeholder: t('panel.authlibApiPlaceholder'), onChange: (event) => setAuthlib({ apiRoot: event.target.value }) })),
                      h('div', { className: 'mcs-chips' },
                        [['https://littleskin.cn/api/yggdrasil', 'LittleSkin'],
                          ['https://auth.mcbbs.net/api/yggdrasil', 'MCBBS'],
                          ['https://skin.miaomiao.icu/api/yggdrasil', 'MiaoMiao']]
                          .map(([url, label]) => h('button', { key: url, className: 'mcs-chip', title: url, onClick: () => setAuthlib({ apiRoot: url }) }, label))),
                      h('div', { className: 'mcs-field' },
                        h('label', null, t('panel.authlibOptions')),
                        h(Toggle, { checked: authlib.options?.noLogFile !== undefined, label: t('panel.authlibNoLogFile'), onChange: (checked) => setAuthOption('noLogFile', checked) }),
                        h(Toggle, { checked: authlib.options?.usernameCheck === 'true', label: t('panel.authlibUsernameCheck'), onChange: (checked) => setAuthOption('usernameCheck', checked ? 'true' : undefined) }),
                        h('label', null, t('panel.authlibHttpdPort')),
                        h('input', { type: 'number', min: 1, max: 65535, value: authlib.options?.httpdPort ?? '', onChange: (event) => setAuthOption('httpdPort', event.target.value) })),
                      h('div', { className: 'mcs-note' }, authlib.enabled === true && (authlib.jar === '' || authlib.apiRoot === '') ? t('panel.authlibBad', { message: '' }) : '' ),
                    ),
                  ],
                h('div', { className: 'mcs-row-head' },
                  h('button', { className: 'mcs-btn mcs-primary', disabled: busy !== '' || launchDraft === null, onClick: () => void apply() }, t('panel.launchSave')),
                  h('button', { className: 'mcs-btn', disabled: launchDraft === null, onClick: () => setLaunchDraft(null) }, t('panel.reset')),
                ),
              )
            })(),

            h('div', { className: 'mcs-row-head' },
              h('button', { className: 'mcs-btn mcs-primary', disabled: busy !== '', onClick: () => void saveSettings() }, t('settings.save')),
            ),
            status !== null && status.capabilities.agent !== true ? h('div', { className: 'mcs-note' }, t('panel.agentUnavailable')) : null,
          ),
        ),
      )

      /* ---------------- picker ---------------- */

      const visibleEntries = picker === null ? [] : picker.entries.filter((entry) => picker.showHidden === true || entry.hidden !== true)
      const probeKind = picker !== null && typeof picker.probe === 'string' ? picker.probe : null
      const pickerView = picker === null ? null : h('div', { className: 'mcs-picker' },
        h('div', { className: 'mcs-picker-head' },
          h('span', { className: 'mcs-picker-title' }, t('picker.title')),
          h('button', {
            className: 'mcs-btn',
            disabled: picker.loading || picker.crumbs.length < 2,
            onClick: () => { if (picker.crumbs.length >= 2) void loadPicker(picker.crumbs[picker.crumbs.length - 2].path) },
          }, t('picker.up')),
          h('button', {
            className: 'mcs-btn',
            onClick: () => setPicker((current) => (current === null ? null : { ...current, showHidden: current.showHidden !== true })),
          }, picker.showHidden === true ? t('picker.hideHidden') : t('picker.showHidden')),
          h('button', { className: 'mcs-btn', onClick: () => setPicker(null) }, t('picker.cancel')),
          h('div', { className: 'mcs-picker-path' }, picker.path === null ? '' : picker.path),
        ),
        h('div', { className: 'mcs-picker-list' },
          picker.loading ? h('div', { className: 'mcs-picker-row' }, t('picker.loading')) : null,
          !picker.loading && visibleEntries.length === 0 ? h('div', { className: 'mcs-picker-row' }, t('picker.empty')) : null,
          visibleEntries.map((entry) => h('button', {
            key: entry.path,
            className: `mcs-picker-row${entry.hidden === true ? ' mcs-hidden' : ''}`,
            onClick: () => void loadPicker(entry.path),
          }, '▸ ', entry.name)),
          !picker.loading && picker.truncated ? h('div', { className: 'mcs-picker-row' }, t('picker.truncated')) : null,
        ),
        h('div', { className: 'mcs-picker-foot' },
          h('button', {
            className: 'mcs-btn mcs-primary',
            disabled: picker.loading || picker.path === null,
            onClick: () => { if (picker.path !== null) void bindPath(picker.path) },
          }, t('picker.bind')),
          probeKind === null ? null : h('div', {
            className: `mcs-picker-hint${probeKind !== 'none' ? ' mcs-ok' : ''}`,
          }, t(`picker.probe.${probeKind}`)),
          picker.error !== null ? h('div', { className: 'mcs-error' }, String(picker.error)) : null,
        ),
      )

      const body = tab === 'perf' ? perfTab : tab === 'errors' ? errorsTab : tab === 'schedule' ? scheduleTab : tab === 'settings' ? settingsTab : consoleTab

      return h('div', { className: 'mcs-panel' },
        switchBar,
        addServerForm,
        header,
        statusBar,
        subnav,
        offline ? h('div', { className: 'mcs-error' }, t('panel.systemUnavailable')) : null,
        status !== null && status.orphan !== null && status.orphan !== undefined
          ? h('div', { className: 'mcs-error' },
            t('panel.orphan', { pid: String(status.orphan.pid) }),
            ' ',
            h('button', { className: 'mcs-btn', onClick: () => void act('drop-orphan') }, t('panel.dropOrphan')))
          : null,
        error !== null ? h('div', { className: 'mcs-error' }, String(error)) : null,
        notice !== null ? h('div', { className: 'mcs-notice' }, String(notice)) : null,
        body,
        pickerView,
      )
    }

    /** The tab chip title. */
    function Title() {
      return h('span', null, t('tab.title'))
    }

    /** Compact server glyph (the bundle icon's shapes) for the footer button and the guide entry. */
    function Glyph() {
      return h('svg', { className: 'mcs-glyph', viewBox: '0 0 36 36', 'aria-hidden': true },
        h('rect', { x: 5, y: 6, width: 26, height: 22, rx: 3, fill: '#2e3442' }),
        h('path', { d: 'M10 16.5 L14.2 19.7 L10 22.9', fill: 'none', stroke: '#e8ecf2', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' }),
        h('rect', { x: 16.2, y: 21.4, width: 5.4, height: 1.8, rx: 0.9, fill: '#e8ecf2' }),
        h('path', { d: 'M27 19.4 L32.2 22.3 L27 25.2 L21.8 22.3 Z', fill: '#6fae57' }),
        h('path', { d: 'M21.8 22.3 L27 25.2 L27 30.4 L21.8 27.5 Z', fill: '#4f8a3e' }),
        h('path', { d: 'M27 25.2 L32.2 22.3 L32.2 27.5 L27 30.4 Z', fill: '#5fa34b' }),
      )
    }

    /** A sidebar-foot shortcut that opens the console tab on the session shown. */
    function FooterButton(props) {
      const [failed, setFailed] = React.useState(false)
      const wide = !(props !== null && props !== undefined && props.wide === false)
      return h('button', {
        className: `mcs-footer-btn${failed ? ' mcs-failed' : ''}`,
        title: failed ? t('panel.systemUnavailable') : t('footer.tooltip'),
        onClick: () => {
          try {
            const sidebarRight = ctx.get('sidebarRight')
            if (sidebarRight === undefined || typeof sidebarRight.openTab !== 'function') throw new Error('sidebar controller unavailable')
            sidebarRight.openTab(KIND)
          } catch (err) {
            console.error('mc-server-console: could not open the console tab', err)
            setFailed(true)
            window.setTimeout(() => setFailed(false), 2500)
          }
        },
      }, h(Glyph), wide ? t('tab.title') : null)
    }

    /* ---------------- registration ---------------- */

    let t = (key) => key
    let ctx = undefined

    return {
      inject: ['slots', 'locale', 'sidebarRightTabs'],
      apply(context) {
        ctx = context
        const locale = ctx.get('locale')
        if (locale !== undefined && typeof locale.register === 'function') {
          ctx.effect(() => locale.register(NS, { zh, en }), 'mc-server-console: dictionaries')
          t = locale.bind(NS)
        }
        // Stage one: the tab type. A page type is opened by kind and lists one
        // entry box on the Sidebar guide page.
        ctx.effect(() => ctx.sidebarRightTabs.register({
          id: ID,
          kind: KIND,
          keepMounted: true,
          title: () => t('tab.title'),
          guide: [{
            id: 'mc-console',
            order: 20,
            title: () => t('tab.title'),
            description: () => t('tab.guideDescription'),
            icon: Glyph,
          }],
        }), 'mc-server-console: tab type')
        // Stage two: the body and its chip title, keyed by the definition id.
        ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab',
          key: ID,
        }, Panel)), 'mc-server-console: tab body')
        ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab.title', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab.title',
          key: ID,
        }, Title)), 'mc-server-console: tab title')
        // A sidebar-foot shortcut to open the console.
        ctx.effect(() => ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
          name: 'sidebar.footer.action',
          id: ID,
          order: 40,
          label: () => t('tab.title'),
        }, FooterButton)), 'mc-server-console: footer action')
        // Keep the stylesheet with the plugin run.
        ctx.effect(() => insertStyle(CSS), 'mc-server-console: styles')
      },
    }
  },
})
