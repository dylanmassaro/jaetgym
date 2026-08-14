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
        if (first && lastRep && reps > 1) cues.push({ at: t, text: s.lastRep });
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

  return { segments, cues, totalSeconds: t };
}
