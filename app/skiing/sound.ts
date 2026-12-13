import { MAX_SPEED, type Run } from './physics'
import { clamp, smooth, type Prop } from './mountain'

// Layer low, turbulent wind with the higher hiss of the skis' edges.
export function sound(context: AudioContext) {
  const data = context.createBuffer(
    1,
    context.sampleRate * 3,
    context.sampleRate,
  )
  const samples = data.getChannelData(0)
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
  function channel(filterType: BiquadFilterType, spatial = false) {
    const source = context.createBufferSource()
    source.buffer = data
    source.loop = true
    const filter = context.createBiquadFilter()
    filter.type = filterType
    const volume = context.createGain()
    volume.gain.value = 0
    const stereo = spatial ? context.createStereoPanner() : undefined
    source.connect(filter).connect(volume)
    if (stereo) volume.connect(stereo).connect(context.destination)
    else volume.connect(context.destination)
    source.start(0, spatial ? 1.5 : 0)
    return (level: number, hz: number, pan = 0) => {
      const now = context.currentTime
      volume.gain.setTargetAtTime(level, now, spatial ? 0.026 : 0.07)
      filter.frequency.setTargetAtTime(hz, now, spatial ? 0.035 : 0.08)
      stereo?.pan.setTargetAtTime(pan, now, 0.032)
    }
  }
  const wind = channel('lowpass'),
    carve = channel('bandpass'),
    powder = channel('lowpass'),
    thump = channel('lowpass'),
    pass = channel('bandpass', true)
  let score = 0
  function update(p: Run, near: Prop[]) {
    const speed = p.speed / MAX_SPEED
    const edge = p.turnLoad + p.braking * 0.62 + p.skid * 0.84
    wind(
      speed * (0.49 + 0.22 * p.rush),
      135 + speed * 390 + 330 * p.rush + 45 * Math.sin(context.currentTime * 4),
    )
    // Locate the nearest passing trunk or rock in ski coordinates. The
    // hiss drops in pitch as it passes and stays on that side of the mix.
    const side = Math.sin(p.yaw),
      forward = Math.cos(p.yaw)
    let proximity = 0,
      pan = 0,
      approach = 0
    for (const prop of near) {
      if (!prop.radius) continue
      const dx = prop.x - p.x,
        dd = prop.d - p.d
      if (Math.abs(dx) > 10 || Math.abs(dd) > 10) continue
      const above = Math.max(0, p.y - prop.y - prop.top)
      const distance = Math.sqrt(dx * dx + dd * dd + above * above)
      const strength =
        (1 - smooth(0, 10, distance)) * Math.min(1, prop.scale * 1.6)
      if (strength <= proximity) continue
      proximity = strength
      pan = 0.86 * clamp((dx * forward - dd * side) / 2, -1, 1)
      approach = clamp((dx * side + dd * forward) / 4, -1, 1)
    }
    pass(
      0.48 * proximity * speed ** 2 * (1 - p.skid),
      840 + speed * 260 + approach * 510,
      pan,
    )
    const { depth, groomed, tracked } = p.snow
    const sliding = p.airborne ? 0 : Math.min(1, speed * 1.22)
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
