# MindPlanner (was DTU Planner) — changes waiting for the next release

Small changes go into the source here (the laptop runs the source, so it gets them at once) and are listed
below. They reach installed copies (stationary PC, other users) only with the next release. Release when the list is
worth it — not for every change. Steps: README.md → "Build and release". After releasing, move the list
under its version in "Released" and start an empty one.

The phone app is a web page on DEX, not part of the desktop release: `tools\publish-dex.ps1 <dex> -PhoneOnly`
updates it for everyone at once.

Last release: **0.5.0** (2026-12-06, tag `dtu-planner-v0.5.0`, built by the workflow's *publish* button). Still open from its steps: install on every PC, and the phone page (step 4 below).

## Waiting (next: 0.6.0)

- **Renamed to MindPlanner** (2026-12-28; DESIGN.md › "Renamed 2026-12-28"). Installed DTU Planner copies update into
  MindPlanner by themselves: same app id and update channel. Settings move once to `%APPDATA%\MindPlanner`; autostart
  and the morning task are written again under the new program. The calendar file, the phone PDF and the Dropbox app
  folder keep the name *DTU Planner*, so Outlook/iPhone subscriptions and the phone app keep working.
  - **Before tagging:** on one PC, install DTU Planner 0.5.0, then build this version (`tools\build-exe.ps1`) and run its
    installer over it. Check: it starts with your plan and settings; Start menu says MindPlanner; autostart and the
    morning summary still work (Settings shows them on); the calendar file is still `calendar\DTU Planner.ics`;
    the phone still connects. Then set `version` to 0.6.0.
  - **Laptop source:** this change was made in the DEX copy (branch `claude/mindplanner-rename`). Copy
    `tools/dtu-planner/app` back into the laptop source folder before the next `publish-dex.ps1`, which would
    otherwise overwrite it.
  - **Phone page 1.9** (title MindPlanner, nothing else): publish with `-PhoneOnly` after the desktop release. A phone
    that already has the app on its home screen keeps the old icon name until it is added again.
  - Next: several trees (one main monthly tree + separate trees with or without editions; categories per tree).


- **Build the project in the chart** (Charts view, Gantt and the other types):
  - Toolbar **+ WP** (adds a work package to the project, named WP<n> and opened for its name), **+ Task** (in the selected work
    package, after the selected task, 30 days from the end of the one before, kept inside the project; named T<wp>.<n>),
    **◆ Milestone** / **▣ Deliverable** (on the selected row, at its end; numbered M<n> and D<wp>.<n>), **Edit…** (also Enter or
    double-click a bar or a name).
  - **Edit card**: name, start and end (DD/MM/YY, 1 Dec, +30 from the start; only an end = a deadline; a work package left empty
    spans its tasks), add a task / milestone / deliverable here, delete. Click a milestone or deliverable for its card: name, ref.,
    kind, date, done, remove. Enter or a click outside saves, Esc cancels; every save is one undo step.
  - The first level of a project is generic: double-click the project row and pick what it is called — **Work packages, Themes,
    Phases, Aims, Objectives** (stored as `project.blocks`; 0.5.0 keeps the field).
  - **Set up…** (toolbar, or right-click the project row): how many work packages, how many tasks in each, side by side or one
    after another (or no dates yet), optionally a deliverable / milestone at the end of each; asks for the length when the project has
    no end. One Ctrl+Z takes it all back.
  - **Add lanes, like tracks in a DAW**: every work package ends with a “+ Add task” line and the chart with “+ Add work package”
    (on screen only, never in an export).
  - **Right-click a row**: on a work package *Add task*, *Add tasks… (how many?)* (they share the rest of its period), milestone,
    deliverable, rename/dates, add a work package after it, delete; *All commands…* opens the usual menu.
  - **Work packages are optional**: a project can be plain tasks and subtasks. “+ Add task” at the end of the chart adds a task
    directly in the project; **Tab** (or Ins) adds inside the selected row, as in the map — a task in a work package, a subtask under
    a task (within its dates); right-click a task for *Add subtask* / *Add subtasks… (how many?)*.
  - Only subcategories directly in the project count as blocks; loose tasks there stay tasks (new ones go next to them). Numbers
    continue from the highest T3.n / D3.n / Mn already there.
  - The chart now fills the window height (it used to stop below the last row).

## Release 0.5.0: steps

The source already is on DEX `main` (`tools/dtu-planner/app`), and `package.json` says 0.5.0.
1. **Back up** the data folder on the PC you test on (Settings › Data › Export backup…), and try the laptop build once: `powershell -File tools\build-exe.ps1`, install, open Gantt (Ctrl+7).
2. **Tag**: `git tag dtu-planner-v0.5.0 origin/main` then `git push origin dtu-planner-v0.5.0`. The workflow *DTU Planner release* builds the installer and portable exe, publishes release `dtu-planner-v0.5.0` and refreshes `latest.json`, from which installed copies update themselves.
3. **Install 0.5.0 on every PC** before anyone uses projects: older builds strip the new fields (`after`, step `type`/`ref`) when they open and save a plan.
4. **Phone page** (optional, after step 3): `tools\publish-dex.ps1 <dex checkout> -PhoneOnly`, commit, push to `main`. It copies `shared/model.js` to `phone/model.js` so the phone knows the project rules. Check the phone afterwards (Due › Calendar).
5. Then move the 0.5.0 text below out of "prepared" and set "Last release" to the date of the tag.

## Phone app status

- Live and working on Peter's iPhone since 2026-11-26 (Dropbox app "DTU Planner", key in `phone/phone.js`).
  Phone page now **1.7** on DEX (published separately with `-PhoneOnly`, no desktop release needed):
  1.1 Due › Ahead (dated items by week, coloured by urgency) · 1.2–1.4 diagnostics on the waiting/loading screen
  (version, step, app-folder contents, errors with time limits) · 1.5–1.6 Due › Calendar as month columns like the
  PC (2 portrait / 6 landscape, pinch or −/+ zoom, tap day / item) · 1.7 swipe one month with animation (zoom 1).
  Not yet checked on the real phone: pinch feel, rotation, swipe feel.
- Setup lessons, for the page text and for the stationary PC: the Dropbox **desktop app must be running**, and
  if the PC uses **selective sync**, tick **Apps** (Dropbox › Preferences › Sync › Selective sync) — otherwise
  Dropbox\Apps\DTU Planner never reaches the PC and the phone waits for ever. Log in on the phone only after all
  three permissions are saved at Dropbox (else log out and in again).

## Ideas, not started

- **Appearance window** (Peter, 2026-11-26): System / Light / Dark, overall contrast, shadow strength, square vs
  round boxes. Colours and the main shadow are already CSS variables; corners are ~100 fixed radii in styles.css plus
  the map's SVG `rx` values, so those need turning into one variable first. Estimate: a few hours incl. testing.
- **Outlook level 2**: show Outlook meetings in the DTU Planner calendar from a published Outlook ICS link, if DTU
  allows publishing (Outlook on the web › Settings › Calendar › Shared calendars › Publish a calendar).
- **Outlook level 3**: two-way via Microsoft Graph — needs DTU IT app approval. Not now.
- Phone: transcribe voice memos on the PC (whisper.cpp, as planned for Second Opinion); show pending suggestions as
  faint "ghost" nodes in the desktop map.
- The phone PDF uses the newest edition; the calendar file and the phone app use the edition open on the PC. Make the
  PDF follow the open edition too?

## Released

### 0.5.0 — 2026-12-06
**Project nodes.** A project is a subcategory with start, end, status, funder, grant number, web page and logo. See DESIGN.md "Added 2026-12-05 — projects".
- Right-click / details › **Make project**; **Not a project** undoes it. Health line (time gone against work done); label on the map card.
- Tasks inside a project inherit the project end as their deadline (or an earlier date). A work span (start–end) inside a project ramps towards its end and turns overdue if it ends unfinished. Done and on-hold projects are quiet inside; planned ones wait for their start.
- Timeline steps in a project can be a **milestone ◆** or **deliverable ▣** with a reference (D1.2). Calendar: project strips and milestones. Outlook file: project span, milestones, deliverables. Reminders: project end, slipped work, missed milestones.
- New edition: finished projects are offered for leaving behind; tasks you tick by hand inside one move up.
- **Charts** view (top bar "Gantt", Ctrl+7) for one project: Gantt, swimlanes, milestone timeline, month grid, task list; five styles (DTU, Ocean, Pastel, Black & white, Dark). Edit by dragging bars, drawing dates across an empty row, dragging milestones, Alt+←/→. **Links** between tasks (finish → start, red when the dates conflict; drag from a bar's dot, or "After" in the details). Export as PNG, SVG, PDF page or to the clipboard.
- Under the hood: view registry (`OTT.registerView`), `shared/project.js` (rows, drag, links; pure), `shared/chart.js` (SVG; pure), new node field `after`, step fields `type`/`ref`; tests `node tools/test-model.js`, `test-ics.js`, `test-schedule.js`, `test-chart.js`, `test-projects-ui.js` (needs Playwright).
- Top bar: on windows narrower than about 1450 px the view buttons show only their icons (names in the tooltip), and the search box narrows first, so the 7th button (Gantt) never pushes Theme/Help under the window buttons.
- **Install on every PC before using projects** (older builds drop `after`, `type`, `ref`). Going back to 0.4.0 after the Gantt view was open shows an empty window once (0.4.0 does not know that view): click Map.
- Known: calendar project strips shift sideways between months and crowd the day events when there are many projects; they cannot be clicked. A project dragged or pasted under a task or into People stays a project. "Make main category" only warns afterwards. Ordinary periods outside projects still hand their start date to subtasks. Ctrl+digit view shortcuts do not work on AZERTY keyboards.

### 0.4.0 — 2026-12-01
- **Help has tabs**: the **?** button opens *Keys & gestures* and *Several PCs & your phone*. The second tab is a guide to
  using one plan on several PCs with **OneDrive** (DTU account) or Dropbox, and on the phone (PDF to read; phone app via
  Dropbox, which works even when the plan itself is in OneDrive). It says where this PC keeps the plan and whether
  OneDrive or Dropbox syncs it. Settings › Data has a button that opens it. The same guide is on the DEX page
  (section "Several PCs and your phone", `#sharing`) — keep the two in step.
- **Use another data folder… now moves the plan**: when the folder you pick holds no plan, it offers *Copy my plan there*
  (copies everything except locks, checks every file arrived with its size and that the editions match, then
  restarts; the old folder is left untouched) or *Start empty there*. When the folder already holds a plan (another
  PC set it up), it says how many editions it holds and offers *Use this plan*. A folder inside the current one, or
  containing it, is refused. Test switches: `--pick-dir <dir>` and `--answer <n>` (test mode only).
- **OneDrive conflict copies are recognised**: OneDrive keeps a losing version as `2026-12-<PC name>.json`. Such files
  (an existing edition + a PC name that used the folder, from the lock files or this PC) are no longer listed as
  editions; the start-up warning names them, now worded for OneDrive or Dropbox.

### 0.3.0 — 2026-11-30
- 2026-11-30 — **Sticky notes view** (Notes button, **Ctrl+6**; `renderer/notes.js`): what to do next as sticky notes
  pinned on a cork board. Open tasks without subtasks, late tasks first (most days late first), then by criticality + urgency (a deadline lifts urgency),
  then nearest deadline, then criticality. Note colour = that priority (red = critical and urgent, orange, yellow,
  green, blue, off-white = not rated; legend with counts on top); pin colour = category. Large handwriting-style title
  (Segoe Print) and the date in bold with "tomorrow / in 3 days / 3 days late". Top 12 / 24 / 48 / All (remembered),
  the same category chips as the matrix, focus respected. Click = select, double-click = show in map, right-click =
  menu, arrow keys move between notes. Checked in test mode on a copy of the real data, light and dark.

- 2026-11-27 — **People under people** (a group leader's own people: Section › Tim › Kristian). Right-click a task in
  People that sits directly under a group or a person › **Make person** (also a button in the side panel), or
  right-click a person › **Make the N tasks below people** (only offered when 2 or more could convert) and
  **Add person under …**. Converted people enter the people list (owner/stakeholder pickers, People dialog); an
  existing list entry with the same name that has no node in this edition is reused. Their own tasks stay tasks.
  One Undo reverses a bulk conversion. Back the other way: right-click a person who sits under a person ›
  **Make task (not a person)**, or on the person above › **Make the N people below tasks** (the name stays in the
  people list, since people are shared by all editions). People dialog: group shown as "Section › Tim", own-task counts stop at the
  people below. New editions carry them over as persons. Tab under a person still adds a task.
  **Phone app**: People page lists the people under a person, indented; open counts no longer count people as
  tasks — phone page **1.8, published 2026-11-27** (DEX 63b6eae), no desktop release needed for that part.

- 2026-11-27 — The status-bar chips (**overdue**, **due ≤ 7 days**, **urgent & critical**) now **toggle**: a second
  click on a highlighted chip shows all tasks again (Esc still works too). The active chip is outlined with a ×.
  Typing a search ends the chip highlight. Before, a second click only selected the first task again.

- 2026-11-26 — Tasks whose attachments are all folders show a **folder symbol** instead of the paper clip
  (map, outline, matrix, pop-up). Folder attachments also get the folder symbol and the "folder" tag in the lists.
- 2026-11-26 — **Ins** adds a subtask / subcategory, the same as **Tab** (also while typing a name). Shown in the
  shortcut list and the right-click menu.
- 2026-11-26 — **Calendar file for Outlook / iPhone**: `calendar\DTU Planner.ics` in the data folder, rewritten a few
  seconds after each change (deadlines, periods, open timeline steps of the open edition). Settings › Calendar file:
  categories to leave out, steps, finished tasks, and the Dropbox link → links to subscribe in Outlook and on the iPhone.
- 2026-11-26 — **Phone app link**: the PC keeps a copy of the open edition in Dropbox › Apps › DTU Planner for the
  phone app, and shows what the phone sends ("From your phone: …" bar, toolbar badge, review window): progress,
  ticked timeline steps, suggested tasks with optional deadlines (also below other suggestions), notes, photos and
  voice memos. Nothing goes into the tree before it is approved; approving can be undone. Settings › Phone app.

### 0.2.0 — 2026-11-26
First release as DTU Planner on DEX (was One Todo Tree): installer + portable exe, self-update, settings moved over
from One Todo Tree.
