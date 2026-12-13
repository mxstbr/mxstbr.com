import type { Run } from './physics'

// Layer low, turbulent wind with the higher hiss of the skis' edges.
export function sound(context: AudioContext) {
  const data = context.createBuffer(
    1,
    context.sampleRate * 3,
    context.sampleRate,
  )
  const samples = data.getChannelData(0)
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
  function channel(filterType: BiquadFilterType) {
    const source = context.createBufferSource()
    source.buffer = data
    source.loop = true
    const filter = context.createBiquadFilter()
    filter.type = filterType
    const volume = context.createGain()
    volume.gain.value = 0
    source.connect(filter).connect(volume).connect(context.destination)
    source.start()
    return (level: number, hz: number) => {
      volume.gain.setTargetAtTime(level, context.currentTime, 0.07)
      filter.frequency.setTargetAtTime(hz, context.currentTime, 0.08)
    }
  }
  const wind = channel('lowpass'),
    carve = channel('bandpass'),
    powder = channel('lowpass'),
    thump = channel('lowpass')
  let score = 0
  function update(p: Run) {
    const speed = p.speed / 41
    const edge = p.turnLoad + p.braking * 0.62 + p.skid * 0.84
    wind(
      speed * 0.55,
      150 + speed * 440 + 45 * Math.sin(context.currentTime * 4),
    )
    const { depth, groomed, tracked } = p.snow
    const sliding = p.airborne ? 0 : speed
    const chatter = tracked * Math.sin(p.distance * 1.35) * 0.16
    carve(
      sliding *
        (0.043 + 0.13 * edge) *
        (0.94 + 0.3 * groomed - 0.68 * depth + chatter),
      1440 + edge * 970 + 580 * groomed - p.skid * 1420,
    )
    powder(
      sliding * ((0.16 + 0.38 * edge) * depth + p.skid * 0.39),
      465 + 120 * speed + 180 * edge,
    )
    thump(
      (p.impact ** 3 + 0.71 * p.snowImpact) * (0.82 - 0.28 * depth),
      185 - p.skid * 49,
    )
    if (score < p.points) {
      const chime = context.createOscillator()
      const env = context.createGain()
      const now = context.currentTime
      chime.frequency.value = 740
      chime.frequency.setValueAtTime(1110, now + 0.075)
      env.gain.value = 0.047
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.32)
      chime.connect(env).connect(context.destination)
      chime.start()
      chime.stop(now + 0.35)
    }
    score = p.points
  }
  return { update, context }
}
