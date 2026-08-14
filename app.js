import { STRINGS } from './theme.js';
import { initAudio, say, click, cancelSpeech, speechAvailable } from './speech.js';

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
  $('startsByLabel').textContent = settings.startsBy === 'lift' ? STRINGS.startsLift : STRINGS.startsLower;
  $('startsByHint').textContent = settings.startsBy === 'lift' ? STRINGS.hintLift : STRINGS.hintLower;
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

$('startBtn').addEventListener('click', () => { initAudio(); click(); say('Down'); });

$('appTitle').textContent = STRINGS.appTitle;
renderSetup();

if (!speechAvailable()) $('speechHint').hidden = false;
