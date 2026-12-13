import { MAX_SPEED, type Run } from './physics'
import { clamp, smooth, type Prop } from './mountain'

// Independent, overlapping beds of wind, ski contact and displaced snow.
export function sound(context: AudioContext) {
  const data = context.createBuffer(
    1,
    context.sampleRate * 3,
    context.sampleRate,
  )
  const samples = data.getChannelData(0)
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
  // Read different sections of the loop to keep the layers uncorrelated.
  let offset = 0
  function channel(filterType: BiquadFilterType, spatial = false, q = 1) {
    const source = context.createBufferSource()
    source.buffer = data
    source.loop = true
    const filter = context.createBiquadFilter()
    filter.type = filterType
    filter.Q.value = q
    const volume = context.createGain()
    volume.gain.value = 0
    const stereo = spatial ? context.createStereoPanner() : undefined
    source.connect(filter).connect(volume)
    if (stereo) volume.connect(stereo).connect(context.destination)
    else volume.connect(context.destination)
    source.start(0, offset)
    offset += 0.317
    return (level: number, hz: number, pan = 0) => {
      const now = context.currentTime
      volume.gain.setTargetAtTime(level, now, spatial ? 0.026 : 0.07)
      filter.frequency.setTargetAtTime(hz, now, spatial ? 0.035 : 0.08)
      stereo?.pan.setTargetAtTime(pan, now, 0.032)
    }
  }
  const wind = channel('lowpass'),
    edgeHiss = channel('bandpass', true, 1.55),
    loose = channel('bandpass', true, 0.8),
    powder = channel('lowpass', true, -1),
    rattle = channel('bandpass', true, 2.1),
    blade = channel('bandpass', true, 3.8),
    melt = channel('bandpass', true, 0.73),
    thump = channel('lowpass'),
    pass = channel('bandpass', true)
  let score = 0
  function update(p: Run, near: Prop[]) {
    const speed = p.speed / MAX_SPEED
    const { ice, slush, wind: ridge, bumps, hump } = p.snow
    const gust = ridge * (0.71 + 0.29 * Math.sin(p.d * 0.081 + 0.023 * p.x))
    const edge = clamp(
      p.turnLoad + 0.19 * p.flex + p.braking * 0.62 + p.skid * 0.84,
    )
    wind(
      speed *
        (0.43 + 0.24 * p.rush + 0.13 * p.rebound + 0.32 * gust) *
        (1 - 0.24 * p.turnLoad),
      135 +
        speed * 390 +
        330 * p.rush +
        175 * p.rebound +
        327 * gust +
        45 * Math.sin(context.currentTime * 4),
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
    const outside = -0.62 * p.turn
    // Hard corduroy zips under a loaded edge. The softer, lower band
    // carries the sound of a loose surface through the transition.
    const cut = groomed * (1 - depth)
    const grain = Math.sin(p.distance * 1.73) * Math.sin(p.distance * 0.81)
    edgeHiss(
      sliding *
        cut *
        (0.058 +
          0.219 * edge +
          0.048 * Math.abs(p.chatter) -
          0.058 * p.rebound * edge),
      2040 + speed * 1280 + edge * 860 + 420 * p.flex + 160 * grain,
      outside,
    )
    loose(
      sliding *
        (1 - cut) *
        (1 - 0.65 * ice - 0.49 * slush) *
        (1 - 0.91 * depth) *
        (0.069 + 0.122 * edge) *
        (1 + 0.16 * grain),
      920 + speed * 580 + edge * 320 - 180 * depth,
      outside * 0.63,
    )
    // A deep turn throws a broad, muffled rush past the outside ear.
    const plume = clamp(0.37 + 0.8 * edge + 0.2 * p.release + 0.18 * p.rebound)
    powder(
      sliding * ((0.15 + 0.84 * plume ** 2) * depth + p.skid * 0.39),
      295 + 135 * speed + 255 * plume + 58 * grain,
      outside,
    )
    // A hard, narrow rasp over polished ice. Wet granular snow breaks
    // into slower, irregular bursts as the shovels push water aside.
    blade(
      sliding * ice * (0.063 + 0.32 * edge + 0.068 * grain),
      2850 + 1460 * speed + 730 * edge + 350 * grain,
      outside,
    )
    melt(
      sliding *
        slush *
        (0.15 + 0.18 * edge) *
        (0.81 + 0.33 * grain + 0.19 * Math.sin(p.distance * 0.62)),
      645 + 290 * speed + 145 * grain,
      outside * 0.74,
    )
    // Ruts and flat-ski chatter interrupt the contact with short rasps.
    const rough =
      tracked * clamp(0.55 + 0.55 * grain + 0.36 * Math.sin(p.distance * 2.45))
    rattle(
      sliding * (0.145 * rough * (0.44 + edge) + 0.15 * p.chatter ** 2),
      440 + 810 * speed + 350 * rough,
      0.45 * p.chatter + outside * 0.45,
    )
    thump(
      (p.impact ** 3 +
        0.71 * p.snowImpact +
        0.54 * sliding * bumps * hump ** 3) *
        (0.82 - 0.28 * depth),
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
