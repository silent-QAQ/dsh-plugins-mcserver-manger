# MC 服务器控制台 · DSH 侧边栏插件

![侧边栏中的 MC 服务器控制台：状态栏、子导航与控制台输出](docs/preview.svg)

在 DeepSeek Harness（DSH）右侧边栏管理一台或多台 Minecraft 服务器：顶部切换条列出所有已添加的服务器，点击即可切换，每个服务器保有独立的状态、输出、性能、报错、计划任务与启动参数。绑定目录后可启动、关闭、重启进程，发送控制台指令并实时跟随输出；面板分为**控制台 / 性能 / 报错 / 计划 / 设置**五个分区，同时把这套能力暴露为智能体工具 `mc_server`。

支持任意「能往 stdin 写指令」的服务端：Pumpkin 可执行文件、`server.jar`（Java 服务端）、`start.sh` / `run.sh` 启动脚本，或自定义启动命令。

## 功能

### 多服务器与切换

- 面板最上方是**服务器切换条**：每个按钮显示该服务器的名称与状态点（运行中 / 启动中），点击即切换当前管理的服务器；右侧 `＋` 添加新条目。
- 添加条目时可填名称与服务器目录（目录可稍后绑定），会拒绝重复绑定同一目录。
- 切换时面板会立即换成该服务器的状态、日志、性能、报错与计划任务；浏览器刷新后会恢复上次选中的服务器。
- 条目可重命名；非默认条目在停止状态下可移除（运行中有子进程或遗留进程时会拒绝）。
- 默认条目（首次使用的第一个条目）保留自己的绑定目录，不能改绑到别的目录。

### 控制台

- 实时输出，最多保留 5000 行环形缓冲；面板侧渲染最近 4000 行。
- **过滤**：全部 / INFO / WARN / 只看错误。
- **搜索**：关键字（不区分大小写）或正则（点 `.*` 切换），实时显示「显示 N / 总数」。
- **重复行合并**：连续相同行达到阈值（默认 3，可在设置里改 2–20）折叠成一行并显示 `×N`，悬停显示时间范围，点击展开每一次；不足阈值原样显示。比较时只看正文——服务端自己的时间戳、线程与等级前缀（`[00:41:45 INFO]:`、`[12:00:01] [Server thread/WARN]:`）会被忽略，所以每分钟一条的同类播报也会合并。
- **ANSI 颜色**：保留服务端的彩色输出（SGR 前景色、加粗、下划线、暗色），搜索与导出使用去色文本。
- 状态栏用括号显示在线人数与最大人数，例如 `（2/300）`，并附运行时长、CPU、内存、日志行数。
- 指令输入支持 `↑` / `↓` 调历史；常用指令以标签呈现，点击填入并聚焦输入框。
- 一键导出当前过滤结果为 `.log` 文件。

### 性能

采样 CPU 占用、内存 RSS 与 `-Xmx` 上限、线程数、在线人数、磁盘剩余，绘制 CPU 与内存走势（最多 240 个采样点）。数据来自 `/proc/<pid>`，开销可以忽略。

### 报错

按「插件 + 原因」归类控制台里的失败，统计次数与最近出现时间，可展开查看示例日志与堆栈。原因分类包括：空指针、类型转换、并发修改、内存不足、依赖缺失、网络、数据库、调度器、配置、权限、世界/区块、协议、启动、其他。

「新建对话」会创建一个新会话，把分组后的报错、日志片段与堆栈交给智能体，提示词要求给出根因判断、修复步骤与风险、验证计划；也可以一键把所有分组一起交出去。

### 计划

多个定时任务，三种触发方式：

| 触发 | 说明 |
|---|---|
| 每 N 秒 | 最小 10 秒 |
| Cron | `分 时 日 月 周`，支持 `*`、`a`、`a-b`、`*/n` 与列表 |
| 指定时间 | 单次执行 |

每个任务可以组合：控制台指令（每行一条）、启动、关闭、重启、备份世界，以及**同时调用智能体**（提示词支持 `{dir}` `{phase}` `{players}` `{maxPlayers}` `{errors}` `{time}` 占位符）。任务上限 50 个。

### 设置

集中开关会影响服务器行为或占用磁盘的功能，并调整采样与刷新间隔。每个开关都标注是否「默认关闭」。

### 启动参数与 authlib-injector

在设置的「启动参数」编辑当前服务器的 Java 启动方式（仅 Java 服务端生效，启动脚本 / Pumpkin 会提示参数不生效）。字段按固定顺序拼接：

```
${java}  ${beforeArgs}  -jar ${jar}  ${server args}  ${authlib}  ${afterArgs}  [-Xmx${memoryMb}M]
```

- `javaCommand`：Java 可执行路径，留空用 `java`。
- `beforeArgs`：`-jar` 之前的 JVM 参数，例如 `-Dfile.encoding=UTF-8 -XX:+UseG1GC`。
- `javaArgs`：`-jar` 之后的服务端参数，默认 `nogui`。
- `afterArgs`：最后追加的 JVM 参数（`-D` 等）。
- `memoryMb`：大于 0 且命令里没有 `-Xmx` 时自动追加 `-Xmx<N>M`。
- **authlib-injector 快捷配置**：打开开关，填写 `authlib-injector.jar` 路径与验证服务器地址（如 `https://littleskin.cn/api/yggdrasil`），面板会生成
  `-javaagent:<jar>=<验证服务器地址>` 以及可选的高级参数（`-Dauthlibinjector.noLogFile`、`-Dauthlibinjector.usernameCheck`、`-Dauthlibinjector.httpdPort` 等）；
  地址校验：`http(s)` 均可；只有**公网域名**要求 https，内网（RFC1918）、回环与 IP 直连允许明文 http（自建 Yggdrasil 常见）；拒绝内嵌用户名密码。面板提供 LittleSkin 等常用地址的一键填入。
- 参数会实际展示在「实际启动命令」里，保存前就能确认拼接结果；面板还会提示 `-Xmx` 是否被重复指定。
- 配置随服务器条目持久化到 `state.json`；停止状态下才能修改。
- 命令按 shell 风格引号切分，路径带空格时用引号包住即可；`javaCommand` 可带自己的参数前缀。

## 默认关闭的功能

这些功能会改变服务器行为或增长磁盘占用，**默认关闭**，需在设置里显式开启：

| 开关 | 作用 |
|---|---|
| `autoRestart` | 非正常退出时按退避策略重启（成功就绪后清零计数） |
| `autostart` | 插件激活时自动启动已绑定的服务器 |
| `stopSequence` | 优雅关闭：`say` 倒计时 → `save-all flush` → `stop`，超时再升级 |
| `backupBeforeRestart` | 重启前 `tar` 打包世界目录，失败则中止重启 |
| `persistLog` | 控制台日志落盘到 `$DSH_HOME`，单文件轮转 |
| `rcon.enabled` | 用 RCON 管理在面板之外启动的服务器 |

性能采样、`list` 人数刷新、报错收集、ANSI、重复行合并默认开启——它们的开销很小。

## 安装

要求：DSH Web profile（`dsh web`），已加载 `@deepseek-ai/dsh-client-ui-sidebar-right`。

```bash
git clone https://github.com/silent-QAQ/dsh-plugins-mcserver-manger.git
```

把它作为本地包挂进 profile（路径按需替换）：

```bash
ln -s /path/to/dsh-plugins-mcserver-manger \
  $DSH_HOME/profiles/web/node_modules/@local/mc-server-console
```

然后在该 profile 的 `package.json` 里声明依赖与 bundle：

```json
{
  "dependencies": { "@local/mc-server-console": "link:/path/to/dsh-plugins-mcserver-manger" },
  "dsh": { "profile": { "bundles": ["@local/mc-server-console"] } }
}
```

重启 `dsh web` 后，右侧边栏出现「MC 控制台」标签页与底部快捷入口。

> 包名 `@local/mc-server-console` 是本地占位名。要发布到 npm 或改名，请同步修改 `package.json` 的 `name`、`cordis.patch.yml` 里的 `name`，以及 profile 的依赖键。

## 使用

1. 点「选择目录…」浏览文件系统，或直接输入绝对路径；面板会提示该目录被识别成 Pumpkin / jar / 启动脚本 / 自定义。
2. 「启动」后状态徽标变为「启动中」，检测到 `Done (…)` 或端口可连时转为「运行中」。
3. 在输入框发送指令（不用带 `/`，会自动去掉），或用常用指令标签。
4. 关闭走「关闭」按钮；开启 `stopSequence` 后会先通知玩家并保存。
5. 面板保持挂载：切换标签页或折叠侧边栏不会丢失缓冲与绑定。

## 智能体工具

面板的每项操作都有对应的 `mc_server` 动作：

| 分类 | 动作 |
|---|---|
| 服务器 | `servers` `server-add` `server-remove` `server-rename` `server-select` |
| 进程 | `status` `start` `stop` `restart` `drop-orphan` `command` |
| 启动参数 | `launch-get` `launch-set` |
| 观测 | `logs` `perf` `players` `errors` |
| 报错 | `errors-task`（按分组新建对话） |
| 计划 | `schedule-list` `schedule-save` `schedule-delete` `schedule-toggle` `schedule-run` |
| 其他 | `bind` `settings-get` `settings-set` `backup` |

`schedule-save` 接受 `{ title, trigger, actions, agent, enabled }`；`settings-set` 接受部分设置对象并与磁盘状态合并。每个按服务器动作可选 `server` 指定条目 id（省略用当前选中的那个）；`launch-set` 接受 `{ javaCommand?, beforeArgs?, javaArgs?, afterArgs?, memoryMb?, authlib? }`。

## 持久化与安全

- 绑定目录、常用指令、设置、计划任务保存在 `$DSH_HOME/mc-server-console/state.json`，原子写入。
- 控制台输出默认只在内存（5000 行）；需要长期保留请开 `persistLog`。
- 停用插件**不会**停止正在运行的服务器进程：再次打开面板时该进程显示为「遗留进程」，可以明确结束它，或在启用 RCON 后接管。
- RCON 密码明文保存在 `state.json`，请自行控制该文件权限。
- 备份用系统 `tar`，写入服务器目录旁的备份目录（或设置里指定的目录），按 `backupKeep` 轮转。

## 测试

三套测试都不需要真实的 DSH 进程，各自使用临时 `$DSH_HOME`，不会影响正在运行的服务器或真实绑定：

```bash
node test/host.test.mjs     # 路由、工具、多服务器、启动参数与 authlib、启动/就绪、报错、计划、设置、迁移（129 项）
node test/client.test.mjs   # 面板渲染与交互：切换条、启动参数编辑器、子导航、合并、ANSI、搜索（69 项）
node test/smoketest.mjs     # 端到端：检测、绑定、启停、指令、遗留进程、模块重载（41 项）
```

`test/host.test.mjs` 用一个假服务端脚本模拟 Pumpkin 输出、`list` 回复与异常堆栈；`test/client.test.mjs` 用极简 React/DOM 垫片渲染面板并断言生成的树。

## 已知限制

- 报错分组与性能采样是内存态，DSH 重启后清空。
- 最多 32 个服务器条目；每个条目限制 50 个计划任务。
- 启动参数只在 Java 服务端生效；`start.sh` / Pumpkin 的启动行由它们自己决定。
- authlib-injector 的 jar 与验证地址只是拼入参数，面板不下载也不校验 jar 是否可用。
- 就绪检测依赖日志（`Done (`）或端口探测；两者都不满足的冷启动会在 `readyTimeoutMs`（默认 180 秒）后按已启动处理。
- 面板通过 `list` 回复统计人数，需要服务端允许该指令；人数最长一个刷新周期（默认 60 秒）更新一次。
- 平台：Linux / macOS 为主；Windows 下检测 `pumpkin.exe` 与 `start.bat`，优雅关闭与备份路径未在 Windows 上验证。

## 许可证

仓库暂未附带许可证文件；如需开源授权，建议补一个 `LICENSE`（例如 MIT）。
