// Tiny synthesized sound effects: no audio assets, silently disabled if WebAudio is unavailable.
let ctx = null;

function tone(frequency, duration, type = "sine", gainValue = 0.05, delay = 0) {
  try {
    if (typeof window === "undefined") return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    ctx = ctx || new AudioCtx();
    if (ctx.state === "suspended") ctx.resume();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const start = ctx.currentTime + delay;
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, start);
    gain.gain.setValueAtTime(gainValue, start);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(gain).connect(ctx.destination);
    osc.start(start);
    osc.stop(start + duration);
  } catch {
    /* audio is a nice-to-have */
  }
}

export const playRoll = () => {
  for (let i = 0; i < 7; i += 1)
    tone(140 + Math.random() * 180, 0.06, "square", 0.025, i * 0.09);
};

export const playWin = () => {
  [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.22, "triangle", 0.06, i * 0.1));
};

export const playLose = () => {
  tone(220, 0.25, "sawtooth", 0.035);
  tone(150, 0.35, "sawtooth", 0.035, 0.16);
};
