import type { Stamp } from './discoveries'

// One-shot physical cues have a fast attack and an exponential ring-out.
// They live outside the snow bus, which fades down while a guest stops.
export function chime(ctx: AudioContext | undefined, id: Stamp, hit = 0) {
  if (!ctx || ctx.state !== 'running') return
  const t = ctx.currentTime
  function note(
    from: number,
    to: number,
    life: number,
    gain: number,
    delay = 0,
    attack = 0.012,
  ) {
    const start = t + delay
    const voice = ctx!.createOscillator(),
      envelope = ctx!.createGain()
    voice.frequency.setValueAtTime(from, start)
    voice.frequency.exponentialRampToValueAtTime(to, start + life * 0.618)
    envelope.gain.setValueAtTime(0, start)
    envelope.gain.linearRampToValueAtTime(gain, start + attack)
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + life)
    voice.connect(envelope).connect(ctx!.destination)
    voice.start(start)
    voice.stop(start + life + 0.04)
  }
  const scale = [392, 493.88, 587.33, 659.26, 783.99, 987.77]
  if (hit && id === 'bells') {
    const pitch = scale[(hit - 1) % 6]
    for (const [multiple, gain, life] of [
      [1, 0.11, 1.67],
      [2.1, 0.047, 1.11],
      [2.76, 0.029, 0.51],
      [4.05, 0.015, 0.48],
    ]) {
      note(pitch * multiple, pitch * multiple * 0.992, life, gain)
    }
  } else if (hit && id === 'bubbles') note(610, 1680, 0.19, 0.12)
  else if (hit && id === 'caps') note(135, 892, 0.49, 0.145)
  else if (hit && id === 'pins') {
    for (let i = 0; i < 7; i++) note(230 + i * 61, 89, 0.17, 0.062, i * 0.037)
  } else if (id === 'train') {
    for (const delay of [0.49, 1.43])
      for (const f of [323, 385, 515])
        note(f, f * 1.08, 1.86, 0.058, delay, 0.33)
  } else if (id === 'whale') {
    note(147, 385, 3, 0.084, 0.62, 0.95)
    note(315, 125, 2.78, 0.067, 1.88, 0.351)
  } else if (id === 'mill' || id === 'ducks') {
    for (const delay of [0.24, 1.12]) {
      note(661, 624, 0.34, 0.081, delay, 0.047)
      note(537, 482, 0.48, 0.071, delay + 0.227, 0.051)
    }
  } else if (id === 'aurora' || id === 'moon' || id === 'orbit') {
    const chord = [196, 294, 392, 493.88, 587.33]
    chord.forEach((f, i) => note(f, f * 1.007, 4.3, 0.046, i * 0.36, 0.69))
  } else if (id === 'onsen' || id === 'lodge') {
    note(856, 823, 0.68, 0.079)
    note(1176, 1167, 0.71, 0.048, 0.105)
    if (hit)
      for (let i = 0; i < 6; i++)
        note(214 + i * 41, 634, 0.142, 0.036, 0.2 + 0.073 * i)
  } else {
    const first = scale[hit % scale.length]
    note(first, first, 1.002, 0.069)
    note(first * 1.5, first * 1.5, 0.864, 0.064, 0.105)
    note(first * 2, first * 2, 1.4, 0.045, 0.233)
  }
}
