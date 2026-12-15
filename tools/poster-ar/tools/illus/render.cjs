// Renders the answer-panel illustrations (illus.mjs) to img/answers/<id>.jpg and writes data/illus.json.
//   node tools/illus/render.cjs        (Blender pictures first: tools/illus/blender, see README)
const fs = require('fs'), path = require('path');
const LA = process.env.LOCALAPPDATA;
const req = (m) => { for (const d of ['mdvr-build', 'ulam-build', 'ink2latex-deps']) { const p = path.join(LA, d, 'node_modules', m); if (fs.existsSync(p)) return require(p); } return require(m); };
const puppeteer = req('puppeteer-core');
const ROOT = path.join(__dirname, '..', '..'), TMP = path.join(__dirname, 'tmp'), OUT = path.join(ROOT, 'img', 'answers');
(async () => {
  const { ILLUS } = await import('file:///' + path.join(__dirname, 'illus.mjs').replace(/\\/g, '/'));
  fs.mkdirSync(TMP, { recursive: true }); fs.mkdirSync(OUT, { recursive: true });
  const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--allow-file-access-from-files', `--user-data-dir=${path.join(LA, 'Temp', 'illus-' + Date.now())}`] });
  const p = await browser.newPage();
  const list = {};
  for (const it of ILLUS) {
    const f = path.join(TMP, 'page.html');
    fs.writeFileSync(f, `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#0c0e14;width:${it.w}px;height:${it.h}px;overflow:hidden">${it.html}</body>`);
    await p.setViewport({ width: it.w, height: it.h });
    await p.goto('file:///' + f.replace(/\\/g, '/'), { waitUntil: 'load' });
    await p.evaluate(() => Promise.all([...document.images].map((i) => (i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r; })))));
    const bad = await p.evaluate(() => [...document.images].filter((i) => !i.naturalWidth).length);
    if (bad) throw new Error(it.id + ': picture missing');
    await p.screenshot({ path: path.join(OUT, it.id + '.jpg'), type: 'jpeg', quality: 88, clip: { x: 0, y: 0, width: it.w, height: it.h } });
    list[it.shape] = { id: it.id, file: 'img/answers/' + it.id + '.jpg', w: it.w, h: it.h, kind: it.kind, caption: it.caption };
    console.log('ok', it.id);
  }
  fs.writeFileSync(path.join(ROOT, 'data', 'illus.json'), JSON.stringify(list, null, 1));
  await browser.close();
  console.log(ILLUS.length, 'illustrations');
})().catch((e) => { console.error(e); process.exit(1); });
