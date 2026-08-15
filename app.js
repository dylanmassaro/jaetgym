import { STRINGS } from './theme.js';
import { initAudio, say, click, cancelSpeech, speechAvailable, resumeAudio } from './speech.js';
import { buildTimeline } from './engine.js';

const KEY = 'tempo.settings.v1';
const DEFAULTS = { tempo: [3, 1, 1, 2], startsBy: 'lower', reps: 8, sets: 3, rest: 90, leadIn: 5 };
const LIMITS = { tempo: [0, 10], reps: [1, 50], sets: [1, 10], rest: [0, 600] };

let settings = load();

function load() {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) || '{}');
    return { ...DEFAULTS, tempo: [...DEFAULTS.tempo], ...parsed };
  } catch { return { ...DEFAULTS, tempo: [...DEFAULTS.tempo] }; }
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
  $('startsByLabel').textContent = settings.startsBy === 'lift' ? STRINGS.startsLift : STRINGS.startsLower;
  $('startsByHint').textContent = settings.startsBy === 'lift' ? STRINGS.hintLift : STRINGS.hintLower;
  document.querySelectorAll('#leadInSeg button').forEach(b =>
    b.classList.toggle('active', Number(b.dataset.leadin) === settings.leadIn));
  $('startBtn').disabled = settings.tempo.every(v => v === 0);
}

function applyStrings() {
  $('appTitle').textContent = STRINGS.appTitle;
  $('plus30Btn').textContent = STRINGS.plus30;
  $('startNowBtn').textContent = STRINGS.startNow;
  $('tapHint').textContent = STRINGS.tapPause;
  $('endBtn').textContent = STRINGS.end;
  $('keepGoing').textContent = STRINGS.keepGoing;
  $('confirmEnd').textContent = STRINGS.end;
  $('doneWord').textContent = STRINGS.doneWord;
  $('againBtn').textContent = STRINGS.again;
  $('backBtn').textContent = STRINGS.back;
  $('speechHint').textContent = STRINGS.speechHintText;
  $('lbl-down').textContent = STRINGS.labelDown;
  $('lbl-pause1').textContent = STRINGS.labelPause;
  $('lbl-up').textContent = STRINGS.labelUp;
  $('lbl-pause2').textContent = STRINGS.labelPause;
  $('lbl-reps').textContent = STRINGS.labelReps;
  $('lbl-sets').textContent = STRINGS.labelSets;
  $('lbl-rest').textContent = STRINGS.labelRest;
  $('lbl-leadin').textContent = STRINGS.labelLeadIn;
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

$('startBtn').addEventListener('click', startWorkout);

applyStrings();
renderSetup();

if (!speechAvailable()) $('speechHint').hidden = false;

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

function resyncCues() {
  const e = elapsed();
  cueIdx = tl.cues.findIndex(c => c.at >= e);
  if (cueIdx < 0) cueIdx = tl.cues.length;
}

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
  if (Math.abs(elapsed() - seg.startAt) <= 0.25) click();
  document.body.dataset.phase = seg.kind;
  const isRestish = seg.kind === 'rest' || seg.kind === 'await';
  $('restControls').hidden = !isRestish;
  $('tapHint').hidden = isRestish;
  if (seg.kind === 'await') {
    awaiting = true;
    awaitStartMs = performance.now();
    $('startNowBtn').textContent = STRINGS.startSet(seg.set + 1);
    $('plus30Btn').hidden = true;
  } else if (seg.kind === 'rest') {
    $('startNowBtn').textContent = STRINGS.startNow;
    $('plus30Btn').hidden = false;
  }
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
  resumeAudio();
  if (paused || awaiting) return;
  const e = elapsed();
  while (cueIdx < tl.cues.length && tl.cues[cueIdx].at < e - 1) cueIdx++;
});

$('againBtn').addEventListener('click', startWorkout);
$('backBtn').addEventListener('click', () => { document.body.dataset.screen = 'setup'; document.body.dataset.phase = 'leadin'; });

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
  paused = true;
  cancelSpeech();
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

$('plus30Btn').addEventListener('click', (ev) => {
  ev.stopPropagation();
  const seg = tl.segments[segIdx];
  if (seg.kind !== 'rest') return;
  const e = elapsed();
  const newE = Math.max(seg.startAt, e - 30);
  shiftMs += (e - newE) * 1000;
  resyncCues();
});

$('startNowBtn').addEventListener('click', (ev) => {
  ev.stopPropagation();
  const seg = tl.segments[segIdx];
  if (seg.kind === 'rest') {
    const e = elapsed();
    shiftMs -= (seg.startAt + seg.seconds - e) * 1000;
    resyncCues();
  } else if (seg.kind === 'await') {
    if (!awaiting) return;
    shiftMs += performance.now() - awaitStartMs;
    awaiting = false;
    resyncCues();
  }
});

if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js');
