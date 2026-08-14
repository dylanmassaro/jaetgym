# TEMPO — Lifting Tempo Metronome Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A vanilla-JS PWA that voice-counts and visually displays lifting tempo (4-number prescription) through reps, sets, and rest, per the spec at `docs/superpowers/specs/2026-08-14-tempo-metronome-design.md`.

**Architecture:** A pure tempo engine (`engine.js`) turns settings into a flat timeline of segments (what's on screen) and cues (what the voice says) with absolute timestamps. A thin runtime (`app.js`) walks that timeline against `performance.now()` via `requestAnimationFrame`, firing speech/clicks and painting full-bleed phase screens. Audio lives in `speech.js` (speechSynthesis + Web Audio clicks). Theme is a swappable skin: colors in `theme.css`, words in `theme.js`.

**Tech Stack:** Vanilla HTML/CSS/JS (ES modules), `node --test` for engine unit tests, Web Speech API, Web Audio API, Screen Wake Lock API, service worker + manifest for PWA. No frameworks, no dependencies, no build step.

## Global Constraints

- No frameworks, no npm packages, no build step. Plain ES modules loaded via `<script type="module">`.
- All files live at repo root except tests (`tests/`), assets (`assets/`), docs.
- Engine (`engine.js`) must stay pure: no DOM, no audio, no timers — testable in Node.
- All colors are CSS variables defined ONLY in `theme.css`. All user-visible/spoken strings live ONLY in `theme.js` (engine has `DEFAULT_STRINGS` as fallback).
- Tempo notation is always eccentric-first: `[down, pauseBottom, up, pauseTop]`. Ranges: tempo 0–10 s each, reps 1–50 (default 8), sets 1–10 (default 3), rest 0–600 s step 15 (default 90), leadIn 5|10|15 (default 5).
- Target browser: iPhone Safari 16.4+ (also works on desktop Chrome/Safari for dev).
- Unit tests run with `node --test tests/` (Node ≥ 18; verify with `node --version`).
- Manual testing serves the folder with `python3 -m http.server 8080` from repo root.
- App title shown in UI: `TEMPO` (never "Spidey").
- Commit after every task with the message given in the task.

---

### Task 1: Engine — segments and timing (`buildTimeline` core)

**Files:**
- Create: `engine.js`
- Test: `tests/engine.test.mjs`

**Interfaces:**
- Consumes: nothing (first task).
- Produces: `buildTimeline(config) -> { segments, cues, totalSeconds }` where
  `config = { tempo: [down,pauseBottom,up,pauseTop], startsBy: 'lower'|'lift', reps, sets, rest, leadIn, strings? }`.
  Each segment is `{ kind: 'leadin'|'down'|'up'|'hold'|'rest'|'await', label: string, seconds: number, startAt: number, set: number, rep: number, phaseIndex: 0|1|2|3|null, lastRep?: boolean }`.
  `cues` is `[]` in this task (Task 2 fills it). Also exports `DEFAULT_STRINGS`.
  Notes later tasks rely on: phases with 0 seconds produce NO segment; `rep` is 0 for leadin/rest/await; `rest: 0` between sets produces an `await` segment with `seconds: 0`; `phaseIndex` is the notation index (0=down, 1=bottom pause, 2=up, 3=top pause) regardless of execution order.

- [ ] **Step 1: Write the failing tests**

Create `tests/engine.test.mjs`:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTimeline } from '../engine.js';

const base = { tempo: [3, 1, 1, 2], startsBy: 'lower', reps: 1, sets: 1, rest: 90, leadIn: 0 };

test('lower-first executes down, hold, up, hold', () => {
  const { segments, totalSeconds } = buildTimeline(base);
  assert.deepEqual(segments.map(s => s.kind), ['down', 'hold', 'up', 'hold']);
  assert.deepEqual(segments.map(s => s.seconds), [3, 1, 1, 2]);
  assert.deepEqual(segments.map(s => s.startAt), [0, 3, 4, 5]);
  assert.deepEqual(segments.map(s => s.phaseIndex), [0, 1, 2, 3]);
  assert.equal(totalSeconds, 7);
});

test('lift-first executes up, hold(top), down, hold(bottom)', () => {
  const { segments } = buildTimeline({ ...base, startsBy: 'lift' });
  assert.deepEqual(segments.map(s => s.kind), ['up', 'hold', 'down', 'hold']);
  assert.deepEqual(segments.map(s => s.seconds), [1, 2, 3, 1]);
  assert.deepEqual(segments.map(s => s.phaseIndex), [2, 3, 0, 1]);
});

test('zero-second phases are skipped entirely', () => {
  const { segments, totalSeconds } = buildTimeline({ ...base, tempo: [3, 0, 1, 0] });
  assert.deepEqual(segments.map(s => s.kind), ['down', 'up']);
  assert.equal(totalSeconds, 4);
});

test('rest goes between sets only, sets and reps are numbered', () => {
  const { segments, totalSeconds } = buildTimeline({ ...base, reps: 2, sets: 2, rest: 60 });
  const kinds = segments.map(s => s.kind);
  assert.equal(kinds.filter(k => k === 'rest').length, 1);
  const rest = segments.find(s => s.kind === 'rest');
  assert.equal(rest.startAt, 14);
  assert.equal(rest.seconds, 60);
  assert.equal(rest.rep, 0);
  assert.equal(totalSeconds, 14 + 60 + 14);
  const lastPhase = segments[segments.length - 1];
  assert.equal(lastPhase.set, 2);
  assert.equal(lastPhase.rep, 2);
});

test('leadIn adds a leadin segment before set 1', () => {
  const { segments } = buildTimeline({ ...base, leadIn: 5 });
  assert.equal(segments[0].kind, 'leadin');
  assert.equal(segments[0].seconds, 5);
  assert.equal(segments[1].startAt, 5);
});

test('rest: 0 emits an await marker between sets', () => {
  const { segments } = buildTimeline({ ...base, sets: 2, rest: 0 });
  const awaitSeg = segments.find(s => s.kind === 'await');
  assert.ok(awaitSeg);
  assert.equal(awaitSeg.seconds, 0);
  assert.equal(awaitSeg.startAt, 7);
});

test('lastRep flag marks every phase of the final rep of each set', () => {
  const { segments } = buildTimeline({ ...base, reps: 2, sets: 2, rest: 60 });
  const flagged = segments.filter(s => s.lastRep);
  assert.ok(flagged.length > 0);
  assert.ok(flagged.every(s => s.rep === 2));
  assert.deepEqual([...new Set(flagged.map(s => s.set))], [1, 2]);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test tests/`
Expected: FAIL — `Cannot find module '../engine.js'`

- [ ] **Step 3: Write the implementation**

Create `engine.js`:

```js
export const DEFAULT_STRINGS = {
  getReady: 'Get ready',
  go: 'Go',
  down: 'Down',
  up: 'Up',
  hold: 'Hold',
  lastRep: 'Last rep',
  rest: 'Rest',
  fifteen: '15 seconds',
  done: (sets) => `Done — ${sets} sets in the bag`,
};

export function buildTimeline(config) {
  const { tempo, startsBy, reps, sets, rest, leadIn } = config;
  const s = { ...DEFAULT_STRINGS, ...(config.strings || {}) };
  const [down, pauseBottom, up, pauseTop] = tempo;
  const order = startsBy === 'lift'
    ? [['up', up, 2], ['hold', pauseTop, 3], ['down', down, 0], ['hold', pauseBottom, 1]]
    : [['down', down, 0], ['hold', pauseBottom, 1], ['up', up, 2], ['hold', pauseTop, 3]];

  const segments = [];
  const cues = [];
  let t = 0;

  if (leadIn > 0) {
    segments.push({ kind: 'leadin', label: s.getReady, seconds: leadIn, startAt: t, set: 1, rep: 0, phaseIndex: null });
    t += leadIn;
  }

  for (let set = 1; set <= sets; set++) {
    for (let rep = 1; rep <= reps; rep++) {
      const lastRep = rep === reps;
      for (const [kind, secs, phaseIndex] of order) {
        if (secs <= 0) continue;
        const label = kind === 'down' ? s.down : kind === 'up' ? s.up : s.hold;
        segments.push({ kind, label, seconds: secs, startAt: t, set, rep, phaseIndex, lastRep });
        t += secs;
      }
    }
    if (set < sets) {
      if (rest > 0) {
        segments.push({ kind: 'rest', label: s.rest, seconds: rest, startAt: t, set, rep: 0, phaseIndex: null });
        t += rest;
      } else {
        segments.push({ kind: 'await', label: s.rest, seconds: 0, startAt: t, set, rep: 0, phaseIndex: null });
      }
    }
  }

  return { segments, cues, totalSeconds: t };
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test tests/`
Expected: all 7 tests PASS

- [ ] **Step 5: Commit**

```bash
git add engine.js tests/engine.test.mjs
git commit -m "feat: tempo engine builds segment timeline (order flip, zero-skip, rest/await)"
```

---

### Task 2: Engine — voice cues on the timeline

**Files:**
- Modify: `engine.js` (inside `buildTimeline`)
- Test: `tests/cues.test.mjs`

**Interfaces:**
- Consumes: `buildTimeline` from Task 1.
- Produces: `buildTimeline(...).cues` — sorted `[{ at: number, text: string }]` covering lead-in ("Get ready", "3","2","1", "Go"), phase counting (phase name on beat 1, then "2","3"…), "Last rep" (before the phase name at the same timestamp), rest ("Rest", "15 seconds" only when rest > 15, final "3","2","1"), and the done line at `totalSeconds`. Sort is stable so same-`at` cues keep insertion order. `await` segments produce no cues.

- [ ] **Step 1: Write the failing tests**

Create `tests/cues.test.mjs`:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTimeline } from '../engine.js';

const base = { tempo: [3, 1, 1, 2], startsBy: 'lower', reps: 1, sets: 1, rest: 90, leadIn: 0 };
const texts = (cues, at) => cues.filter(c => c.at === at).map(c => c.text);

test('phase cues: name on beat 1 then counts each second', () => {
  const { cues } = buildTimeline(base);
  assert.deepEqual(texts(cues, 0), ['Down']);
  assert.deepEqual(texts(cues, 1), ['2']);
  assert.deepEqual(texts(cues, 2), ['3']);
  assert.deepEqual(texts(cues, 3), ['Hold']);
  assert.deepEqual(texts(cues, 4), ['Up']);
  assert.deepEqual(texts(cues, 5), ['Hold']);
  assert.deepEqual(texts(cues, 6), ['2']);
});

test('lead-in cues: get ready, 3-2-1, go, then first phase name', () => {
  const { cues } = buildTimeline({ ...base, leadIn: 5 });
  assert.deepEqual(texts(cues, 0), ['Get ready']);
  assert.deepEqual(texts(cues, 2), ['3']);
  assert.deepEqual(texts(cues, 3), ['2']);
  assert.deepEqual(texts(cues, 4), ['1']);
  assert.deepEqual(texts(cues, 5), ['Go', 'Down']);
});

test('last rep announced before the phase name', () => {
  const { cues } = buildTimeline({ ...base, reps: 2 });
  assert.deepEqual(texts(cues, 7), ['Last rep', 'Down']);
});

test('rest cues: rest, 15-second warning, final 3-2-1', () => {
  const { cues } = buildTimeline({ ...base, sets: 2, rest: 90 });
  assert.deepEqual(texts(cues, 7), ['Rest']);
  assert.deepEqual(texts(cues, 7 + 75), ['15 seconds']);
  assert.deepEqual(texts(cues, 7 + 87), ['3']);
  assert.deepEqual(texts(cues, 7 + 88), ['2']);
  assert.deepEqual(texts(cues, 7 + 89), ['1']);
});

test('short rest skips the 15-second warning', () => {
  const { cues } = buildTimeline({ ...base, sets: 2, rest: 15 });
  assert.ok(!cues.some(c => c.text === '15 seconds'));
});

test('done line fires at totalSeconds with set count', () => {
  const { cues, totalSeconds } = buildTimeline({ ...base, sets: 3, rest: 30 });
  assert.deepEqual(texts(cues, totalSeconds), ['Done — 3 sets in the bag']);
});

test('await produces no cues and cues are sorted by time', () => {
  const { cues } = buildTimeline({ ...base, sets: 2, rest: 0 });
  assert.ok(!cues.some(c => c.text === 'Rest'));
  for (let i = 1; i < cues.length; i++) assert.ok(cues[i].at >= cues[i - 1].at);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test tests/`
Expected: Task 1's tests PASS; all `cues.test.mjs` tests FAIL (cues is empty)

- [ ] **Step 3: Implement cue generation**

In `engine.js`, replace the body of `buildTimeline` between `let t = 0;` and the final `return` with (segment pushes stay, cue pushes are added):

```js
  if (leadIn > 0) {
    segments.push({ kind: 'leadin', label: s.getReady, seconds: leadIn, startAt: t, set: 1, rep: 0, phaseIndex: null });
    cues.push({ at: t, text: s.getReady });
    for (let k = 3; k >= 1; k--) {
      const at = t + leadIn - k;
      if (at > t) cues.push({ at, text: String(k) });
    }
    t += leadIn;
    cues.push({ at: t, text: s.go });
  }

  for (let set = 1; set <= sets; set++) {
    for (let rep = 1; rep <= reps; rep++) {
      const lastRep = rep === reps;
      let first = true;
      for (const [kind, secs, phaseIndex] of order) {
        if (secs <= 0) continue;
        const label = kind === 'down' ? s.down : kind === 'up' ? s.up : s.hold;
        segments.push({ kind, label, seconds: secs, startAt: t, set, rep, phaseIndex, lastRep });
        if (first && lastRep) cues.push({ at: t, text: s.lastRep });
        cues.push({ at: t, text: label });
        for (let k = 1; k < secs; k++) cues.push({ at: t + k, text: String(k + 1) });
        t += secs;
        first = false;
      }
    }
    if (set < sets) {
      if (rest > 0) {
        segments.push({ kind: 'rest', label: s.rest, seconds: rest, startAt: t, set, rep: 0, phaseIndex: null });
        cues.push({ at: t, text: s.rest });
        if (rest > 15) cues.push({ at: t + rest - 15, text: s.fifteen });
        for (let k = 3; k >= 1; k--) {
          const at = t + rest - k;
          if (at > t) cues.push({ at, text: String(k) });
        }
        t += rest;
      } else {
        segments.push({ kind: 'await', label: s.rest, seconds: 0, startAt: t, set, rep: 0, phaseIndex: null });
      }
    }
  }

  cues.push({ at: t, text: s.done(sets) });
  cues.sort((a, b) => a.at - b.at);
```

Note: `Array.prototype.sort` is stable in all supported runtimes, so same-`at` cues keep insertion order ("Last rep" before "Down", "Go" before "Down").

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test tests/`
Expected: all tests in both files PASS

- [ ] **Step 5: Commit**

```bash
git add engine.js tests/cues.test.mjs
git commit -m "feat: engine emits voice cue timeline (counting, lead-in, last rep, rest, done)"
```

---

### Task 3: UI shell — setup screen, theme, steppers, persistence

**Files:**
- Create: `index.html`, `styles.css`, `theme.css`, `theme.js`, `app.js`
- Create (best-effort): `assets/Bangers.woff2`

**Interfaces:**
- Consumes: nothing from engine yet (START logs to console; Task 5 wires it).
- Produces: `theme.js` exports `STRINGS` (superset of engine's `DEFAULT_STRINGS` keys plus `appTitle`, `endConfirm`, `paused`, `tapResume`, `startSet`, `plus30`, `startNow`, `again`, `back`).
  `app.js` holds module-level `settings` (`{ tempo, startsBy, reps, sets, rest, leadIn }`), `save()`/`load()` on localStorage key `tempo.settings.v1`, and `renderSetup()`. Screens switch via `document.body.dataset.screen = 'setup'|'run'|'done'`; `#run` and `#done` sections exist but are empty shells until Tasks 5–7. Run-screen colors key off `body[data-phase]` with values `leadin|down|up|hold|rest|await`.

- [ ] **Step 1: Try to fetch the display font (OK to fail)**

```bash
mkdir -p assets
FONT_URL=$(curl -sL "https://fonts.googleapis.com/css2?family=Bangers" -A "Mozilla/5.0 (Macintosh)" | grep -o 'https://[^)]*\.woff2' | head -1)
[ -n "$FONT_URL" ] && curl -sL "$FONT_URL" -o assets/Bangers.woff2 && ls -la assets/ || echo "Font fetch failed — fallback stack will be used"
```

If this fails (offline), continue — `theme.css` has a system-font fallback.

- [ ] **Step 2: Create `theme.js`**

```js
export const STRINGS = {
  appTitle: 'TEMPO',
  getReady: 'Get ready',
  go: 'Go',
  down: 'Down',
  up: 'Up',
  hold: 'Hold',
  lastRep: 'Last rep',
  rest: 'Rest',
  fifteen: '15 seconds',
  done: (sets) => `Done — ${sets} sets in the bag`,
  endConfirm: 'End set?',
  paused: 'Paused',
  tapResume: 'Tap to resume',
  startSet: (n) => `Start set ${n}`,
  plus30: '+30 s',
  startNow: 'Start now',
  again: 'Again',
  back: 'Back',
};
```

- [ ] **Step 3: Create `theme.css`** (the entire skin — colors + pattern + font)

```css
@font-face {
  font-family: 'Bangers';
  src: url('assets/Bangers.woff2') format('woff2');
  font-display: swap;
}

:root {
  --bg: #0e1433;
  --card: #1a2148;
  --card-border: #33407a;
  --ink: #ffffff;
  --ink-dim: #9fb0e8;
  --accent: #E24B4A;
  --c-leadin: #0e1433;
  --c-down: #185FA5;
  --c-up: #A32D2D;
  --c-hold: #14192e;
  --c-rest: #0e1433;
  --c-await: #0e1433;
  --font-display: 'Bangers', 'Arial Black', 'Avenir Next Condensed', sans-serif;
  --font-body: -apple-system, 'Helvetica Neue', sans-serif;
}

body[data-phase='leadin'] { background: var(--c-leadin); }
body[data-phase='down']   { background: var(--c-down); }
body[data-phase='up']     { background: var(--c-up); }
body[data-phase='hold']   { background: var(--c-hold); }
body[data-phase='rest']   { background: var(--c-rest); }
body[data-phase='await']  { background: var(--c-await); }

.web-pattern {
  position: fixed;
  inset: 0;
  pointer-events: none;
  opacity: 0.09;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 400 700'%3E%3Cg stroke='white' stroke-width='1' fill='none'%3E%3Cline x1='0' y1='0' x2='400' y2='290'/%3E%3Cline x1='0' y1='0' x2='400' y2='110'/%3E%3Cline x1='0' y1='0' x2='250' y2='700'/%3E%3Cline x1='0' y1='0' x2='80' y2='700'/%3E%3Cpath d='M 80 0 Q 75 75 0 80 M 160 0 Q 150 150 0 160 M 250 0 Q 230 230 0 250 M 350 0 Q 320 320 0 350 M 400 120 Q 400 400 120 700'/%3E%3C/g%3E%3C/svg%3E");
  background-size: cover;
}
```

- [ ] **Step 4: Create `index.html`**

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, user-scalable=no, viewport-fit=cover">
  <meta name="theme-color" content="#0e1433">
  <title>TEMPO</title>
  <link rel="stylesheet" href="theme.css">
  <link rel="stylesheet" href="styles.css">
</head>
<body data-screen="setup" data-phase="leadin">
  <div class="web-pattern" aria-hidden="true"></div>

  <section id="setup">
    <h1 id="appTitle">TEMPO</h1>
    <div class="tempo-grid">
      <div class="card"><span class="lbl">Down</span>
        <div class="stepper"><button data-field="tempo0" data-delta="-1">−</button><b id="v-tempo0">3</b><button data-field="tempo0" data-delta="1">+</button></div></div>
      <div class="card"><span class="lbl">Pause</span>
        <div class="stepper"><button data-field="tempo1" data-delta="-1">−</button><b id="v-tempo1">1</b><button data-field="tempo1" data-delta="1">+</button></div></div>
      <div class="card"><span class="lbl">Up</span>
        <div class="stepper"><button data-field="tempo2" data-delta="-1">−</button><b id="v-tempo2">1</b><button data-field="tempo2" data-delta="1">+</button></div></div>
      <div class="card"><span class="lbl">Pause</span>
        <div class="stepper"><button data-field="tempo3" data-delta="-1">−</button><b id="v-tempo3">2</b><button data-field="tempo3" data-delta="1">+</button></div></div>
    </div>
    <p id="notation">3 · 1 · 1 · 2</p>
    <button id="toggleStartsBy" class="card wide">
      <span id="startsByLabel">Starts by lowering</span><span class="lbl" id="startsByHint">squat · bench</span>
    </button>
    <div class="row4">
      <div class="card"><span class="lbl">Reps</span>
        <div class="stepper"><button data-field="reps" data-delta="-1">−</button><b id="v-reps">8</b><button data-field="reps" data-delta="1">+</button></div></div>
      <div class="card"><span class="lbl">Sets</span>
        <div class="stepper"><button data-field="sets" data-delta="-1">−</button><b id="v-sets">3</b><button data-field="sets" data-delta="1">+</button></div></div>
      <div class="card"><span class="lbl">Rest</span>
        <div class="stepper"><button data-field="rest" data-delta="-15">−</button><b id="v-rest">90s</b><button data-field="rest" data-delta="15">+</button></div></div>
      <div class="card"><span class="lbl">Lead-in</span>
        <div class="seg" id="leadInSeg">
          <button data-leadin="5">5</button><button data-leadin="10">10</button><button data-leadin="15">15</button>
        </div></div>
    </div>
    <p id="speechHint" class="hint" hidden>Voice unavailable on this browser — clicks and visuals will still run your set.</p>
    <button id="startBtn">START</button>
  </section>

  <section id="run">
    <header class="run-top"><span id="setCounter">Set 1 / 3</span><button id="endBtn">End</button><span id="repCounter">Rep 1 / 8</span></header>
    <div class="run-mid">
      <p id="phaseWord">DOWN</p>
      <p id="bigNum">3</p>
      <div id="repBar"></div>
    </div>
    <div class="run-bottom">
      <div id="restControls" hidden>
        <button id="plus30Btn">+30 s</button><button id="startNowBtn">Start now</button>
      </div>
      <p id="tapHint" class="hint">Tap anywhere to pause</p>
    </div>
    <div id="overlay" hidden><p id="overlayWord"></p><p id="overlayHint"></p>
      <div id="confirmBtns" hidden><button id="confirmEnd">End</button><button id="keepGoing">Keep going</button></div>
    </div>
  </section>

  <section id="done">
    <p id="doneWord">DONE</p>
    <p id="doneSummary"></p>
    <button id="againBtn">Again</button>
    <button id="backBtn">Back</button>
  </section>

  <script type="module" src="app.js"></script>
</body>
</html>
```

- [ ] **Step 5: Create `styles.css`**

```css
* { margin: 0; padding: 0; box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
html, body { height: 100%; }
body {
  font-family: var(--font-body);
  background: var(--bg);
  color: var(--ink);
  overflow: hidden;
  transition: background 0.25s;
  user-select: none;
}
section { display: none; position: relative; height: 100%; padding: max(20px, env(safe-area-inset-top)) 16px max(20px, env(safe-area-inset-bottom)); }
body[data-screen='setup'] #setup { display: flex; flex-direction: column; gap: 12px; max-width: 420px; margin: 0 auto; }
body[data-screen='run'] #run { display: flex; flex-direction: column; justify-content: space-between; }
body[data-screen='done'] #done { display: flex; flex-direction: column; justify-content: center; align-items: center; gap: 16px; }

h1 { font-family: var(--font-display); text-align: center; color: var(--accent); letter-spacing: 3px; font-size: 30px; font-weight: 400; }
.lbl { font-size: 12px; color: var(--ink-dim); }
.hint { font-size: 13px; color: var(--ink-dim); text-align: center; }

.card { background: var(--card); border: 1px solid var(--card-border); border-radius: 12px; padding: 10px; text-align: center; color: var(--ink); }
.tempo-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.row4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
.stepper { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.stepper b { font-size: 24px; font-weight: 600; }
.stepper button, .seg button { background: var(--bg); color: var(--ink); border: 1px solid var(--card-border); border-radius: 8px; min-width: 34px; min-height: 34px; font-size: 18px; }
.seg { display: flex; gap: 4px; justify-content: center; }
.seg button.active { background: var(--accent); border-color: var(--accent); }
.wide { display: flex; justify-content: space-between; align-items: center; width: 100%; font-size: 15px; }
#notation { text-align: center; font-family: var(--font-display); color: var(--accent); font-size: 22px; letter-spacing: 5px; }
#startBtn { background: var(--accent); color: var(--ink); border: none; border-radius: 16px; padding: 18px; font-family: var(--font-display); font-size: 26px; letter-spacing: 3px; margin-top: auto; }
#startBtn:disabled { opacity: 0.4; }

.run-top { display: flex; justify-content: space-between; align-items: center; font-size: 15px; }
#endBtn { background: rgba(0,0,0,0.35); color: var(--ink); border: none; border-radius: 10px; padding: 8px 18px; font-size: 14px; }
.run-mid { text-align: center; }
#phaseWord { font-family: var(--font-display); font-size: 44px; letter-spacing: 6px; }
#bigNum { font-family: var(--font-display); font-size: 34vh; line-height: 1; }
#repBar { display: flex; gap: 5px; justify-content: center; margin-top: 12px; }
#repBar span { height: 8px; border-radius: 4px; background: rgba(255,255,255,0.35); }
#repBar span.done { background: var(--ink); }
#repBar span.current { background: var(--ink); opacity: 0.8; }
.run-bottom { min-height: 90px; display: flex; flex-direction: column; gap: 10px; justify-content: flex-end; }
#restControls { display: flex; gap: 10px; }
#restControls button { flex: 1; background: rgba(0,0,0,0.35); color: var(--ink); border: none; border-radius: 12px; padding: 16px; font-size: 17px; }
#overlay { position: fixed; inset: 0; background: rgba(0,0,0,0.75); display: flex; flex-direction: column; justify-content: center; align-items: center; gap: 12px; z-index: 5; }
#overlay[hidden] { display: none; }
#overlayWord { font-family: var(--font-display); font-size: 44px; letter-spacing: 4px; }
#confirmBtns { display: flex; gap: 12px; }
#confirmBtns button { border: none; border-radius: 12px; padding: 14px 24px; font-size: 17px; color: var(--ink); }
#confirmEnd { background: var(--accent); }
#keepGoing { background: var(--card); }

#doneWord { font-family: var(--font-display); font-size: 60px; letter-spacing: 6px; color: var(--accent); }
#againBtn, #backBtn { width: 70%; border: none; border-radius: 14px; padding: 16px; font-size: 18px; color: var(--ink); }
#againBtn { background: var(--accent); }
#backBtn { background: var(--card); }
```

- [ ] **Step 6: Create `app.js`** (settings, steppers, persistence; START stubbed)

```js
import { STRINGS } from './theme.js';

const KEY = 'tempo.settings.v1';
const DEFAULTS = { tempo: [3, 1, 1, 2], startsBy: 'lower', reps: 8, sets: 3, rest: 90, leadIn: 5 };
const LIMITS = { tempo: [0, 10], reps: [1, 50], sets: [1, 10], rest: [0, 600] };

let settings = load();

function load() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }
  } catch { return { ...DEFAULTS }; }
}
function save() { localStorage.setItem(KEY, JSON.stringify(settings)); }

const $ = (id) => document.getElementById(id);
const clamp = (v, [min, max]) => Math.min(max, Math.max(min, v));

function renderSetup() {
  settings.tempo.forEach((v, i) => { $(`v-tempo${i}`).textContent = v; });
  $('v-reps').textContent = settings.reps;
  $('v-sets').textContent = settings.sets;
  $('v-rest').textContent = settings.rest + 's';
  $('notation').textContent = settings.tempo.join(' · ');
  $('startsByLabel').textContent = settings.startsBy === 'lift' ? 'Starts by lifting' : 'Starts by lowering';
  $('startsByHint').textContent = settings.startsBy === 'lift' ? 'row · pull-up' : 'squat · bench';
  document.querySelectorAll('#leadInSeg button').forEach(b =>
    b.classList.toggle('active', Number(b.dataset.leadin) === settings.leadIn));
  $('startBtn').disabled = settings.tempo.every(v => v === 0);
}

document.querySelectorAll('[data-field]').forEach(btn => {
  btn.addEventListener('click', () => {
    const { field, delta } = btn.dataset;
    if (field.startsWith('tempo')) {
      const i = Number(field.slice(5));
      settings.tempo[i] = clamp(settings.tempo[i] + Number(delta), LIMITS.tempo);
    } else {
      settings[field] = clamp(settings[field] + Number(delta), LIMITS[field]);
    }
    save(); renderSetup();
  });
});

$('toggleStartsBy').addEventListener('click', () => {
  settings.startsBy = settings.startsBy === 'lift' ? 'lower' : 'lift';
  save(); renderSetup();
});

document.querySelectorAll('#leadInSeg button').forEach(b =>
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    settings.leadIn = Number(b.dataset.leadin);
    save(); renderSetup();
  }));

$('startBtn').addEventListener('click', () => { console.log('start', settings); });

$('appTitle').textContent = STRINGS.appTitle;
renderSetup();
```

- [ ] **Step 7: Verify in a browser**

```bash
python3 -m http.server 8080
```

Open `http://localhost:8080` and verify: navy screen with web pattern and red TEMPO title; every stepper +/− works and clamps at its limits; rest moves in 15 s steps; toggle flips label between lowering/lifting with squat·bench / row·pull-up hints; lead-in segmented control highlights the active choice; notation preview updates live; setting all four tempo numbers to 0 disables START; reload the page — values persist.

- [ ] **Step 8: Commit**

```bash
git add -A
git commit -m "feat: setup screen with themed steppers, toggle, and persisted settings"
```

---

### Task 4: Speech and click audio (`speech.js`)

**Files:**
- Create: `speech.js`

**Interfaces:**
- Consumes: nothing.
- Produces: `initAudio()` (call inside a user-gesture handler; unlocks Web Audio + speech on iOS), `say(text: string)` (queued utterance; no-op if speech unavailable), `cancelSpeech()`, `click()` (short percussive tick), `speechAvailable(): boolean`.

- [ ] **Step 1: Create `speech.js`**

```js
let ctx = null;
const voiceOk = typeof window !== 'undefined' && 'speechSynthesis' in window;

export function initAudio() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume();
  if (voiceOk) {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0;
    speechSynthesis.speak(u);
  }
}

export function say(text) {
  if (!voiceOk) return;
  const u = new SpeechSynthesisUtterance(text);
  u.rate = 1.15;
  speechSynthesis.speak(u);
}

export function cancelSpeech() { if (voiceOk) speechSynthesis.cancel(); }

export function click() {
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'square';
  osc.frequency.value = 1100;
  gain.gain.setValueAtTime(0.12, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.05);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + 0.06);
}

export function speechAvailable() { return voiceOk; }
```

- [ ] **Step 2: Wire the availability hint into `app.js`**

Add to `app.js` imports:

```js
import { initAudio, say, click, cancelSpeech, speechAvailable } from './speech.js';
```

Add after `renderSetup();` at the bottom:

```js
if (!speechAvailable()) $('speechHint').hidden = false;
```

And change the START stub to prove audio works end to end:

```js
$('startBtn').addEventListener('click', () => { initAudio(); click(); say('Down'); });
```

- [ ] **Step 3: Verify in a browser**

With the server still running, reload `http://localhost:8080`, tap START: you hear a click then a spoken "Down". (Verify on iPhone Safari too if handy — this is the iOS audio-unlock path.)

- [ ] **Step 4: Commit**

```bash
git add speech.js app.js
git commit -m "feat: speech queue and web-audio click with iOS unlock"
```

---

### Task 5: Run loop — playing the timeline

**Files:**
- Modify: `app.js` (replace the START stub; add the runtime)

**Interfaces:**
- Consumes: `buildTimeline` (Tasks 1–2), `initAudio/say/click/cancelSpeech` (Task 4), `STRINGS` (Task 3).
- Produces: `startWorkout()`, `stopWorkout()`, `finishWorkout()`, `elapsed(): seconds`, and module state `tl, segIdx, cueIdx, startMs, shiftMs, running, paused, awaiting` — Task 6 (pause/end) and Task 7 (rest controls) build on exactly these names. Display contract: `body[data-phase]` = current segment kind; `#bigNum` shows whole seconds remaining in segment; `#repBar` has one `<span>` per phase segment of the current rep, width proportional to seconds.

- [ ] **Step 1: Add the runtime to `app.js`**

Add to imports:

```js
import { buildTimeline } from './engine.js';
```

Replace the START stub line with:

```js
$('startBtn').addEventListener('click', startWorkout);
```

Append the runtime:

```js
let tl = null, raf = 0, startMs = 0, shiftMs = 0, segIdx = 0, cueIdx = 0;
let running = false, paused = false, awaiting = false, awaitStartMs = 0;
let wakeLock = null;

async function requestWakeLock() {
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { wakeLock = null; }
}
function releaseWakeLock() { wakeLock?.release(); wakeLock = null; }

function startWorkout() {
  tl = buildTimeline({ ...settings, strings: STRINGS });
  initAudio();
  startMs = performance.now();
  shiftMs = 0; segIdx = 0; cueIdx = 0;
  running = true; paused = false; awaiting = false;
  document.body.dataset.screen = 'run';
  requestWakeLock();
  onSegment(tl.segments[0]);
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(tick);
}

function elapsed() { return (performance.now() - startMs - shiftMs) / 1000; }

function tick() {
  if (!running) return;
  if (paused || awaiting) { raf = requestAnimationFrame(tick); return; }
  const e = elapsed();
  while (segIdx < tl.segments.length - 1 && tl.segments[segIdx + 1].startAt <= e) {
    segIdx++;
    onSegment(tl.segments[segIdx]);
    if (awaiting) { render(e); raf = requestAnimationFrame(tick); return; }
  }
  while (cueIdx < tl.cues.length && tl.cues[cueIdx].at <= e) {
    say(tl.cues[cueIdx].text);
    cueIdx++;
  }
  if (e >= tl.totalSeconds) { finishWorkout(); return; }
  render(e);
  raf = requestAnimationFrame(tick);
}

function onSegment(seg) {
  click();
  document.body.dataset.phase = seg.kind;
  const isRestish = seg.kind === 'rest' || seg.kind === 'await';
  $('restControls').hidden = !isRestish;
  $('tapHint').hidden = isRestish;
  if (seg.kind === 'await') { awaiting = true; awaitStartMs = performance.now(); }
  if (seg.rep > 0) buildRepBar(seg);
  else $('repBar').innerHTML = '';
}

function buildRepBar(seg) {
  const phases = tl.segments.filter(x => x.set === seg.set && x.rep === seg.rep);
  const total = phases.reduce((a, x) => a + x.seconds, 0);
  $('repBar').innerHTML = phases.map(x =>
    `<span style="flex:${(x.seconds / total).toFixed(3)}" data-start="${x.startAt}"></span>`).join('');
}

function render(e) {
  const seg = tl.segments[segIdx];
  const remaining = Math.ceil(seg.startAt + seg.seconds - e);
  $('phaseWord').textContent = seg.kind === 'await' ? STRINGS.rest.toUpperCase() : seg.label.toUpperCase();
  $('bigNum').textContent = seg.kind === 'await' ? '' : String(Math.max(remaining, 1));
  $('setCounter').textContent = `Set ${seg.set} / ${settings.sets}`;
  $('repCounter').textContent = seg.rep > 0
    ? `Rep ${seg.rep} / ${settings.reps}`
    : (seg.kind === 'leadin' ? STRINGS.getReady : STRINGS.rest);
  document.querySelectorAll('#repBar span').forEach(sp => {
    const st = Number(sp.dataset.start);
    sp.classList.toggle('current', seg.startAt === st);
    sp.classList.toggle('done', st < seg.startAt);
  });
}

function finishWorkout() {
  running = false;
  cancelAnimationFrame(raf);
  releaseWakeLock();
  document.body.dataset.screen = 'done';
  $('doneSummary').textContent =
    `${settings.sets} × ${settings.reps} @ ${settings.tempo.join('-')}`;
}

function stopWorkout() {
  running = false; paused = false; awaiting = false;
  cancelAnimationFrame(raf);
  cancelSpeech();
  releaseWakeLock();
  document.body.dataset.screen = 'setup';
  document.body.dataset.phase = 'leadin';
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !running) return;
  requestWakeLock();
  const e = elapsed();
  while (cueIdx < tl.cues.length && tl.cues[cueIdx].at < e - 1) cueIdx++;
});

$('againBtn').addEventListener('click', startWorkout);
$('backBtn').addEventListener('click', () => { document.body.dataset.screen = 'setup'; document.body.dataset.phase = 'leadin'; });
```

- [ ] **Step 2: Verify a full run in a browser**

Reload `http://localhost:8080`. Set reps 2, sets 2, rest 15, lead-in 5, tempo 3-1-1-2. Tap START and verify: navy "GET READY" with 3-2-1 voice; background flips blue DOWN (3-count) → dark HOLD → red UP → dark HOLD with clicks at every boundary; "Last rep" spoken on rep 2; "Rest" screen shows +30 s / Start now buttons and counts down 15 with final "3, 2, 1"; set 2 starts by itself; ends on the DONE screen with "2 × 2 @ 3-1-1-2" and the spoken done line. "Again" reruns; "Back" returns to setup. Then set rest 0, sets 2: after set 1 the screen holds on REST with no countdown (await state — the Start-now button will gain its await behavior in Task 7).

- [ ] **Step 3: Sanity-check timing against a stopwatch**

One rep of 3-1-1-2 is 7 s; 2 reps + 15 rest + 2 reps + 5 lead-in = 47 s total. Time a full run with a stopwatch — it must land within ~0.5 s.

- [ ] **Step 4: Commit**

```bash
git add app.js
git commit -m "feat: run loop plays timeline with phase colors, voice, clicks, wake lock"
```

---

### Task 6: Pause, resume, and End confirm

**Files:**
- Modify: `app.js`

**Interfaces:**
- Consumes: runtime state from Task 5 (`tl, segIdx, cueIdx, startMs, shiftMs, running, paused`), `stopWorkout()`, `STRINGS.paused/tapResume/endConfirm`.
- Produces: tap-anywhere pause during phase segments; resume = spoken "3, 2, 1" then the current rep restarts from its first phase; End button → confirm overlay → `stopWorkout()`.

- [ ] **Step 1: Add pause/resume/end to `app.js`**

Append:

```js
let resumeTimer = 0;

function pauseWorkout() {
  paused = true;
  cancelSpeech();
  $('overlayWord').textContent = STRINGS.paused.toUpperCase();
  $('overlayHint').textContent = STRINGS.tapResume;
  $('confirmBtns').hidden = true;
  $('overlay').hidden = false;
}

function repStartInfo() {
  const seg = tl.segments[segIdx];
  if (seg.rep > 0) {
    const firstIdx = tl.segments.findIndex(x => x.set === seg.set && x.rep === seg.rep);
    return { idx: firstIdx, at: tl.segments[firstIdx].startAt };
  }
  return { idx: segIdx, at: seg.startAt };
}

function resumeWorkout() {
  const { idx, at } = repStartInfo();
  let n = 3;
  $('overlayHint').textContent = '';
  const step = () => {
    if (!running) return;
    if (n > 0) {
      $('overlayWord').textContent = String(n);
      say(String(n));
      n--;
      resumeTimer = setTimeout(step, 1000);
    } else {
      $('overlay').hidden = true;
      segIdx = idx;
      cueIdx = tl.cues.findIndex(c => c.at >= at);
      if (cueIdx < 0) cueIdx = tl.cues.length;
      shiftMs = performance.now() - startMs - at * 1000;
      paused = false;
      onSegment(tl.segments[segIdx]);
    }
  };
  step();
}

$('run').addEventListener('click', (ev) => {
  if (!running || awaiting) return;
  if (ev.target.closest('#endBtn') || ev.target.closest('#restControls') || ev.target.closest('#overlay')) return;
  const seg = tl.segments[segIdx];
  if (seg.kind === 'rest') return;
  if (!paused) pauseWorkout();
});

$('overlay').addEventListener('click', (ev) => {
  if (ev.target.closest('#confirmBtns')) return;
  if (paused && $('confirmBtns').hidden && $('overlayHint').textContent === STRINGS.tapResume) resumeWorkout();
});

$('endBtn').addEventListener('click', () => {
  if (!paused) { paused = true; cancelSpeech(); }
  clearTimeout(resumeTimer);
  $('overlayWord').textContent = STRINGS.endConfirm;
  $('overlayHint').textContent = '';
  $('confirmBtns').hidden = false;
  $('overlay').hidden = false;
});

$('confirmEnd').addEventListener('click', () => { $('overlay').hidden = true; stopWorkout(); });
$('keepGoing').addEventListener('click', () => {
  $('confirmBtns').hidden = true;
  $('overlayWord').textContent = STRINGS.paused.toUpperCase();
  $('overlayHint').textContent = STRINGS.tapResume;
});
```

- [ ] **Step 2: Verify in a browser**

Start a run. Mid-rep, tap the screen: PAUSED overlay appears, speech stops. Tap again: spoken "3, 2, 1" then the current rep restarts from its first phase (background and counts replay from the rep's top). Tap End: "End set?" with End / Keep going; Keep going returns to the paused overlay; End returns to Setup. Verify tapping +30 s / Start now during rest does NOT pause.

- [ ] **Step 3: Commit**

```bash
git add app.js
git commit -m "feat: tap-to-pause with rep-restart resume and end confirm"
```

---

### Task 7: Rest controls, await mode, done polish

**Files:**
- Modify: `app.js`

**Interfaces:**
- Consumes: Task 5 state (`awaiting, awaitStartMs, shiftMs, segIdx, tl`), Task 3 elements (`#plus30Btn, #startNowBtn`), `STRINGS.startSet`.
- Produces: +30 s extends the current rest (clamped to the rest's start); Start now skips remaining rest; in await mode (rest = 0) the Start-now button reads "Start set N" and releases the freeze.

- [ ] **Step 1: Add rest controls to `app.js`**

Append:

```js
$('plus30Btn').addEventListener('click', (ev) => {
  ev.stopPropagation();
  const seg = tl.segments[segIdx];
  if (seg.kind !== 'rest') return;
  const e = elapsed();
  const newE = Math.max(seg.startAt, e - 30);
  shiftMs += (e - newE) * 1000;
});

$('startNowBtn').addEventListener('click', (ev) => {
  ev.stopPropagation();
  const seg = tl.segments[segIdx];
  if (seg.kind === 'rest') {
    const e = elapsed();
    shiftMs -= (seg.startAt + seg.seconds - e) * 1000;
  } else if (seg.kind === 'await') {
    shiftMs += performance.now() - awaitStartMs;
    awaiting = false;
  }
});
```

In `onSegment`, extend the await branch to label the button:

```js
  if (seg.kind === 'await') {
    awaiting = true;
    awaitStartMs = performance.now();
    $('startNowBtn').textContent = STRINGS.startSet(seg.set + 1);
    $('plus30Btn').hidden = true;
  } else if (seg.kind === 'rest') {
    $('startNowBtn').textContent = STRINGS.startNow;
    $('plus30Btn').hidden = false;
  }
```

Also in `render`, show remaining rest as the big number for rest segments (it already does via `remaining`) and verify await shows the button instead of a number.

- [ ] **Step 2: Verify in a browser**

With rest 30: during rest tap +30 s — the countdown jumps up by 30 (never above the full elapsed rest position); tap Start now — the next set starts immediately with its first phase. With rest 0, sets 2: after set 1 the screen freezes on REST with a "Start set 2" button and no +30 s; tapping it starts set 2. Timing after both operations stays beat-accurate (counts land on the click).

- [ ] **Step 3: Run all engine tests still green**

Run: `node --test tests/`
Expected: all PASS (engine untouched, this is a regression check)

- [ ] **Step 4: Commit**

```bash
git add app.js
git commit -m "feat: rest +30s / start-now and manual await mode for rest=0"
```

---

### Task 8: PWA — manifest, service worker, icon, offline

**Files:**
- Create: `manifest.webmanifest`, `sw.js`, `assets/icon.svg`
- Modify: `index.html` (manifest link + SW registration), `app.js` (SW registration line)

**Interfaces:**
- Consumes: all shipped files (cache list must match the real file set).
- Produces: installable PWA that loads offline after first visit.

- [ ] **Step 1: Create `assets/icon.svg`**

```xml
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="96" fill="#0e1433"/>
  <g stroke="#ffffff" stroke-width="6" fill="none" opacity="0.25">
    <line x1="0" y1="0" x2="512" y2="512"/><line x1="512" y1="0" x2="0" y2="512"/>
    <line x1="256" y1="0" x2="256" y2="512"/><line x1="0" y1="256" x2="512" y2="256"/>
    <circle cx="256" cy="256" r="110"/><circle cx="256" cy="256" r="200"/>
  </g>
  <text x="256" y="300" text-anchor="middle" font-family="Arial Black, sans-serif"
        font-size="150" font-weight="900" fill="#E24B4A">T</text>
</svg>
```

- [ ] **Step 2: Create `manifest.webmanifest`**

```json
{
  "name": "TEMPO",
  "short_name": "TEMPO",
  "start_url": "./",
  "display": "standalone",
  "background_color": "#0e1433",
  "theme_color": "#0e1433",
  "icons": [{ "src": "assets/icon.svg", "sizes": "any", "type": "image/svg+xml", "purpose": "any" }]
}
```

- [ ] **Step 3: Create `sw.js`**

```js
const CACHE = 'tempo-v1';
const ASSETS = ['./', './index.html', './styles.css', './theme.css', './theme.js',
  './engine.js', './speech.js', './app.js', './manifest.webmanifest', './assets/icon.svg'];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE).then(async (c) => {
      await c.addAll(ASSETS);
      await c.add('./assets/Bangers.woff2').catch(() => {});
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request)));
});
```

- [ ] **Step 4: Wire into the page**

In `index.html` `<head>`, after the theme-color meta, add:

```html
  <link rel="manifest" href="manifest.webmanifest">
  <link rel="apple-touch-icon" href="assets/icon.svg">
```

At the bottom of `app.js`, add:

```js
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js');
```

- [ ] **Step 5: Best-effort iOS home-screen PNG (OK to skip on failure)**

```bash
qlmanage -t -s 180 assets/icon.svg -o assets/ 2>/dev/null && mv assets/icon.svg.png assets/apple-touch-icon.png 2>/dev/null || echo "PNG icon skipped"
```

If `assets/apple-touch-icon.png` was created, change the apple-touch-icon link to point at it and add it to `ASSETS` in `sw.js`.

- [ ] **Step 6: Verify offline**

Serve, load `http://localhost:8080` once, check DevTools → Application → Service Workers shows `sw.js` active. Stop the server (`Ctrl-C`), reload the page: the app still loads and a full run works (voice, colors, clicks — everything is local). Restart the server for any further work.

- [ ] **Step 7: Run the full test suite one last time**

Run: `node --test tests/`
Expected: all PASS

- [ ] **Step 8: Commit**

```bash
git add manifest.webmanifest sw.js assets/ index.html app.js
git commit -m "feat: installable offline PWA (manifest, service worker, icon)"
```

---

## Final acceptance (manual, after all tasks)

1. `node --test tests/` — all green.
2. Desktop browser: full 2×2 run with rest 15 matches the spec's voice script word-for-word.
3. iPhone Safari (same Wi-Fi: `http://<mac-ip>:8080`): audio unlocks on START, screen stays awake during a set, Add to Home Screen installs with the TEMPO icon, and the installed app runs a set offline.
4. Field test at the gym drives v1.1 tweaks.
