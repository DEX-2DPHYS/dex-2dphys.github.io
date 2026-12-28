/* MindPlanner (DTU Planner until 2026-12-28, One Todo Tree until 2026-11-25) — Electron main process. */
'use strict';
const { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage, shell, dialog, globalShortcut, Notification, nativeTheme, screen, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { execFile } = require('child_process');
const M = require('../shared/model.js');
const { Store, atomicWrite, monthTitle } = require('./store.js');
const phone = require('./phone.js');
const ics = require('./ics.js');
const { PhoneSync, detectPhoneDir } = require('./phonesync.js');
// the phone app (web page); Dropbox sends the phone back here after login
const PHONE_PAGE = 'https://dex-2dphys.github.io/tools/dtu-planner/phone/';

// packaged flavour (e.g. the generic build): product name, app id, starting categories
let FLAVOR = null;
try { FLAVOR = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'flavor.json'), 'utf8')); } catch (_) { /* normal build: no flavour file */ }
const NAME = (FLAVOR && FLAVOR.productName) || 'MindPlanner';
M.setAppName(NAME);
// files and folders that other programs or the phone know by name keep the old name (calendar file, phone PDF,
// Dropbox app folder: the Dropbox app is registered as "DTU Planner")
const FILE_NAME = (FLAVOR && (FLAVOR.fileName || FLAVOR.productName)) || 'DTU Planner';
M.setFileName(FILE_NAME);
if (FLAVOR && FLAVOR.categories) M.setStartCategories(FLAVOR.categories);
app.setName(NAME);
const APP_ID = (FLAVOR && FLAVOR.appId) || 'dk.dtu.dtuplanner';
// earlier names, newest first: the settings, autostart and morning task of the newest one found are moved over once.
// DTU Planner shares the app id (so installed copies update into MindPlanner); One Todo Tree had its own.
const LEGACY = [
  { name: 'DTU Planner', appId: 'dk.dtu.dtuplanner' },     // until 2026-12-28
  { name: 'One Todo Tree', appId: 'dk.dtu.onetodotree' },  // until 2026-11-25
].filter(l => l.name !== NAME && !(FLAVOR && FLAVOR.productName));   // a flavour with its own name never takes over these
// installed copies look here for new versions (written by the release workflow on the DEX site repo)
const UPDATE_URL = ((i) => (i >= 0 ? process.argv[i + 1] : null))(process.argv.indexOf('--update-url')) || process.env.DTUPLANNER_UPDATE_URL || (FLAVOR && FLAVOR.updateUrl) || 'https://github.com/DEX-2DPHYS/dex-2dphys.github.io/releases/download/dtu-planner/latest.json';
const DOWNLOAD_PAGE = 'https://dex-2dphys.github.io/tools/dtu-planner/';
if (process.platform === 'win32') app.setAppUserModelId(APP_ID);

const argv = process.argv.slice(1);
const flag = (f) => argv.includes(f);
const argVal = (f) => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : null; };
const TEST = flag('--test');              // automated test mode: own data/user dirs, no tray/autostart
if (argVal('--userdata')) app.setPath('userData', path.resolve(argVal('--userdata')));

const ROOT = path.join(__dirname, '..');
const ICON = path.join(ROOT, 'assets', 'icon.png');
const TRAY_ICON = path.join(ROOT, 'assets', 'tray.png');
const ICON_ICO = path.join(ROOT, 'assets', 'icon.ico');

/** Running from source: give our Desktop/Start-menu shortcuts the app id + icon, so the taskbar matches them. */
function tagShortcuts() {
  if (app.isPackaged || process.platform !== 'win32') return;
  // shortcuts made under an earlier name (e.g. "DTU Planner.lnk") start the same source folder, so they are tagged too
  const places = [];
  for (const nm of [NAME].concat(LEGACY.filter(l => l.appId === APP_ID).map(l => l.name))) places.push(path.join(app.getPath('desktop'), nm + '.lnk'), path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', nm + '.lnk'));
  for (const lnk of places) {
    try {
      if (!fs.existsSync(lnk)) continue;
      const cur = shell.readShortcutLink(lnk);
      if (cur.appUserModelId === APP_ID && cur.icon === ICON_ICO) continue;
      shell.writeShortcutLink(lnk, 'update', { appUserModelId: APP_ID, icon: ICON_ICO, iconIndex: 0 });
      log('tagged shortcut', lnk);
    } catch (e) { log('shortcut tag failed', lnk, e.message); }
  }
}

let win = null, tray = null, store = null, quitting = false;
let config = {};
let currentEditionId = null;
let pdfTimer = null, notifyTimer = null, lockTimer = null, exportTimer = null;
let phoneSync = null, phoneCheck = null;

function log(...a) {
  try { fs.appendFileSync(path.join(app.getPath('userData'), 'log.txt'), new Date().toISOString() + ' ' + a.join(' ') + '\n'); } catch (_) {}
}

// ---------- config ----------
function configFile() { return path.join(app.getPath('userData'), 'config.json'); }
function loadConfig() {
  try { config = JSON.parse(fs.readFileSync(configFile(), 'utf8')); } catch (_) { config = {}; }
  if (argVal('--data')) config.dataDir = path.resolve(argVal('--data'));
}
function saveConfig() { if (!TEST || argVal('--userdata')) atomicWrite(configFile(), JSON.stringify(config, null, 1)); }


function defaultDataDir() {
  const dbx = require('./store.js').detectDropboxRoot(os.homedir());
  const act = dbx && path.join(dbx, 'ACTIVITIES');
  const bases = [act && fs.existsSync(act) ? act : null, dbx, app.getPath('documents')].filter(Boolean);
  for (const b of bases) for (const l of LEGACY) { const old = path.join(b, l.name + ' Data'); if (fs.existsSync(path.join(old, 'editions'))) return old; }
  return path.join(bases[0], NAME + ' Data');
}

async function ensureDataDir() {
  if (!config.dataDir) {
    const def = defaultDataDir();
    const r = await dialog.showMessageBox({
      type: 'question', title: NAME, message: 'Where should ' + NAME + ' keep its data?',
      detail: 'Suggested:\n' + def + '\n\nA synced folder (Dropbox, OneDrive) keeps the tree on all your PCs and adds version history.',
      buttons: ['Use suggested folder', 'Choose another folder…', 'Quit'], defaultId: 0, cancelId: 2,
    });
    if (r.response === 2) { app.exit(0); return false; }
    if (r.response === 1) {
      const p = await dialog.showOpenDialog({ title: 'Data folder for ' + NAME, properties: ['openDirectory', 'createDirectory'] });
      if (p.canceled || !p.filePaths[0]) { app.exit(0); return false; }
      config.dataDir = p.filePaths[0];
    } else config.dataDir = def;
    saveConfig();
  }
  store = new Store(config.dataDir, path.join(app.getPath('userData'), 'mirror'), log);
  store.init();
  phoneSync = new PhoneSync(store, log, phoneDir);
  phoneSync.onDir = () => scheduleExports(500);
  return true;
}

// ---------- one-time move from an earlier name (DTU Planner, One Todo Tree) ----------
/** Settings folder of an earlier name. Test mode: --legacy-userdata <dir> stands in for the newest earlier name. */
function legacyUserData(l) { return (argVal('--legacy-userdata') && l === LEGACY[0]) ? argVal('--legacy-userdata') : path.join(app.getPath('appData'), l.name); }
/** Before loadConfig: copy the old settings (data folder, view, theme, window) if this name has none yet. */
function migrateLegacySettings() {
  if (TEST && !argVal('--legacy-userdata')) return;
  if (fs.existsSync(configFile())) return;
  const legacy = (TEST ? LEGACY.slice(0, 1) : LEGACY).find(l => fs.existsSync(path.join(legacyUserData(l), 'config.json')));
  if (!legacy) return;
  const oldDir = legacyUserData(legacy), newDir = app.getPath('userData');
  try {
    fs.mkdirSync(newDir, { recursive: true });
    for (const f of ['config.json', 'window.json', 'notified.json']) {
      if (fs.existsSync(path.join(oldDir, f))) fs.copyFileSync(path.join(oldDir, f), path.join(newDir, f));
    }
    const c = JSON.parse(fs.readFileSync(configFile(), 'utf8'));
    c.migratedFrom = legacy.name; c.legacyStartupPending = legacy.name;
    atomicWrite(configFile(), JSON.stringify(c, null, 1));
    log('settings moved over from', oldDir);
  } catch (e) { log('settings move failed', e.message); }
}
/** After the data folder is open: replace the old autostart entry and morning task with ones under the new name. */
async function moveLegacyStartup() {
  if (TEST || !config.legacyStartupPending) return;
  const run = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
  const sh = (cmd, args) => new Promise(res => execFile(cmd, args, (err, so) => res(err ? null : String(so))));
  // older configs say only `true`: that was the move from One Todo Tree
  const legacy = LEGACY.find(l => l.name === config.legacyStartupPending) || LEGACY.find(l => l.name === 'One Todo Tree');
  if (!legacy) { delete config.legacyStartupPending; saveConfig(); return; }
  const hadAutostart = (await sh('reg', ['query', run, '/v', legacy.appId])) != null;
  const oldTask = legacy.name + ' morning summary';
  const hadMorning = oldTask !== TASK_NAME && (await sh('schtasks', ['/Query', '/TN', oldTask])) != null;
  // same app id: the entry is ours already, but it starts the old program file, so it is written again (new path)
  if (hadAutostart) { setAutostart(true); if (legacy.appId !== APP_ID) await sh('reg', ['delete', run, '/v', legacy.appId, '/f']); }
  if (hadMorning) { await setMorningTask(true, config.morningTime || '08:00'); await sh('schtasks', ['/Delete', '/TN', oldTask, '/F']); }
  config.autostartDefaulted = true; config.morningDefaulted = true;
  delete config.legacyStartupPending; saveConfig();
  log('startup moved over', 'autostart=' + hadAutostart, 'morning=' + hadMorning);
}

// ---------- self-update (installed copy) ----------
let pendingInstaller = null;
function installedCopy() { return app.isPackaged && !process.env.PORTABLE_EXECUTABLE_FILE; }
function isNewer(a, b) {
  const pa = String(a).split('.').map(n => parseInt(n, 10) || 0), pb = String(b).split('.').map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  return false;
}
async function checkForUpdate() {
  if (pendingInstaller || quitting) return;
  try {
    const { net } = require('electron');
    const r = await net.fetch(UPDATE_URL + '?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) { log('update check', r.status); return; }
    const info = await r.json();
    if (!info || !info.version || !isNewer(info.version, app.getVersion())) return;
    if (!installedCopy() || !info.setup || !info.setup.url) {
      // portable copy: it cannot replace itself, so point to the download page
      if (win && !win.isDestroyed()) win.webContents.send('app:update', { version: info.version, download: info.page || DOWNLOAD_PAGE });
      return;
    }
    const res = await net.fetch(info.setup.url);
    if (!res.ok) { log('update download', res.status); return; }
    const buf = Buffer.from(await res.arrayBuffer());
    const sha = crypto.createHash('sha512').update(buf).digest('base64');
    if (info.setup.sha512 && sha !== info.setup.sha512) { log('update rejected: checksum differs'); return; }
    const exe = path.join(app.getPath('temp'), NAME.replace(/\s+/g, '') + '-' + info.version + '-setup.exe');
    fs.writeFileSync(exe, buf);
    pendingInstaller = { exe, version: info.version };
    log('update ready', info.version);
    if (win && !win.isDestroyed()) win.webContents.send('app:update', { version: info.version });
  } catch (e) { log('update check failed', e.message); }
}

// ---------- window ----------
function boundsFile() { return path.join(app.getPath('userData'), 'window.json'); }
function createWindow(show) {
  let b = { width: 1440, height: 900 };
  try { b = Object.assign(b, JSON.parse(fs.readFileSync(boundsFile(), 'utf8'))); } catch (_) {}
  // keep the window on a visible display
  const visible = screen.getAllDisplays().some(d => b.x == null || (b.x < d.bounds.x + d.bounds.width - 100 && b.x + b.width > d.bounds.x + 100 && b.y >= d.bounds.y - 10 && b.y < d.bounds.y + d.bounds.height - 100));
  if (!visible) { delete b.x; delete b.y; }
  if (TEST) b = { x: -20000, y: 0, width: +(argVal('--w') || 1440), height: +(argVal('--h') || 900) };
  win = new BrowserWindow({
    ...b, minWidth: 900, minHeight: 560, show: false, icon: process.platform === 'win32' && fs.existsSync(ICON_ICO) ? ICON_ICO : ICON,
    title: NAME,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#16181c' : '#f5f6f8',
    titleBarStyle: 'hidden',
    titleBarOverlay: overlayColors(),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: true },
  });
  if (b.maximized) win.maximize();
  if (process.platform === 'win32') {
    // taskbar button: our icon and identity, also when running from source via electron.exe
    try {
      win.setAppDetails({
        appId: APP_ID, appIconPath: ICON_ICO, appIconIndex: 0,
        relaunchCommand: app.isPackaged ? `"${process.execPath}"` : `"${process.execPath}" "${ROOT}"`,
        relaunchDisplayName: NAME,
      });
    } catch (e) { log('setAppDetails', e.message); }
  }
  win.loadFile(path.join(ROOT, 'renderer', 'index.html'));
  win.once('ready-to-show', () => { if (show) { win.show(); win.focus(); } });
  const saveBounds = () => { if (TEST) return; try { if (!win.isMinimized()) atomicWrite(boundsFile(), JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized() })); } catch (_) {} };
  win.on('resize', debounce(saveBounds, 500));
  win.on('move', debounce(saveBounds, 500));
  win.on('close', (e) => {
    if (!quitting && !TEST) { e.preventDefault(); flushRenderer().then(() => win.hide()); }
  });
  win.webContents.setWindowOpenHandler(({ url }) => { safeOpenExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) { e.preventDefault(); safeOpenExternal(url); } });
}

function overlayColors() {
  const dark = nativeTheme.shouldUseDarkColors;
  return { color: dark ? '#1d2025' : '#ffffff', symbolColor: dark ? '#d8dbe0' : '#3a3f47', height: 44 };
}

function showWindow() {
  if (!win) createWindow(true);
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
}

function flushRenderer() {
  return new Promise((resolve) => {
    if (!win || win.isDestroyed()) return resolve();
    const t = setTimeout(resolve, 4000);
    ipcMain.once('app:flushed', () => { clearTimeout(t); resolve(); });
    win.webContents.send('app:flush');
  });
}

// ---------- tray / login / hotkey ----------
function createTray() {
  let img = nativeImage.createFromPath(fs.existsSync(TRAY_ICON) ? TRAY_ICON : ICON);
  if (!img.isEmpty()) img = img.resize({ width: 16, height: 16 });
  tray = new Tray(img);
  tray.setToolTip(NAME);
  tray.on('click', () => { if (win && win.isVisible() && win.isFocused()) win.hide(); else showWindow(); });
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open ' + NAME, click: showWindow },
    { label: 'What is due?', click: () => morningSummary(true) },
    { label: 'Restart', click: restartApp },
    { type: 'separator' },
    { label: 'Quit', click: quit },
  ]));
}

function registerHotkey() {
  const key = config.hotkey || 'Control+Alt+T';
  try {
    globalShortcut.unregisterAll();
    if (!globalShortcut.register(key, () => { if (win && win.isVisible() && win.isFocused()) win.hide(); else showWindow(); })) log('hotkey taken', key);
  } catch (e) { log('hotkey failed', e.message); }
}

function loginArgs() {
  // packaged: exe itself; dev: electron.exe + app folder
  return app.isPackaged ? { path: process.execPath, args: ['--hidden'] } : { path: process.execPath, args: [ROOT, '--hidden'] };
}
function setAutostart(on) {
  const a = loginArgs();
  app.setLoginItemSettings({ openAtLogin: !!on, path: a.path, args: a.args });
}
function getAutostart() { const a = loginArgs(); return app.getLoginItemSettings({ path: a.path, args: a.args }).openAtLogin; }

const TASK_NAME = NAME + ' morning summary';
function setMorningTask(on, time) {
  return new Promise((resolve) => {
    if (!on) { execFile('schtasks', ['/Delete', '/TN', TASK_NAME, '/F'], () => resolve({ ok: true })); return; }
    const exe = process.execPath;
    const tr = app.isPackaged ? `"${exe}" --morning` : `"${exe}" "${ROOT}" --morning`;
    execFile('schtasks', ['/Create', '/SC', 'DAILY', '/TN', TASK_NAME, '/TR', tr, '/ST', time || '08:00', '/F'], (err, so, se) => resolve(err ? { ok: false, error: String(se || err.message) } : { ok: true }));
  });
}
function getMorningTask() {
  return new Promise((resolve) => execFile('schtasks', ['/Query', '/TN', TASK_NAME, '/FO', 'LIST'], (err, so) => {
    if (err) return resolve({ on: false });
    const m = /(Next Run Time|Næste kørselstidspunkt)[^:]*:\s*(.*)/i.exec(so);
    resolve({ on: true, next: m ? m[2].trim() : '' });
  }));
}

// ---------- notifications ----------
function newestEditionId() { const l = store.listEditions(); return l.length ? l[0].id : null; }

function notifyStateFile() { return path.join(app.getPath('userData'), 'notified.json'); }
function checkNotifications(silentSeed) {
  try {
    const id = newestEditionId();
    if (!id) return;
    const ed = JSON.parse(fs.readFileSync(store.edFile(id), 'utf8'));
    M.validate(ed);
    const items = M.dueItems(ed, store.readSettings());
    let state = {};
    try { state = JSON.parse(fs.readFileSync(notifyStateFile(), 'utf8')); } catch (_) { silentSeed = true; }
    const fresh = [];
    const nextState = {};
    for (const it of items) {
      const key = it.id + (it.step ? ':' + it.step : '') + '|' + it.deadline + '|' + (it.overdue ? 'over' : 'u' + it.urg);
      nextState[key] = state[key] || new Date().toISOString();
      if (!state[key]) fresh.push(it);
    }
    atomicWrite(notifyStateFile(), JSON.stringify(nextState));
    if (silentSeed || !Notification.isSupported()) return;
    if (fresh.length === 1) {
      const it = fresh[0];
      toast(it.overdue ? 'Overdue: ' + it.title : it.now ? 'Now: ' + it.title : (it.urg >= 3 ? (it.range ? 'Starts very soon: ' : 'Due very soon: ') : 'Coming up: ') + it.title, it.path.slice(0, -1).join(' › ') + '\n' + dueText(it), it.id, id);
    } else if (fresh.length > 1) {
      toast(fresh.length + ' items became more urgent', fresh.slice(0, 4).map(it => '• ' + it.title + ' — ' + dueText(it)).join('\n'), fresh[0].id, id);
    }
  } catch (e) { log('notify failed', e.message); }
}

function dueText(it) {
  if (it.range) {
    if (it.now) return 'happening now (until ' + it.end + ')';
    return (it.days === 0 ? 'starts today' : it.days === 1 ? 'starts tomorrow' : 'starts in ' + it.days + ' days') + ' (' + it.deadline + ' – ' + it.end + ')';
  }
  if (it.days < 0) return (-it.days) + ' day' + (it.days === -1 ? '' : 's') + ' overdue';
  if (it.days === 0) return 'due today';
  if (it.days === 1) return 'due tomorrow';
  return 'due in ' + it.days + ' days (' + it.deadline + ')';
}

function toast(title, body, nodeId, edId) {
  const n = new Notification({ title, body, icon: ICON, silent: false });
  n.on('click', () => { showWindow(); if (nodeId && win) win.webContents.send('app:select', { edition: edId, node: nodeId }); });
  n.show();
}

function morningSummary(fromTray) {
  try {
    const id = newestEditionId();
    if (!id) return;
    const ed = JSON.parse(fs.readFileSync(store.edFile(id), 'utf8'));
    M.validate(ed);
    const items = M.dueItems(ed, store.readSettings());
    const over = items.filter(i => i.overdue), week = items.filter(i => !i.overdue && i.days <= 7);
    if (!over.length && !week.length) { toast(NAME, 'Nothing overdue and nothing due within 7 days.', null, id); return; }
    const head = [over.length ? over.length + ' overdue' : null, week.length ? week.length + ' due this week' : null].filter(Boolean).join(', ');
    toast('Good morning — ' + head, [...over, ...week].slice(0, 5).map(it => '• ' + it.title + ' — ' + dueText(it)).join('\n'), (over[0] || week[0]).id, id);
  } catch (e) { log('morning failed', e.message); }
}

// ---------- phone PDF, calendar file, tree copy for the phone app ----------
function schedulePdf(delay) {
  clearTimeout(pdfTimer);
  pdfTimer = setTimeout(() => phone.writePdf(store, log).catch(e => log('pdf failed', e.message)), delay == null ? 20000 : delay);
  scheduleExports();
}
/** The edition open on this PC (what the calendar file and the phone app show). */
function activeEditionId() { return currentEditionId || config.lastEdition || null; }
/** Phone folder: set in Settings, or Dropbox/Apps/DTU Planner (FILE_NAME) once the phone has logged in. Test mode: only --phone-dir. */
function phoneDir() {
  if (argVal('--phone-dir')) return path.resolve(argVal('--phone-dir'));
  if (TEST) return null;
  if (config.phoneDir && fs.existsSync(config.phoneDir)) return config.phoneDir;
  return detectPhoneDir(store && store.dropboxRoot, FILE_NAME);
}
function runExports() {
  try { const r = ics.writeIcs(store, log, activeEditionId()); if (r && r.ok === false) log('ics', r.error); } catch (e) { log('ics failed', e.message); }
  try { if (phoneSync) phoneSync.writeMirror(activeEditionId(), { app: NAME, version: app.getVersion() }); } catch (e) { log('phone copy failed', e.message); }
}
function scheduleExports(delay) {
  clearTimeout(exportTimer);
  exportTimer = setTimeout(runExports, delay == null ? 3000 : delay);
}

// ---------- data folder: sync service, moving the plan ----------
const samePath = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
/** True when p lies strictly inside dir (case-insensitive, as on Windows). */
function insideDir(dir, p) { const r = path.relative(path.resolve(dir).toLowerCase(), path.resolve(p).toLowerCase()); return !!r && !r.startsWith('..') && !path.isAbsolute(r); }
const inOrAt = (root, p) => !!root && (samePath(root, p) || insideDir(root, p));
/** Which program keeps the data folder in sync with other devices: 'Dropbox', 'OneDrive' or null. */
function syncServiceOf(dir) {
  if (!dir) return null;
  if (store && inOrAt(store.dropboxRoot, dir)) return 'Dropbox';
  for (const k of ['OneDriveCommercial', 'OneDriveConsumer', 'OneDrive']) if (inOrAt(process.env[k], dir)) return 'OneDrive';
  if (/[\\/]onedrive( - [^\\/]+)?([\\/]|$)/i.test(path.resolve(dir))) return 'OneDrive';
  if (/[\\/]dropbox( \([^\\/]+\))?([\\/]|$)/i.test(path.resolve(dir))) return 'Dropbox';
  return null;
}
/** Editions (not sync-conflict copies) in a folder that may hold a plan. */
function countEditions(dir) {
  try { return fs.readdirSync(path.join(dir, 'editions')).filter(f => f.endsWith('.json') && !/conflicted copy/i.test(f)).length; } catch (_) { return 0; }
}
/** Copy a whole plan into another folder (locks stay behind), then check every file arrived with the same size. */
function copyPlan(from, to) {
  const skip = (src) => { const r = path.relative(from, src); return r.split(path.sep)[0].toLowerCase() === 'locks' || /\.tmp$/i.test(src); };
  fs.mkdirSync(to, { recursive: true });
  fs.cpSync(from, to, { recursive: true, force: true, errorOnExist: false, filter: (src) => !skip(src) });
  const bad = [];
  let n = 0;
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (skip(f)) continue;
      if (e.isDirectory()) { walk(f); continue; }
      n++;
      const t = path.join(to, path.relative(from, f));
      try { if (fs.statSync(t).size !== fs.statSync(f).size) bad.push(path.relative(from, f)); } catch (_) { bad.push(path.relative(from, f)); }
    }
  };
  walk(from);
  if (bad.length) throw new Error('Copied ' + n + ' files, but ' + bad.length + ' did not arrive intact: ' + bad.slice(0, 5).join(', ') + (bad.length > 5 ? ' …' : ''));
  if (countEditions(to) !== countEditions(from)) throw new Error('The editions in the new folder do not match the current ones.');
  return n;
}

// ---------- IPC ----------
function setupIpc() {
  const h = (name, fn) => ipcMain.handle(name, async (_e, ...a) => {
    try { return await fn(...a); } catch (e) { log('ipc', name, e.stack || e.message); return { error: e.message }; }
  });
  h('boot', () => ({
    dataDir: config.dataDir, dropboxRoot: store.dropboxRoot, machine: store.machine, syncedBy: syncServiceOf(config.dataDir), phonePage: PHONE_PAGE,
    settings: store.readSettings(), people: store.readPeople(), editions: store.listEditions(),
    conflicts: store.listEditions().conflicts || [],
    lastEdition: config.lastEdition, ui: config.ui || {}, version: app.getVersion(), appName: NAME, test: TEST,
    dark: nativeTheme.shouldUseDarkColors, themeSource: config.theme || 'system',
  }));
  h('editions:list', () => store.listEditions());
  h('edition:load', (id) => {
    if (currentEditionId && currentEditionId !== id) store.releaseLock(currentEditionId);
    const r = store.loadEdition(id);
    const switched = currentEditionId !== id;
    currentEditionId = id;
    config.lastEdition = id; saveConfig();
    store.touchLock(id);
    if (switched) scheduleExports(1000);
    return r;
  });
  h('edition:save', (ed, opts) => {
    const r = store.saveEdition(ed, opts || {});
    if (r.ok) { schedulePdf(); clearTimeout(notifyTimer); notifyTimer = setTimeout(() => checkNotifications(false), 5000); }
    return r;
  });
  h('edition:create', (ed) => {
    if (fs.existsSync(store.edFile(ed.id))) return { error: 'An edition called "' + ed.id + '" already exists.' };
    const r = store.saveEdition(ed, { force: true, journal: true, reason: 'created' });
    return r;
  });
  h('edition:check', (id) => ({ changed: store.changedOnDisk(id), lock: store.checkLock(id) }));
  h('edition:journalTheirs', (id, theirs) => { store.journalObject(id, theirs, 'other-machine'); return { ok: true }; });
  h('edition:journalNow', (ed, reason) => { store.journalObject(ed.id, ed, reason || 'manual'); return { ok: true }; });
  h('backups:list', (id) => store.listBackups(id));
  h('backups:read', (file) => store.readBackup(file));
  h('people:save', (d, opts) => { const r = store.savePeople(d, opts || {}); if (r && r.ok) scheduleExports(); return r; });
  h('people:load', () => store.readPeople());
  h('settings:save', (s) => { const r = store.saveSettings(s); schedulePdf(2000); return r; });
  h('ui:save', (ui) => { config.ui = ui; saveConfig(); return { ok: true }; });
  h('theme:set', (t) => { config.theme = t; saveConfig(); nativeTheme.themeSource = t; return { dark: nativeTheme.shouldUseDarkColors }; });
  h('attach', (paths, copy, ctx) => store.attach(paths, copy, ctx));
  h('attach:status', (recs) => recs.map(r => { const p = store.resolve(r); return { id: r.id, path: p, exists: !!(p && fs.existsSync(p)) }; }));
  h('attach:open', async (rec) => {
    if (rec.kind === 'url') return safeOpenExternal(rec.url) ? { ok: true } : { error: 'Blocked URL' };
    const p = store.resolve(rec);
    if (!p || !fs.existsSync(p)) return { error: 'File not found: ' + (p || rec.name) };
    const err = await shell.openPath(p);
    return err ? { error: err } : { ok: true };
  });
  h('attach:reveal', (rec) => { const p = store.resolve(rec); if (p && fs.existsSync(p)) shell.showItemInFolder(p); return { ok: true }; });
  h('attach:pick', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'] });
    return r.canceled ? [] : r.filePaths;
  });
  h('data:open', () => { shell.openPath(config.dataDir); return { ok: true }; });
  h('data:choose', async () => {
    // test mode: --pick-dir stands in for the folder dialog, --answer N for every question box, and nothing restarts
    const r = TEST && argVal('--pick-dir') ? { filePaths: [argVal('--pick-dir')] } : await dialog.showOpenDialog(win, { title: 'Data folder for ' + NAME, properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return { canceled: true };
    const ask = async (o) => { if (TEST && argVal('--answer') != null) { log('ask', o.message, '->', argVal('--answer')); return { response: Number(argVal('--answer')) }; } return dialog.showMessageBox(win, o); };
    const to = path.resolve(r.filePaths[0]), from = path.resolve(config.dataDir);
    if (samePath(from, to)) return { canceled: true, same: true };
    if (insideDir(from, to) || insideDir(to, from)) {
      await ask({ type: 'warning', title: NAME, message: 'Pick a folder outside the current data folder', detail: 'The new folder must not be inside the current data folder, nor contain it.\n\nCurrent:\n' + from });
      return { canceled: true };
    }
    const n = countEditions(to);
    if (n > 0) {
      const a = await ask({
        type: 'question', title: NAME, message: 'This folder already holds a ' + NAME + ' plan',
        detail: n + (n === 1 ? ' edition' : ' editions') + ' in\n' + to + '\n\n' + NAME + ' restarts and uses that plan. The plan in the current folder is left untouched.',
        buttons: ['Use this plan', 'Cancel'], defaultId: 0, cancelId: 1,
      });
      if (a.response !== 0) return { canceled: true };
    } else {
      const a = await ask({
        type: 'question', title: NAME, message: 'Copy your plan to the new folder?',
        detail: 'From:\n' + from + '\nTo:\n' + to + '\n\nCopy: everything comes along (editions, people, settings, attachments, history). The current folder is left untouched.\n'
          + 'Start empty: a new, empty plan in the new folder.\n\n'
          + 'Setting up a second PC? Then this folder should already hold your plan. Cancel, wait until OneDrive or Dropbox has finished downloading it (an "editions" folder appears), and choose it again.',
        buttons: ['Copy my plan there', 'Start empty there', 'Cancel'], defaultId: 0, cancelId: 2,
      });
      if (a.response === 2) return { canceled: true };
      if (a.response === 0) {
        try { copyPlan(from, to); } catch (e) {
          log('copy plan failed', e.message);
          await ask({ type: 'error', title: NAME, message: 'The plan could not be copied', detail: e.message + '\n\nNothing was changed: ' + NAME + ' keeps using\n' + from });
          return { error: e.message };
        }
        log('plan copied', from, '->', to);
      }
    }
    if (config.lastEdition && n > 0 && !fs.existsSync(path.join(to, 'editions', config.lastEdition + '.json'))) delete config.lastEdition;
    config.dataDir = to; saveConfig();
    if (TEST) { log('data folder now', to); return { ok: true, dataDir: to }; }
    app.relaunch(); quit();
    return { ok: true };
  });
  h('pdf:now', async () => { await phone.writePdf(store, log); return { ok: true, file: phone.pdfPath(store) }; });
  h('pdf:open', () => { shell.openPath(phone.pdfPath(store)); return { ok: true }; });
  // calendar print: the renderer sends a complete page; it becomes a landscape PDF in <data>/calendar/
  h('cal:pdf', async (html, opts) => {
    let w = null;
    const tmp = path.join(require('os').tmpdir(), 'ott-cal-' + process.pid + '.html');
    try {
      fs.writeFileSync(tmp, String(html), 'utf8');
      w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
      await w.loadFile(tmp);
      const pdf = await w.webContents.printToPDF({ landscape: true, pageSize: opts && opts.size === 'A4' ? 'A4' : 'A3', printBackground: true, preferCSSPageSize: true, margins: { marginType: 'none' } });
      const name = String((opts && opts.name) || 'Calendar.pdf').replace(/[\\/:*?"<>|]/g, '-');
      const file = store.p('calendar', name);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      atomicWrite(file, pdf);
      if (!TEST) shell.openPath(file);
      return { ok: true, file };
    } catch (e) {
      log('calendar pdf failed', e.stack || e.message);
      return { ok: false, error: e.message };
    } finally {
      if (w && !w.isDestroyed()) w.destroy();
      try { fs.unlinkSync(tmp); } catch (_) {}
    }
  });
  h('sys:get', async () => ({ autostart: getAutostart(), morning: await getMorningTask(), hotkey: config.hotkey || 'Control+Alt+T', morningTime: config.morningTime || '08:00' }));
  h('sys:autostart', (on) => { setAutostart(on); return { ok: true, autostart: getAutostart() }; });
  h('sys:morning', async (on, time) => { config.morningTime = time || '08:00'; saveConfig(); return setMorningTask(on, time); });
  h('sys:testToast', () => { morningSummary(true); return { ok: true }; });
  h('app:quit', () => { quit(); return { ok: true }; });
  h('app:restart', () => { restartApp(); return { ok: true }; });
  // whole-data backup as one JSON file. In test mode the file path is passed in (no dialogs).
  const backupMeta = () => ({ app: NAME, version: app.getVersion() });
  let pendingImport = null;
  h('backup:export', async (file) => {
    if (!(TEST && file)) {
      const def = path.join(config.exportDir && fs.existsSync(config.exportDir) ? config.exportDir : app.getPath('documents'), NAME.replace(/\s+/g, '') + '-backup-' + M.todayStr() + '.json');
      const r = await dialog.showSaveDialog(win, { title: 'Export backup', defaultPath: def, filters: [{ name: 'Backup (JSON)', extensions: ['json'] }] });
      if (r.canceled || !r.filePath) return { canceled: true };
      file = r.filePath;
      config.exportDir = path.dirname(file); saveConfig();
    }
    const data = store.buildBackup(backupMeta());
    atomicWrite(file, JSON.stringify(data, null, 1));
    const eds = Object.values(data.editions);
    return { ok: true, file, editions: eds.length, nodes: eds.reduce((s, e) => s + Object.keys(e.nodes || {}).length, 0), people: Object.keys(data.people.people || {}).length, templates: data.templates.length, notes: data.notes, size: fs.statSync(file).size };
  });
  h('backup:pick', async (file) => {
    if (!(TEST && file)) {
      const r = await dialog.showOpenDialog(win, { title: 'Import backup', defaultPath: config.exportDir && fs.existsSync(config.exportDir) ? config.exportDir : app.getPath('documents'), properties: ['openFile'], filters: [{ name: 'Backup or edition', extensions: ['json', 'gz'] }, { name: 'All files', extensions: ['*'] }] });
      if (r.canceled || !r.filePaths[0]) return { canceled: true };
      file = r.filePaths[0];
    }
    const pkg = store.readImport(file);
    pendingImport = pkg;
    const cur = new Map(store.listEditions().map(e => [e.id, e]));
    return {
      file, name: path.basename(file), type: pkg.type, created: pkg.created || null, machine: pkg.machine || null, app: pkg.app || null, version: pkg.version || null,
      editions: Object.entries(pkg.editions).map(([id, ed]) => ({ id, title: ed.title || id, count: Object.keys(ed.nodes).length, modified: ed.modified || null, exists: cur.has(id), curCount: cur.has(id) ? cur.get(id).count : 0, curModified: cur.has(id) ? cur.get(id).modified : null }))
        .sort((a, b) => b.id.localeCompare(a.id, undefined, { numeric: true })),
      people: pkg.people ? Object.keys(pkg.people.people).length : null,
      categories: pkg.settings ? pkg.settings.categories.filter(c => !c.archived).map(c => c.name) : null,
      templates: Array.isArray(pkg.templates) ? pkg.templates.length : 0,
      notes: pkg.notes || [],
    };
  });
  h('backup:apply', (choice) => {
    if (!pendingImport) return { error: 'Nothing to import — pick the file again.' };
    const r = store.applyImport(pendingImport, choice || {}, backupMeta());
    pendingImport = null;
    if (choice && choice.open && r.editions.includes(choice.open)) { config.lastEdition = choice.open; saveConfig(); }
    schedulePdf(2000);
    return r;
  });
  h('backup:reveal', (file) => { if (file && fs.existsSync(file)) shell.showItemInFolder(file); return { ok: true }; });
  h('templates:list', () => store.listTemplates());
  h('templates:save', (tpl) => store.saveTemplate(tpl));
  h('templates:delete', (file) => store.deleteTemplate(file));
  // calendar file (.ics)
  h('ics:status', () => { const st = store.readSettings(); const o = ics.icsOptions(st); const file = ics.icsPath(store); return { file, exists: fs.existsSync(file), opts: o, links: ics.subscribeLinks(o.link), inDropbox: !!store.dropboxRoot && path.resolve(file).toLowerCase().startsWith(path.resolve(store.dropboxRoot).toLowerCase()) }; });
  h('ics:now', () => ics.writeIcs(store, log, activeEditionId()));
  h('ics:reveal', () => { const f = ics.icsPath(store); if (fs.existsSync(f)) shell.showItemInFolder(f); return { ok: true }; });
  h('ics:links', (link) => ics.subscribeLinks(link));
  // phone app
  h('phone:status', () => ({ dir: phoneSync.dir(), configured: config.phoneDir || null, detected: TEST ? null : detectPhoneDir(store.dropboxRoot, FILE_NAME), page: PHONE_PAGE, counts: phoneSync.counts() }));
  h('phone:list', () => phoneSync.list());
  h('phone:media', (id) => phoneSync.media(id));
  h('phone:import', (id, ctx, name) => phoneSync.importMedia(id, ctx, name));
  h('phone:finish', (id, result) => { const r = phoneSync.finish(id, result); if (phoneCheck) setTimeout(phoneCheck, 200); return r; });
  h('phone:choose', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Phone app folder (Dropbox › Apps › ' + FILE_NAME + ')', defaultPath: store.dropboxRoot ? path.join(store.dropboxRoot, 'Apps') : undefined, properties: ['openDirectory'] });
    if (r.canceled || !r.filePaths[0]) return { canceled: true };
    config.phoneDir = r.filePaths[0]; saveConfig();
    scheduleExports(200); if (phoneCheck) setTimeout(phoneCheck, 300);
    return { ok: true, dir: config.phoneDir };
  });
  h('phone:auto', () => { delete config.phoneDir; saveConfig(); scheduleExports(200); if (phoneCheck) setTimeout(phoneCheck, 300); return { ok: true, dir: phoneDir() }; });
  h('phone:sync', () => { runExports(); return { ok: true, dir: phoneSync.dir() }; });
  h('clip:read', () => clipboard.readText());
  // a chart as a file: the user picks where (the renderer sends text for SVG, base64 for PNG)
  h('file:saveAs', async (name, data, opts) => {
    opts = opts || {};
    const safe = String(name || 'chart').replace(/[\\/:*?"<>|]/g, '-');
    const ext = (path.extname(safe) || '').slice(1).toLowerCase();
    if (!['svg', 'png'].includes(ext)) return { ok: false, error: 'Only svg and png can be saved here.' };
    const r = await dialog.showSaveDialog(win, { title: 'Save chart', defaultPath: path.join(config.exportDir && fs.existsSync(config.exportDir) ? config.exportDir : app.getPath('documents'), safe), filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
    if (r.canceled || !r.filePath) return { canceled: true };
    config.exportDir = path.dirname(r.filePath); saveConfig();
    atomicWrite(r.filePath, opts.base64 ? Buffer.from(String(data), 'base64') : String(data));
    return { ok: true, file: r.filePath };
  });
  h('clip:image', (dataUrl) => {
    const img = nativeImage.createFromDataURL(String(dataUrl));
    if (img.isEmpty()) return { ok: false, error: 'Empty image' };
    clipboard.writeImage(img);
    return { ok: true };
  });
  h('clip:write', (text) => { clipboard.writeText(String(text)); return { ok: true }; });

  ipcMain.on('app:titlebar', (_e, colors) => { try { win && win.setTitleBarOverlay(colors); } catch (_) {} });
}

function safeOpenExternal(url) {
  if (/^(https?:|mailto:)/i.test(url)) { shell.openExternal(url); return true; }
  return false;
}

// ---------- newer source available (running from source only) ----------
function watchForUpdates() {
  if (app.isPackaged || TEST) return;
  let timer = null, told = false;
  const onChange = (ev, file) => {
    if (told || !file || !/\.(js|css|html)$/.test(String(file))) return;
    clearTimeout(timer);
    timer = setTimeout(() => { told = true; if (win && !win.isDestroyed()) win.webContents.send('app:update'); log('newer source detected', file); }, 3000);
  };
  for (const d of ['main', 'renderer', 'shared']) {
    try { fs.watch(path.join(ROOT, d), { recursive: true }, onChange); } catch (e) { log('watch failed', d, e.message); }
  }
}
function restartApp() {
  if (quitting) return;
  quitting = true;
  flushRenderer().then(() => {
    try { if (currentEditionId) store.releaseLock(currentEditionId); } catch (_) {}
    if (pendingInstaller) {
      // silent per-user install over this copy; --force-run starts the new version when it is done
      try {
        // (test mode: no --force-run, so the new version does not start against real settings)
        require('child_process').spawn(pendingInstaller.exe, TEST ? ['/S'] : ['/S', '--force-run'], { detached: true, stdio: 'ignore' }).unref();
        log('installing', pendingInstaller.version);
        app.exit(0);
        return;
      } catch (e) { log('installer failed to start', e.message); }
    }
    app.relaunch({ args: process.argv.slice(1).filter(a => a !== '--hidden') });
    app.exit(0);
  });
}

// ---------- lifecycle ----------
function quit() {
  if (quitting) return;
  quitting = true;
  flushRenderer().then(async () => {
    try { if (currentEditionId) store.releaseLock(currentEditionId); } catch (_) {}
    try { await phone.writePdf(store, log); } catch (_) {}
    app.exit(0);
  });
}

// British/Danish conventions in Chromium widgets: DD/MM dates, weeks starting on Monday
app.commandLine.appendSwitch('lang', 'en-GB');

if (!TEST && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, args) => {
    if (args.includes('--morning')) morningSummary(false);
    else showWindow();
  });

  app.whenReady().then(async () => {
    migrateLegacySettings();
    loadConfig();
    Menu.setApplicationMenu(null);   // no default menu: Ctrl+R (reload) / Ctrl+W (close) cannot fire by accident
    nativeTheme.themeSource = config.theme || 'system';
    nativeTheme.on('updated', () => { if (win) { try { win.setTitleBarOverlay(overlayColors()); } catch (_) {} win.webContents.send('app:theme', nativeTheme.shouldUseDarkColors); } });
    if (!(await ensureDataDir())) return;
    setupIpc();
    const morningOnly = flag('--morning');
    if (morningOnly) {
      // launched by Task Scheduler while the app was not running: toast, then stay in tray
      morningSummary(false);
    }
    if (!TEST) {
      tagShortcuts();
      watchForUpdates();
      moveLegacyStartup().catch(e => log('startup move failed', e.message));
      if (app.isPackaged) { setTimeout(checkForUpdate, 20 * 1000); setInterval(checkForUpdate, 6 * 60 * 60 * 1000); }
      createTray();
      registerHotkey();
      if (config.autostartDefaulted !== true) { setAutostart(true); config.autostartDefaulted = true; saveConfig(); }
      if (config.morningDefaulted !== true) { setMorningTask(true, config.morningTime || '08:00').then(r => log('morning task', JSON.stringify(r))); config.morningDefaulted = true; saveConfig(); }
      checkNotifications(false);
      setInterval(() => checkNotifications(false), 60 * 60 * 1000);
      lockTimer = setInterval(() => { if (currentEditionId) store.touchLock(currentEditionId); }, 60 * 1000);
    }
    if (TEST && argVal('--update-url')) setTimeout(checkForUpdate, 2000);   // update test: isolated, see README
    createWindow(!(flag('--hidden') || morningOnly));
    schedulePdf(8000);
    scheduleExports(4000);
    try { phoneSync.cleanDone(); } catch (_) {}
    phoneCheck = phoneSync.watch((counts) => { if (win && !win.isDestroyed()) win.webContents.send('phone:requests', counts); });
    if (TEST) require('./testdriver.js').run({ app, win: () => win, argv, log, store });
  });

  app.on('window-all-closed', () => { if (TEST) app.exit(0); });
  app.on('before-quit', (e) => { if (!quitting) { e.preventDefault(); quit(); } });
  app.on('will-quit', () => globalShortcut.unregisterAll());
}

function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
