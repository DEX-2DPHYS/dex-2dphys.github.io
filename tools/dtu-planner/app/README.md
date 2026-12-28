# MindPlanner

Desktop planning tree (Electron, Windows): categories, tasks, people, deadlines, timelines, a calendar
and an Urgent × Critical matrix. Called *DTU Planner* until 2026-12-28 and *One Todo Tree* until 2026-11-25.
What kept the old name, and why: DESIGN.md › "Renamed 2026-12-28 — MindPlanner". Design decisions:
[DESIGN.md](DESIGN.md). Licence: MIT ([LICENSE](LICENSE)).

Download page: https://dex-2dphys.github.io/tools/dtu-planner/

## Run
- **Installed** (`MindPlanner-<version>-setup.exe`, per user, no admin): updates itself. It checks
  `releases/download/dtu-planner/latest.json` on the DEX repository at start and every 6 h, downloads the
  new installer, verifies its SHA-512 and offers *Restart now*; the update installs silently.
- **Portable** (`MindPlanner-<version>-portable.exe`): no install; tells you when a new version is out.
- **From source** (development): `%LOCALAPPDATA%\one-todo-tree-build\node_modules\electron\dist\electron.exe "<this folder>"`.
  Edits take effect on the next start (the app offers a restart when the source changes).
  From a VS Code terminal, clear `ELECTRON_RUN_AS_NODE` first (VS Code sets it, and Electron then
  behaves like plain Node).

On first start it asks where to keep its data (suggests a Dropbox folder if there is one, else
Documents). A synced folder keeps the tree on all your PCs; two PCs may use the same folder (locks
warn when an edition is open elsewhere, conflicts are detected instead of overwritten).

Moving from DTU Planner (or One Todo Tree): the first start of MindPlanner copies the old settings
(`%APPDATA%\DTU Planner\config.json`, else `%APPDATA%\One Todo Tree\config.json`: data folder, view, theme, window),
writes the autostart entry again (it pointed at the old program file) and replaces the morning task with a MindPlanner
one. The data folder is used as it is, whatever it is called.

## Data
`editions/*.json` (one per edition) · `people.json` · `settings.json` · `journal/` (every save,
≤1 per 2 min, last 300) · `snapshots/` (one per day, forever) · `files/` (copied attachments) ·
`phone/DTU Planner.pdf` · `calendar/` (incl. `DTU Planner.ics`, the calendar file for Outlook/iPhone; both keep the old name) · `templates/` · `locks/`.
The phone app's folder is `DropboxAppsDTU Planner` (`tree/` = copy for the phone, `requests/` = from the phone). A mirror of every save is kept in
`%APPDATA%\MindPlanner\mirror` (outside the synced folder). App settings: `%APPDATA%\MindPlanner\config.json`.
A new data folder starts with the categories Topic 1–4 + People; rename them via right-click › Edit category…

## Code
- `main/` — Electron main: `main.js` (window, tray, hotkey, IPC, notifications, autostart, morning
  task, self-update, one-time move from One Todo Tree), `store.js` (atomic writes, conflict detection,
  journal/snapshots/mirror, recovery, locks, attachments), `phone.js` (PDF), `ics.js` (calendar file), `phonesync.js` (tree copy for the phone app, requests from it),
  `preload.js`, `testdriver.js` (test mode).
- `phone/` — the phone app (web page on DEX: tools/dtu-planner/phone/). Local test: `node tools/phone-dev-server.js <folder>`,
  open http://127.0.0.1:18790/?dev=1. Icons: `electron tools/make-phone-icons.js`. Publish the page alone:
  `toolspublish-dex.ps1 <dex worktree> -PhoneOnly` (no desktop release needed).
- `shared/model.js` — pure model: derived progress/urgency/inheritance, editions, People branch rules,
  Danish holidays, DTU periods.
- `renderer/` — `app.js` (state, undo, saving, commands, clipboard, keys), `map.js` (centre + left
  tree, spotlight), `outline.js` (outline + side panel), `matrix.js`, `calendar.js`, `project.js` (projects: commands, inspector section), `inspector.js`,
  `dialogs.js`, `phone.js` (review of requests from the phone), `boot.js`, `styles.css`.

## Test mode
Model checks without Electron: `node tools/test-model.js`, `node tools/test-ics.js` (calendar file), `node tools/test-schedule.js` (chart rows, dragging, links), `node tools/test-chart.js` (every chart type × style as SVG), and with Playwright installed
`node tools/test-projects-ui.js` (drives the real screens in headless Chromium).

`electron.exe "<this folder>" --test --data <dir> --userdata <dir> --script <file.js> --out <log>`
runs a script `module.exports = async (t) => {...}` with `t.exec(js)`, `t.shot(png)`, `t.key()`,
`t.type()`, `t.wheel()`, `t.clip()`. The window opens off-screen; nothing touches the real data.
Add `--phone-dir <dir>` to test the phone link against a stand-in for Dropbox › Apps › DTU Planner (without it,
test mode never touches a phone folder).
Add `--pick-dir <dir>` and `--answer <n>` to test Settings › Data › Use another data folder… without dialogs
(the folder picked, and the button index answered to every question box); in test mode it does not restart.
Self-update test: add `--update-url http://127.0.0.1:<port>/latest.json` as the LAST argument (Electron
refuses switches after a URL) to an installed copy; it then checks at once and, in test mode, installs
without restarting.

## Build and release
- Local: `powershell -File tools\build-exe.ps1` (electron-builder in `%LOCALAPPDATA%\one-todo-tree-build`,
  outside Dropbox) → `dist\MindPlanner-<version>-setup.exe` and `-portable.exe`.
- Changes waiting for a release are listed in `NEXT-RELEASE.md`; small changes are collected there and released
  together.
- Release: copy this folder to `tools/dtu-planner/app/` in the DEX repository
  (`tools\publish-dex.ps1 <dex checkout>`), bump `version` in package.json, commit, and push a tag
  `dtu-planner-v<version>`. The workflow `dtu-planner-release.yml` builds on GitHub, publishes the
  versioned release (never marked *latest*, so DSW's download links keep working) and refreshes the
  rolling release `dtu-planner` (stable download names + `latest.json`).
