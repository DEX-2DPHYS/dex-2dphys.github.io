# Poster AR: the METRIQS poster in a Quest 3

Unlisted (not on the DEX front page, `noindex`). Open on a Quest 3:
**https://dex-2dphys.github.io/tools/poster-ar/** (camera test: `camera-test.html`).

## What it does
- **Finding the poster:** hold the two controllers at opposite corners of the paper (left up and right down, or the other way round). A framed, faint copy of the poster follows them; a trigger fixes that controller's corner (pressed again it lets go), and when both are fixed the poster is placed. Hands work the same way with a pinch; with one controller it fixes one corner, then the other. No camera is needed. Any print size works, as long as the poster hangs straight. Where the browser offers persistent spatial anchors, the next session finds the poster again without the corners. *Start with a virtual poster* hangs one 1.2 m in front of you, in passthrough, for when there is no paper. The page starts in passthrough (AR); *Start in VR* is only offered on headsets without it.
- **The digital copy:** the poster as 4 × 2048 px tiles (4096 px across, about 49 px per cm at A0), so the questions can be read up close. Nothing is drawn on the poster: the laser brightens over what can be opened or grabbed. The menu (*Digital copy* on / faint / off, *Put up poster*, *Put all back*) rides above the left controller, or on the left wrist when you turn the palm towards you.
- **Illustrations in the answer panels:** each answer panel shows a picture with a caption under the question (24 in all, `img/answers/`, listed in `data/illus.json`). Atomistic ones are Blender renders in the poster's style; the rest are diagrams and plots whose curves are computed from the formulas named in their captions. `review.html` shows all of them, in poster order, with the answers.
- **Suggested answers:** the eight poster questions that had no answer now have suggested answers on the answers page itself (questions 18-25 of metriqs.eu/poster-qa.html, Dec 2026), each marked there with a "Suggested answer · to be checked" line (`<p class="draftnote">`). `tools/make-data.mjs` keeps them with `draft: true`; the headset shows them only when the page is opened as `index.html?drafts`, otherwise those questions say "not answered yet". Delete the draftnote line on the page when an answer is approved, upload, and run make-data again. Every answer also ends with a "Read more" line of references, shown at the bottom of its panel. (data/drafts.json is retired.)
- **The stack:** pinch the stack picture, or touch it on the paper. It comes out as the poster's own atoms, ported from the Blender scripts in `ADM - 2DPHYS/2026 12 Poster Session/Heterostack figure` (same counts: 6499 atoms, 8782 bonds, 480 TiO6 octahedra). Grab a layer (pinch inside it) to pull it out or turn it; let it go near its place and it clicks back in. The moiré glow around TaS2 follows the two BaTiO3 layers' *current* twist, and its period is shown (22.9 Å at 10°). The ring under the stack moves it; both grips pulled apart scale it (with hands: hold it with one pinch, pinch with the other hand and spread them); the buttons are *Put back*, *Reassemble* and *Real spacing 3.3 Å* / *Exploded*.
- **The bottom-right box** comes out the same way: BaTiO3 / 2H-TaS2 / BaTiO3 (from `build_icons.py`).
- **Answers:** pinch a question, or touch it on the paper, and its answer opens beside it. Answers are copied as written on https://metriqs.eu/poster-qa.html (the QR code next to QUESTIONS). 16 of the poster's 24 questions have an answer there. The other 8 say they are not answered yet; nothing is made up. Answer 11, which is not asked on the poster, is the stack's caption.

## Files
- `index.html`, `src/app.js` (the page), `src/stack.js` (the atoms, plain JS), `data/metriqs.json`, `img/metriqs-*.jpg`
- `camera-test.html`: can a page see the headset cameras (getUserMedia), also inside a passthrough session, and find QR codes / ArUco markers? Writes a report you can copy.
- `vendor/`: three.js r170 (MIT), js-aruco2 (MIT), jsQR (Apache-2.0); licences beside them.

## Updating

- Illustrations: `node tools/illus/blender/scenes.mjs`, then for each scene `blender -b -P tools/illus/blender/render.py -- tools/illus/blender/json/<id>.json tools/illus/out/<id>.png 64`, then `node tools/illus/render.cjs` (writes `img/answers/*.jpg` and `data/illus.json`). The diagrams are in `tools/illus/illus.mjs`.
- **Answers changed:** `node tools/make-data.mjs` (reads the live answers page; a file path also works).
- **Poster changed:** `powershell -File tools/export-poster.ps1 -Src <pptx> -Out poster.png -W 4096 -H 5791`, then `tools/tiles.ps1 -In poster.png -OutPrefix img/metriqs`, then `tools/shapes.ps1 -Src <pptx> -Out tools/metriqs-shapes.json` and `node tools/make-data.mjs`. If questions were added or moved, update the question-to-answer table `MAP` in `make-data.mjs`.

## Tests (no headset needed)
- `node test/stack.test.mjs`: the port against Blender's logged counts.
- `node test/xr.cjs [shots dir]`: 37 checks with Meta's IWER emulating a Quest 3. Covers placing with two controllers (both diagonals, a corner let go and fixed again), answers by pointing and by fingertip, popping out, grabbing and turning a layer (the moiré period must follow), reassembling, the gap, hands, the laser glow, the menu (controller and wrist), two-grip scaling, the anchor in the next session and the virtual poster.
- `node test/camtest.cjs`: the camera page, with a fake camera.

Needs puppeteer-core and iwer (on Peter's PCs: `%LOCALAPPDATA%\ink2latex-deps` and `\mdvr-build`).
