# DTU Planner — changes waiting for the next release

Small changes go into the source here (the laptop runs the source, so it gets them at once) and are listed
below. They reach installed copies (stationary PC, other users) only with the next release. Release when the list is
worth it — not for every change. Steps: README.md → "Build and release". After releasing, move the list
under its version in "Released" and start an empty one.

The phone app is a web page on DEX, not part of the desktop release: `tools\publish-dex.ps1 <dex> -PhoneOnly`
updates it for everyone at once.

Last release: **0.4.0** (2026-12-01).

## Waiting (next: 0.5.0)

Groundwork for project nodes (no visible change yet):
- **View registry** (`OTT.registerView` in `renderer/app.js`): the top-bar buttons, Ctrl+1…9, which view container is
  shown and where focus goes now come from one list. A new view = one `registerView` call + its container div.
  Behaviour of the six existing views is unchanged (checked with a headless smoke test).
- **Project dates** (`shared/model.js`): a subcategory with a `project` block {start, end, …} passes the project END on to
  its tasks as their deadline (or an earlier date set above it or on it). A project's own dates are not kept in
  `deadline`/`end`, because a period hands its START down to its subtasks and they would all look overdue.
  `M.isProject`, `M.projectEnd`, `M.isDate`; `validate()` drops a project date that is not a real date, or an end
  before the start. Not yet shown anywhere: the project end creates no reminder or calendar entry (step 1).
- **Timeline steps keep `type` (`milestone` | `deliverable`) and `ref` (e.g. "D1.2")** when an edition is loaded;
  `validate()` used to strip any step field it did not know. Not yet used by the screens.
- `tools/test-model.js`: dependency-free checks of the above (`node tools/test-model.js`).
- Known, left alone: an ordinary task with a period (start–end) still hands its start date to its subtasks. And
  "Copy steps from…" rebuilds steps from title/date/to-dos only, so it drops `type`/`ref`.

## Planned for 0.6.0 (on the same branch, after 0.5.0 is installed everywhere)

**Project nodes** — see DESIGN.md "Added 2026-12-05 — projects". Install 0.5.0 on every PC first: older builds strip the
new step fields (`type`, `ref`) when they load and save a file.
- Right-click / inspector › **Make project**: dates, status, funder, grant no., web page, logo; health line; tasks inside inherit the project end.
- Timeline steps in a project can be a **milestone ◆** or **deliverable ▣** with a reference (D1.2).
- **Charts** view for one project: Gantt, swimlanes, milestone timeline, month grid and task list, in five styles; edit by dragging, link tasks (arrows), export as PNG / SVG / PDF / clipboard. New field `after` (dependencies): install 0.5.0 everywhere first.
- Done / on-hold projects are quiet inside; planned ones wait for their start.
- Calendar: project strips and milestones; Outlook file: project span and milestones; reminders: project end, slipped work spans.
- Work spans (start–end) inside a project ramp towards their end and turn overdue when they end unfinished.
- New edition: finished projects are offered for leaving behind.
- Publish the phone page too (`tools\publish-dex.ps1 <dex> -PhoneOnly`), so its copy of `model.js` knows the rules.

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
