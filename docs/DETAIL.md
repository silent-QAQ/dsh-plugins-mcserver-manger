![The MC server console tab in the right sidebar, showing live output, the status bar and the sub-navigation](preview.svg)

# MC server console

Manages one Minecraft server from the right Sidebar: bind a directory (Pumpkin binary, `server.jar`, or `start.sh`), then start, stop and restart it, send console commands, and follow its output. A sub-navigation bar at the top splits the panel into five areas.

## Several servers

The bar at the top lists every entry; clicking one switches the managed server (each entry keeps its own state, output, performance, errors, jobs and launch arguments). `+` adds an entry with a name and optional directory; duplicate directories are refused. The default entry keeps its directory; other entries can be removed once stopped. The selection is remembered per browser tab.

## Areas

- **Console**: filter by level (all / INFO / WARN / errors only), search with a literal string or a regular expression, keep ANSI colors, and collapse runs of three or more identical lines into one row with a count, a hover time span, and click-to-expand occurrences. Comparison ignores the server's own clock and thread prefix (`[00:41:45 INFO]:`, `[12:00:01] [Server thread/WARN]:`), so the same notice repeated every minute still merges. The status bar shows online and maximum players in parentheses, for example `(2/300)`, next to uptime, CPU, memory and the line count.
- **Performance**: samples CPU usage, RSS against the `-Xmx` ceiling, thread count, players, and free disk space, and draws CPU and memory trends.
- **Errors**: groups console failures by plugin and cause (null pointer, class cast, missing dependency, scheduler, database, network, configuration, permission, world, startup, other), counts them, records when they last happened, and expands into sample log lines and stack frames. “Open conversation” creates a new session that hands the grouped failures, log samples and stacks to an agent, with a prompt that asks for a root cause, repair steps with risk, and a verification plan.
- **Schedule**: several timed jobs with an interval, a cron expression, or a single instant. A job can send console commands, start, stop or restart the server, archive the worlds, and optionally prompt an agent in a new session (the prompt supports `{dir}`, `{phase}`, `{players}`, `{maxPlayers}`, `{errors}` and `{time}`).
- **Settings**: the switches that change server behavior or use disk, plus sampling and player-refresh intervals. A Launch arguments section edits the Java path, JVM args before/after the jar, server args, maximum memory, and an authlib-injector shortcut (jar path + authentication-server URL → `-javaagent:<jar>=<url>` plus `-Dauthlibinjector.*`).

## Features that are off by default

These change how the server behaves or grow files on disk, so they are disabled until enabled in Settings: restart after a crash, start on activation, staged shutdown (`say` countdown + `save-all flush` + `stop`), back up before restart (`tar` of the world folders; a failure aborts the restart), persist the console log (one rotated file under `$DSH_HOME`), and RCON for a server started outside the panel.

Performance sampling, `list` player polling, error collection, ANSI colors and repeat merging are cheap and on by default.

## State and persistence

The binding, quick commands, settings and jobs live in `$DSH_HOME/mc-server-console/state.json`. Console output stays in an in-memory ring of 5000 lines unless “Persist console log” is on. Disabling the plugin never stops a running server process; when the panel comes back, that process shows up as a leftover process that can be ended explicitly — or managed over RCON when that is enabled.

## Agent tool

Every panel operation has a matching `mc_server` action: `servers`, `server-add`, `server-remove`, `server-rename`, `server-select`; `status`, `start`, `stop`, `restart`, `command`, `logs`, `bind`, `drop-orphan`, `perf`, `errors`, `errors-task`, `schedule-list`, `schedule-save`, `schedule-delete`, `schedule-toggle`, `schedule-run`, `launch-get`, `launch-set`, `settings-get`, `settings-set`, `backup`, `players`. Per-server actions accept `server` to pick an entry.
