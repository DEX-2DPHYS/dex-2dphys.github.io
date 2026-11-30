/* Render phone/icon.svg to the PNG icons the phone app needs (Electron main script):
     electron tools/make-phone-icons.js
   The SVG is drawn onto a canvas inside a page and read back as PNG (no screen capture needed). */
'use strict';
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'phone');
const svg = fs.readFileSync(path.join(dir, 'icon.svg'), 'utf8');

app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false, width: 200, height: 200 });
  await w.loadURL('data:text/html,<!doctype html><html><body></body></html>');
  const src = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
  for (const size of [180, 192, 512]) {
    const url = await w.webContents.executeJavaScript(`new Promise((res, rej) => {
      const i = new Image(); i.onerror = () => rej(new Error('svg')); i.onload = () => {
        const c = document.createElement('canvas'); c.width = ${size}; c.height = ${size};
        c.getContext('2d').drawImage(i, 0, 0, ${size}, ${size}); res(c.toDataURL('image/png'));
      }; i.src = ${JSON.stringify(src)};
    })`);
    fs.writeFileSync(path.join(dir, 'icon-' + size + '.png'), Buffer.from(url.split(',')[1], 'base64'));
    console.log('icon-' + size + '.png');
  }
  app.quit();
});
