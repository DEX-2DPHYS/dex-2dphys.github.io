# MindPlanner — design

*Called DTU Planner until 2026-12-28 (see "Renamed 2026-12-28" below), and One Todo Tree until 2026-11-25. Renamed so there is one program for everyone: the same build for the author and colleagues, published on DEX with self-update. Personal categories live in the data folder only; a new data folder starts with Topic 1–4 + People.*

Planning tool for project "atoms": a mind-map of tasks → subtasks → … under fixed
categories, with progress, criticality, urgency, deadlines, people, budget and
attachments. Monthly (or ad-hoc) **editions** you can flip through.

Decisions agreed with Peter, 2026-11-24.

## Platform
- **Electron desktop app**, Windows PCs (laptop + stationary). Shareable as a portable
  `.exe` (runtime bundled; no installs for colleagues). Data folder chosen on first start.
- Starts **in the tray at login**, window on demand (tray click or **Ctrl+Alt+T**).
- **Light + dark**, follows Windows, toggle in toolbar.
- Source here; `node_modules` live outside Dropbox in
  `%LOCALAPPDATA%\one-todo-tree-build` (Electron, electron-builder).
- Phone: **read-only PDF** written into the data folder (`phone/`), read in the Dropbox app.

## Data folder (`Dropbox\ACTIVITIES\One Todo Tree Data`)
```
editions/<id>.json        one file per edition (e.g. 2026-11.json), always editable
people.json               shared people list (all editions)
settings.json             categories (name, colour, order), defaults
journal/<id>/*.json.gz    rolling saved states (≤ 1 per 2 min, last 300 kept)
snapshots/<id>/YYYY-MM-DD.json.gz   one per day per edition, kept forever
files/<Category>/<node>/  attachments that were copied in
phone/One Todo Tree.pdf   phone view
locks/<id>.lock           which machine has an edition open (heartbeat)
```
A second mirror of every save goes to `%APPDATA%\One Todo Tree\mirror` (outside Dropbox).

### No data loss
1. Writes go to `*.tmp`, are flushed, then renamed over the target (retry on Dropbox locks).
2. Before every write the file on disk is compared with what this app last wrote/read;
   if another machine changed it, the app **does not overwrite**: it asks (reload theirs /
   keep mine — the other version is saved as a journal entry either way).
3. Journal + daily snapshots + local mirror + Dropbox version history; "Restore…" dialog.
4. Delete = to the edition's trash (restorable) + unlimited undo/redo in the session.
5. Lock file with heartbeat: warns if the edition is open on the other PC.
6. Corrupt/unparseable file on load → newest valid journal entry offered automatically.

## Model
Node: `id` (stable across editions), `parent`, `children[]`, `title`, `notes`,
`stage` (leaves only: 0 Not started, 1 Started, 2 Nearly done, 3 Done → 0/33/67/100 %),
`weight` (default 1), `crit` 1–3 | null (inherit), `urg` 1–3 | null (inherit),
`deadline` YYYY-MM-DD | null (inherit), `lead` days (default 14; step to 3 in last 3 days),
`owner`, `stakeholders[]` (people ids, optional — never nagged), `budget {alloc, spent, cur}`,
`attachments[]` (file link in place / copied file / URL), `relates[]` (node ids), `collapsed`.
- Progress of a parent = weighted mean of children.
- Effective crit/urg/deadline: own value, else parent's (inherited shown greyed).
- Effective urgency = max(set/inherited urgency, deadline ramp): ≥2 within `lead` days,
  3 within 3 days, overdue flagged. A subtask deadline after its parent's is flagged.
- Budget: own value if set, else sum of children (per currency).
- Category nodes (14, from settings) are the top level; renamed/reordered only in Settings.

## Interaction
- Views: **Map (centre)**, **Tree (left)**, **Outline** (numbered, columns),
  **Matrix** (Urgent × Critical 3×3, open leaves, drag to re-rate).
- Mouse wheel over a **leaf** steps its stage; wheel elsewhere zooms.
- Tab child, Enter sibling, F2/double-click rename, Del to trash, Ctrl+X/C/V (subtrees; plain
  indented text also pastes as nodes and copies out as text), Ctrl+Z/Y, arrows, Space collapse,
  Alt+↑/↓ reorder, drag-to-reparent, Ctrl+F search, F focus branch, Ctrl+1–4 views.
- Attachments: drop file → link in place (stored relative to Dropbox root so both PCs resolve
  it); files outside Dropbox or Ctrl-drop → copied into `files/`. URLs too.
- Relates-to links: dashed curves in the map.
- People dialog: by name, or grouped by project.
- New edition: from scratch / selected branches / full copy (option: drop finished leaves).

## Renamed 2026-12-28 — MindPlanner
DTU Planner becomes **MindPlanner**: the first step towards several trees (a monthly planning tree plus separate trees
for other activities), so the name is no longer tied to DTU. Decisions agreed with Peter, 2026-12-28.
- **Changed:** product name (window, tray, Start menu, help, dialogs, PDF/chart footers, calendar display name), program
  and installer files (`MindPlanner.exe`, `MindPlanner-<ver>-setup.exe` / `-portable.exe`), settings folder
  `%APPDATA%\MindPlanner`, morning task `MindPlanner morning summary`, default name of a NEW data folder
  (`MindPlanner Data`), DEX page and tool card text, phone page title (phone 1.9).
- **Kept, on purpose:**
  - app id `dk.dtu.dtuplanner`, so Windows and the installer treat MindPlanner as an upgrade of DTU Planner (same
    uninstall entry, taskbar identity, autostart value);
  - the update channel: tag prefix `dtu-planner-v`, rolling release `dtu-planner` and its `latest.json`. Installed DTU
    Planner copies read it and update themselves into MindPlanner. The release also uploads `DTUPlanner-setup.exe` /
    `-portable.exe` copies so old links keep working;
  - **files and folders others know by name** (`M.getFileName()`, main `FILE_NAME`, default `'DTU Planner'`; a flavour
    may set `fileName`): `calendar/DTU Planner.ics` (Outlook/iPhone subscriptions), `phone/DTU Planner.pdf`, and the
    Dropbox app folder `Apps/DTU Planner` (the Dropbox app is registered under that name; renaming it means a new
    Dropbox app and logging in again on the phone);
  - `.ics` UIDs (`…@dtuplanner`), the phone request type `dtuplanner-request`, the backup type `onetodotree-backup`, the
    DEX folder and URL `tools/dtu-planner/`, the npm package name;
  - an existing data folder, whatever its name.
- **Move from the old name** (`main.js`, `LEGACY` = DTU Planner, then One Todo Tree): when `%APPDATA%\MindPlanner`
  has no config, the newest earlier settings folder found is copied (config, window, notified) and
  `legacyStartupPending` set to its name. After start: the autostart entry is written again (same value name, new
  program path), the old morning task is replaced by `MindPlanner morning summary`. `--legacy-userdata <dir>` stands in
  for the DTU Planner folder in test mode. Running from source, `DTU Planner.lnk` shortcuts are tagged like new ones.

## Added 2026-12-05 — projects
A **project** is an ordinary subcategory (`kind: 'group'`) that carries a `project` block; an older build simply shows a
subcategory. Everything under it belongs to the project. Made with right-click / inspector › **Make project** (a task or
a subcategory outside People, in a chain of subcategories below a category — never inside a task); **Not a project**
removes the block and keeps the subcategory (undoable).
```
project: { start, end, status: planned|active|on hold|done, funder, grantNo, home (https), logo (data URI ≤ 128 px / 40 kB) }
timeline step: { …, type: 'milestone' | 'deliverable', ref: 'D1.2' }      (kind of step is chosen in the inspector, projects only)
```
- **Dates live in the block, never in `deadline`/`end`.** A period hands its START to its subtasks, which would make
  every task of a running project overdue. Making a project moves the node's own date/period into the block.
  `derive()`: tasks below inherit the project END, or an earlier date set above it or on the project itself;
  the project is flagged late when its end passes the date it inherits (sub-projects cannot outlast their parent).
- **Spans inside a project are work, not events** (`d.inProject`): urgency ramps towards the span's END, an unfinished
  span past its end is **overdue** (`d.slipped`, also listed in reminders), and a running span is no longer listed as
  "happening now" every day. The project itself does the same with its own dates. Outside projects periods keep their
  old rules (`tools/test-model.js` pins that, and a random-tree comparison with the previous model gave no difference).
- `status: done` makes a project done. A finished project still shows its open milestones (calendar, .ics, reminders).
- **Health** (`M.projectHealth`): time gone against work done, `ok` / `watch` (10 points behind, or a missed milestone) /
  `late` (25 points behind, or slipped); shown in the inspector. `M.projectLabel`: "12 d left", "3 d late", "starts in 2 mo".
- **Where it shows:** map card (accent frame, logo, label, urgency colour); calendar: a thin strip per project beside the
  DTU strip, milestones ◆ and deliverables ▣ always drawn (reference in front, e.g. "D1.1"); `.ics`: the project span and
  the milestones/deliverables (plain steps only with the Steps option); reminders: project end when it nears or slipped.
- **Editions:** projects copy with the edition (decision 2026-12-05). The new-edition review lists projects that are
  over: finished ones unticked (left behind), unfinished ones ticked. "Make main category" names the project data it loses.
- **Charts view** ("Gantt" in the top bar, Ctrl+7). The picture is an SVG **string** made by pure `shared/chart.js` from the rows of
  `shared/project.js` `schedule()`; `renderer/gantt.js` shows it, edits on top of it, and exports the very same string (no CSS variables:
  every colour is inside the SVG, so PNG / SVG / PDF / clipboard are identical to the screen).
  - **Types:** Gantt (bars, summary brackets, links) · Swimlanes (a lane per work package, blocks packed into sub-rows, milestones on
    the lane) · Milestones (one line, flags + staggered labels) · Month grid (columns = months, optional M1…Mn) · Task list (dates,
    length, progress, status chip, "after").
  - **Styles:** DTU, Ocean, Pastel, Black & white (hatching instead of colour, for print), Dark. A style is a plain object in `STYLES`.
  - **Editing:** drag a bar to move, pull an end to resize, drag across an empty row to give a task dates, drag a milestone to move it,
    double-click a row to add a milestone (Shift: deliverable), Alt+←/→ nudges the selected task (Shift: a week), drag from a bar's dot to
    another bar to link, click an arrow + Delete to unlink. Every edit is one undo step. `P.drag()` / `P.withLink()` decide what is allowed.
  - **Building in the chart** (after 0.5.0): the first level of a project are its **blocks** (work packages, themes, phases, aims,
    objectives — `project.blocks`, default work packages), tasks sit inside. Toolbar + block / + Task / ◆ Milestone / ▣ Deliverable /
    Edit…; an **edit card** (`.gedit`, kept across redraws, outside the chart SVG) edits name and dates of a row or a milestone's name,
    ref., kind, date and done. Defaults: blocks WP<n>, tasks T<wp>.<i> with 30 days after the previous task, milestones M<n>,
    deliverables D<wp>.<i>. Keys: Enter/F2 edit, Tab/Insert add a task; a click outside the card saves it. The toolbar is only
    replaced when its HTML changed, so a click on it survives the redraw that a save triggers.
    Blocks = first-level **subcategories** of the project (loose tasks there are not blocks). A click outside the card closes it at
    once and writes the change after that click has landed (a redraw before would swallow it); only changed fields are written.
    `setup()` builds blocks + tasks (+ end deliverable / milestone) in one tx; `addTasks()` splits what is left of a block's period;
    chart.js `o.addRows` draws the "+ Add task" / "+ Add <block>" lanes (`.gadd`, interactive only). Right-click: `rowMenu()`,
    `OTT.showMenu(x, y, items)`.
  - **Dependencies:** `after: [ids]` on a node = "cannot start before these have ended" (finish → start). Drawn as arrows; **red when the
    dates conflict; nothing moves by itself.** Cycles are refused (`P.wouldCycle`); `validate()` drops ids that no longer exist; older
    builds strip the field (install 0.5.0 first). Also editable in the inspector (section "After").
  - **Export:** PNG (2× scale), SVG, PDF page (A4/A3 landscape, through the calendar's PDF route), copy image; width presets for slides/poster;
    optional title block (funder, grant no., dates, logo) and legend. Gantt/swimlane are squeezed to the chosen width (`fitWidth`).
  - Choices (type, style, zoom, links, compact) are kept in the UI state.
- **Quiet projects:** status *done* and *on hold* mute everything inside (no urgency, nothing overdue, no reminders; a done
  project still lists its open milestones); *planned* does nothing until its start nears.
- **New edition:** a task ticked by hand inside a project that is left behind moves up to where the project was.
- Not yet: project switcher / calendar filter, one-page PDF, partners and roles, dependencies, templates
  carrying the project block (structure templates still store titles only), phone view (the phone's own copy of
  `model.js` needs a DEX publish to learn the new rules).
- Tests: `node tools/test-model.js`, `node tools/test-ics.js`, `node tools/test-projects-ui.js` (needs Playwright).

## Added 2026-11-26 — calendar file and phone app
- **Calendar file** (`main/ics.js`): `<data>/calendar/DTU Planner.ics` is rewritten a few seconds after a change
  (only when its content changed) from the edition open on this PC: own deadlines (all-day, "(deadline)"),
  periods (start–end), open timeline steps; UIDs = node id (+ step id), TRANSP:TRANSPARENT so Outlook shows them as
  free. Settings › Calendar file: on/off, categories left out (`settings.ics.skip`), steps, finished tasks, and the
  Dropbox link → subscription links (https …dl=1 for Outlook, webcal:// for iPhone/Mac).
- **Phone app** (`phone/`, served from DEX at tools/dtu-planner/phone/): a web page (home-screen app) that logs in
  to Dropbox with PKCE, **app-folder access only** (Dropbox › Apps › DTU Planner). `main/phonesync.js`:
  - the PC writes `tree/{edition,settings,people,info}.json` there (the edition open on this PC; only changed
    files). Folder = Settings › Phone app, else detected under `<Dropbox>/Apps/DTU Planner*`; test mode only
    with `--phone-dir`.
  - the phone **never writes the tree**. Each change is one file `requests/<id>.json` (+ `<id>.jpg/.m4a`):
    `stage` (progress, with the stage it saw), `step` (timeline step done/undone), `node` (suggested task with
    optional deadline + notes, under a node or under another suggestion via `parentReq`), `capture` (note,
    photo, voice; optional `about` task). The PC sanitises every field, ignores anything else, and waits for the
    media file before showing a capture.
  - PC: bar "From your phone: …" (Review now / Later), toolbar badge, review window (`renderer/phone.js`):
    approve / reject per item, Approve all, edit title/deadline/place of suggestions, captures → attach to task
    (file copied into `files/`, caption into the notes) / new task / info note / dismiss. Approving is a normal
    undoable transaction. Handled requests move to `requests/done/` with `result` {status, nodeId, at, machine};
    deleted after 30 days. The phone reads done/ to show "approved / rejected / dismissed".
  - phone: Due, Tree, People, Sent tabs, search, + (note / photo shrunk to ≤2200 px JPEG / voice via
    MediaRecorder); pending items are drawn over the tree (dashed). Unsent items wait in IndexedDB; "Take back"
    deletes a request the PC has not handled yet. Offline: service worker + last tree copy in localStorage.
  - test without Dropbox: `node tools/phone-dev-server.js <folder>` → http://127.0.0.1:18790/?dev=1.
  - Due tab: **Now** (overdue / 7 days / urgent & critical / coming up) · **Ahead** (everything dated in 2 weeks /
    month / 3 months, by week, urgency colours, + "marked urgent, no date") · **Calendar** (the PC layout: a column
    per month, a row per day, periods as bars, ⚑ deadlines, dashed steps, lanes side by side, Danish names,
    holidays, week numbers, DTU strip; 2 columns portrait / 6 landscape with the top bar hidden; zoom by pinch or
    −/+ scales rows and columns; at zoom 1 one extra month is drawn off screen on each side so a sideways swipe
    slides one month; tap an item = task page, tap a day = list).
  - Dropbox creates Apps\DTU Planner only on the app's first *write*: the phone writes `phone.json` when it sees
    no tree. The PC must run the Dropbox client with **Apps** included in selective sync. The waiting screen shows
    version, current step and what the phone sees in its folder — ask for a screenshot when it does not connect.
  - Every phone change: bump `VERSION` in phone.js and the cache name in sw.js, so phones load the new copy.

## Added 2026-11-25 — main categories arranged by the user (optional)
- Settings › Map layout: **Balanced automatically** (default, as before) / **Arranged by me**.
  `settings.mapLayout = {mode: 'auto'|'manual', sides: {catKey: {side: 'R'|'L'|'T'|'B', order}}}` — in settings, so
  every edition and both PCs share it; switching back to automatic keeps `sides` for later; "Forget my arrangement"
  clears them.
- Only the root's children (main categories) are placed; everything inside a branch keeps the automatic layout, and
  drag on subcategories/tasks still means move/reorder. Dragging a category only does something in manual mode (in
  auto mode a one-time hint points to the setting). The side follows the pointer's direction from the title; the place
  its position among that side's categories; the drag label says e.g. "Talks → above the title, place 2".
- Layout (`map.js` layout/arrangement): right/left stacks as before; above/below = a level row of branches (each still
  growing to the right), centred, moved clear of the stacks where it reaches over them, so nothing overlaps.
  Categories not placed yet keep their automatic side (switching on changes nothing until you drag). Edges to the
  rows are org-chart style: up/down out of the title, along the free lane next to the row, into the category.
  Tree view, focus and spotlight use the automatic layout.

## Added 2026-11-25 — backup export / import, to-dos under timeline steps
- **Export backup…** (edition menu, Settings › Data, History): one plain JSON file
  `{type:'onetodotree-backup', format, created, machine, app, version, settings, people, editions:{id:edition}, templates, notes}`
  (`store.buildBackup`; an unreadable edition is replaced by its newest journal/snapshot backup and noted). Attachment
  files are not included, only their links. Default folder Documents, then the last one used (`config.exportDir`).
- **Import backup…** reads such a file, or a single edition (`.json`, or a journal/snapshot `.json.gz`). Dialog lists
  each edition (new / replaces the current one, with counts and dates), people, settings, templates as ticks.
  `store.applyImport` first writes `backups/before-import-<stamp>.json` (importing it undoes the import), then saves
  with journal entries. The renderer stops saving (`S.importing`) and reloads the window; a toast reports the result.
- **Timeline to-dos**: `step.todos = [{id, text, done}]`. In the add box a date line followed by `- …` lines
  (`M.parseSteps`, `M.parseTodo`: dash/bullet + space; `-14 …` without space is still a date) makes a step with to-dos;
  a date line without title for a date that already has a step adds to it; `- …` lines with no date line go under the
  next open step (`OTT.attachStep`). Enter after a lone date or a to-do starts the next `- ` line, Enter on an empty
  `- ` (or Ctrl+Enter) adds. Ticking the last to-do marks the step done, unticking reopens it; ticking the step ticks
  all. Shown in the inspector (editable), the pinned map list and the pop-up; `M.stepTitle` names untitled steps
  after their first open to-do (calendar, reminders, phone PDF).

## Added 2026-11-25 — multiple selection
- `S.multi` (2+ ids) next to `S.sel` (the current item: inspector, keys). Map/tree: Shift or Ctrl+click toggles an
  item; outline/side panel: Shift = range in visible order (from `S.multiAnchor`), Ctrl = toggle. Categories/root
  are never part of it. Plain click clears; pressing on a selected item keeps the selection so it can be dragged.
- Commands use `OTT.topIds` (items inside another selected item travel with it, tree order). Ctrl+C/X copy/cut all
  (one clip with several roots), Ctrl+V pastes them into the clicked target and leaves the pasted items selected;
  drag moves all (`C.moveMany`, one undo step), Ctrl held at the drop copies (`C.copyTo`); Del = `C.removeMany`
  (one undo step, one Trash entry per branch). Right-click inside the selection: Move to… / Copy to… (next click
  is the target, `S.pickTo`), Cut, Copy, Delete N, Clear. Outline crit/urg dots on a selected row rate all selected
  tasks. Status bar chip "N selected" (✕ clears); Esc clears.

## Added 2026-11-25 — information notes, past-item review, Edit category, generic package
- **Information note** (`kind: 'info'`): title + text (`notes`) with auto-linked URLs + attached links/files +
  relations. No progress/date/rating/timeline: derive gives progress null (ignored in roll-ups), not a
  leaf (not in matrix/status counts), skipped by calendar/dueItems. Map: pale blue square card, blue
  italic "i" (hover = text pop-up with live links), italic title, link-count badge. Cannot hold
  children (addChild/move/paste refuse). Right-click: Add information note / Make information note
  (leaf tasks) / Make task. Carried into new editions like tasks.
- **New edition** defaults to *Copy everything*. Items with an own date that has passed (deadline gone,
  period ended; done ones only if "leave out finished" is off) are listed one by one: unfinished
  deadlines ticked (carry over), ended periods/finished unticked. `makeEdition({exclude})`.
- **Edit category…** (category right-click + category panel) opens Settings at that row.
- **Generic package**: `tools\build-exe.ps1 -Flavor generic` puts `tools\flavors\generic.json` in the app
  as `flavor.json`; main calls `M.setStartCategories` → a NEW data folder starts with Topic 1–4 +
  People (Colleagues/Partners/Other). Existing data folders are untouched. Output
  `OneTodoTree-<ver>-generic-portable.exe` / `-generic-setup.exe`.

## Added 2026-11-25 — periods + Calendar view
- **Period** = `deadline` (start) + `end`. One date = deadline. A period ramps urgency towards its START,
  is `now` while it runs (urgency 2), and is never overdue; after it ends it shows "ended" and the
  inspector offers "Mark done". Reminders: "starts in N days" / "happening now". `n.color` overrides
  the category colour on the calendar only. Date fields are typed DD/MM/YY (+ calendar button);
  in the end field "+4"/"fri" count from the start. Moving the start keeps the period length.
- **Calendar view** (Ctrl+5, renderer/calendar.js): one column per month, 31 day rows, Danish day
  letters + month names, ISO week numbers on Mondays, weekends grey, `M.dkDays(y)` holidays (red),
  customary days off (light red), special days (grey text). DTU periods (`settings.semesters`, seeded
  from student.dtu.dk 2026/27, editable in Settings) as a strip at the column's right edge.
  Items: periods = solid bars, deadlines = ⚑ pills, timeline steps = dashed pills; overlapping items
  share the width per cluster; bars crossing months continue. Click = status card (stages, facts,
  Show in tree, step done, Details); double-click = show in tree; drag over days = new period,
  double-click a day = new deadline (asks title + category, remembers it). Toolbar: ◀ Today ▶,
  months 1–24, presets (academic/calendar year), Steps / Done / DTU toggles, category chips.
- **Print / PDF**: the same percent-based markup in a light self-contained page → `cal:pdf` →
  printToPDF one landscape page (A3/A4) → `<data>/calendar/…pdf`, opened for printing.

## Added 2026-11-25 — timelines (dated steps towards a deadline)
- `node.timeline = [{id, title, date, done}]` (kept date-sorted), `node.tlPin` = shown open on the map.
- Inspector › Timeline: rows (tick, date, title, remove), today marker, deadline row; quick-add line
  parsed by `M.parseStep` (1 Dec · 1/12 · ISO · -14 / 2w before = from deadline · +7 / in 2 weeks ·
  weekday · today/tomorrow · "deadline …"), date at start or end, several pasted lines at once, live
  preview; "Copy steps from…" shifts dates by the deadline difference and reopens them.
- Map: badge `done/n` (red = missed step, amber = next step ≤ 3 days); hover = pop-up list with ticks +
  Pin/Edit; click on the map badge toggles the pinned list inside the card (title row keeps its height
  `g.hh`, edges attach to it). Outline rows get the same badge/pop-up.
- Urgency: a missed open step → 3, next step within FINAL_DAYS → 2 (`d.stepRamp`). `dueItems` adds step
  items (`step` id; ≤ 7 days or missed) → toasts, morning summary, phone PDF.

## Added 2026-11-24 (same day, after first use)
- **Node colours** (Settings › Node colours, `settings.nodeColors`: `classic` | `frame`). `frame`: criticality
  = frame colour + thickness (blue 1.7 / violet 2.7 / near-black 3.8 px; light versions in dark theme),
  urgency = fill (pale yellow / orange / soft red), unrated = white card (dark card in dark theme).
  Uses the effective (inherited, deadline-ramped) values; done tasks get no urgency fill. Body class `cs-frame`.
- **Subcategories** (`kind: 'group'` outside People): right-click › Make subcategory / Make task / Add
  subcategory; allowed directly under a category or subcategory; nest freely; can carry deadline/crit
  that tasks inherit. People groups can have subgroups (children of any People group are persons).
- **Delete category** in Settings: its branches in the current edition go to Trash; settings keeps it as
  `archived` so older editions still show it; Restore brings it back. People cannot be deleted.
- **Structure templates** (`templates/<name>.json`, subcategory trees per category key, no tasks):
  edition menu › Save structure as template…; New edition › From scratch › Structure = current
  subcategories / a template / only categories. Replaced/deleted templates kept in `.replaced`/`.deleted`.
- **Hover pop-up** on 📎 / 📝 badges (map, outline, side panel, matrix): Open / Show in Explorer /
  notes preview; click pins it; Ctrl+O opens the selected task's attachment.
- **Large trees**: Spotlight, side panel (own folding), collapse all but this, levels Alt+1–4.
- Esc on a *new* item keeps typed text (only empty new items are discarded).

## Notifications
- Toasts from the tray app when an item steps up in urgency or becomes overdue (once each).
- Morning summary via Task Scheduler (`--morning`), works when the app is closed.
