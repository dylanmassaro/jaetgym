let ctx = null;
const voiceOk = typeof window !== 'undefined' && 'speechSynthesis' in window;

export function initAudio() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (AC && !ctx) ctx = new AC();
  if (ctx && ctx.state === 'suspended') ctx.resume();
  if (voiceOk) {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0;
    speechSynthesis.speak(u);
  }
}

export function resumeAudio() {
  if (ctx && ctx.state !== 'running') ctx.resume();
  if (voiceOk) speechSynthesis.resume();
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
