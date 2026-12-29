// Tiny synthesized sounds for sprint poker. Off until someone turns them on.
let ctx
function note(freq, at, length, type = 'sine', volume = 0.08) {
  ctx ||= new AudioContext()
  const t = ctx.currentTime + at
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = type
  osc.frequency.value = freq
  gain.gain.setValueAtTime(volume, t)
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length)
  osc.connect(gain).connect(ctx.destination)
  osc.start(t)
  osc.stop(t + length)
}
export const sounds = {
  card: () => note(320, 0, 0.07, 'triangle'),
  tick: () => note(620, 0, 0.09, 'square', 0.03),
  reveal: () => [0, 0.06, 0.12].forEach((t) => note(420 + t * 1500, t, 0.09, 'triangle')),
  agree: () => [523, 659, 784, 1047].forEach((f, i) => note(f, i * 0.09, 0.5)),
  nudge: () => [0, 0.14, 0.5, 0.64].forEach((t) => note(1040, t, 0.35, 'sine', 0.07)),
  hit: () => note(150, 0, 0.12, 'triangle', 0.12),
}
