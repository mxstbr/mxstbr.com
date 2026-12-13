import { MAX_SPEED, type Run } from './physics'
import { clamp, smooth, type Prop } from './mountain'

// Synthesize the impacts once. Wet snow gives in little clumps, then
// releases air through a film of water. Dry crust fractures in a much
// shorter, brighter cascade. No per-frame buffer or node creation.
function grains(context: AudioContext, wet: boolean) {
  // The highest grain is below 5 kHz. A 24 kHz source preserves
  // that texture even at the highest playback rate.
  const rate = 24000
  const data = context.createBuffer(1, rate * 2.5, rate)
  const samples = data.getChannelData(0)
  for (let i = 0; i < (wet ? 875 : 2960); i++) {
    const at = Math.floor(Math.random() * samples.length)
    const life = wet
      ? 0.018 + 0.061 * Math.random()
      : 0.002 + 0.021 * Math.random()
    const pitch = wet ? 170 + Math.random() * 760 : 1180 + Math.random() * 2900
    const volume = (0.16 + 0.84 * Math.random() ** 2) * (wet ? 0.25 : 0.36)
    let phase = 0,
      last = 0,
      low = 0
    for (let j = 0; j < Math.floor(life * rate); j++) {
      const t = j / (rate * life)
      const envelope = Math.min(1, t * (wet ? 16 : 65)) * (1 - t) ** 3
      const noise = Math.random() * 2 - 1
      phase +=
        (2 * Math.PI * pitch * (wet ? 0.64 + 1.33 * t : 1 - 0.42 * t)) / rate
      low += 0.45 * (noise - low)
      const texture = wet
        ? low * 1.19 + 0.84 * Math.sin(phase)
        : 0.54 * noise + 0.36 * (noise - last) + 0.33 * Math.sin(phase)
      samples[(at + j) % samples.length] += texture * envelope * volume
      last = noise
    }
  }
  // Keep coincident grains from clipping under a full edge load.
  for (let i = 0; i < samples.length; i++)
    samples[i] /= 1 + 2.6 * Math.abs(samples[i])
  return data
}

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
  const bed = context.createGain()
  bed.connect(context.destination)
  let offset = 0
  function channel(
    filterType: BiquadFilterType,
    spatial = false,
    q = 1,
    buffer = data,
  ) {
    const source = context.createBufferSource()
    source.buffer = buffer
    source.loop = true
    const filter = context.createBiquadFilter()
    filter.type = filterType
    filter.Q.value = q
    const volume = context.createGain()
    volume.gain.value = 0
    const stereo = spatial ? context.createStereoPanner() : undefined
    source.connect(filter).connect(volume)
    if (stereo) volume.connect(stereo).connect(bed)
    else volume.connect(bed)
    source.start(0, offset % buffer.duration)
    offset += 0.317
    return (level: number, hz: number, pan = 0, rate = 1) => {
      const now = context.currentTime
      volume.gain.setTargetAtTime(
        level,
        now,
        buffer !== data ? 0.012 : spatial ? 0.026 : 0.07,
      )
      if (buffer !== data) source.playbackRate.setTargetAtTime(rate, now, 0.055)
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
    melt = channel('bandpass', true, 1.4),
    slosh = channel('lowpass', true, -1, grains(context, true)),
    crust = channel('bandpass', true, 1.25, grains(context, false)),
    spindrift = channel('bandpass', true, 1.18),
    whistle = channel('bandpass', true, 18),
    thump = channel('lowpass'),
    pass = channel('bandpass', true),
    sweep = channel('bandpass', true, 1.21),
    pop = channel('lowpass', true, -0.72)
  let score = 0
  function update(p: Run, near: Prop[], cue = false) {
    const speed = p.speed / MAX_SPEED
    const { ice, slush, wind: ridge, bumps, hump } = p.snow
    const gust = ridge * (0.71 + 0.29 * Math.sin(p.d * 0.081 + 0.023 * p.x))
    const edge = clamp(
      p.turnLoad + 0.19 * p.flex + p.braking * 0.62 + p.skid * 0.84,
    )
    wind(
      speed *
        (0.43 + 0.24 * p.rush + 0.13 * p.rebound + 0.32 * gust) *
        (1 - 0.24 * p.turnLoad) *
        (1 - 0.46 * ridge - 0.35 * slush),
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
        (1 - 0.65 * ice - 0.84 * slush - 0.84 * ridge) *
        (1 - 0.91 * depth) *
        (0.069 + 0.122 * edge) *
        (1 + 0.16 * grain),
      920 + speed * 580 + edge * 320 - 180 * depth,
      outside * 0.63,
    )
    // A deep turn throws a broad, muffled rush past the outside ear.
    const plume = clamp(0.37 + 0.8 * edge + 0.2 * p.release + 0.18 * p.rebound)
    powder(
      sliding *
        ((0.15 + 0.84 * plume ** 2) *
          depth *
          (1 - 0.63 * ridge - 0.58 * slush) +
          p.skid * 0.39),
      295 + 135 * speed + 255 * plume + 58 * grain,
      outside,
    )
    // Weight leaves the old outside foot with a low, short compression
    // followed by the brighter swish of the tails across the slope.
    const rhythm = p.rhythm
    const kick = p.snap * (1 - 0.23 * bumps)
    const phase = p.extension
    const transfer = p.releaseSide * (smooth(0.08, 0.86, phase) * 1.49 - 0.79)
    pop(
      kick * (1 - smooth(0.23, 0.6, phase)) * (1.14 + 0.49 * rhythm),
      275 - 150 * phase - 34 * rhythm,
      -0.4 * p.releaseSide,
    )
    sweep(
      kick *
        (0.404 + 0.11 * cut - 0.08 * depth + 0.094 * rhythm) *
        smooth(0.052, 0.283, phase),
      (832 + 1700 * cut + 660 * ice - 419 * depth) *
        (0.61 + phase + 0.16 * rhythm * phase),
      transfer,
    )
    // A hard, narrow rasp over polished ice. Wet granular snow breaks
    // into slower, irregular bursts as the shovels push water aside.
    blade(
      sliding * ice * (0.063 + 0.32 * edge + 0.068 * grain),
      2850 + 1460 * speed + 730 * edge + 350 * grain,
      outside,
    )
    const wake = sliding * Math.sqrt(slush)
    const wash = clamp(
      0.53 + 0.36 * Math.sin(p.distance * 0.534) + 0.26 * grain,
    )
    const surge = clamp(0.16 + 0.67 * edge + 0.62 * p.release + 0.26 * p.impact)
    melt(
      wake * (0.23 + 0.44 * surge) * (0.73 + 0.42 * wash),
      266 + 205 * speed + 328 * wash + 153 * edge,
      outside,
    )
    slosh(
      wake * (0.69 + 0.85 * surge + 0.29 * wash),
      1240 + 1550 * speed + 450 * grain,
      outside,
      0.56 + 0.64 * speed + 0.15 * wash,
    )
    // Windward snow alternates bare, wind-scoured plates and brittle
    // ridges. The crust follows the skis. The crosswind stays aloft.
    const ripples = clamp(0.46 + 1.9 * p.snow.relief + 0.24 * grain)
    const cross =
      p.mountain.sunlight.side * Math.sin(0.94 * context.currentTime)
    crust(
      sliding * ridge * (0.28 + 0.79 * ripples + 0.72 * edge),
      2020 + 1730 * ripples,
      outside,
      0.65 + 0.52 * speed + 0.16 * edge,
    )
    spindrift(
      gust * (0.105 + 0.075 * speed),
      1780 + 931 * gust + 200 * speed,
      0.84 * cross,
    )
    whistle(
      gust * (1.22 + 0.5 * speed),
      318 + 65 * gust + 24 * speed + 18 * cross,
      -0.76 * cross,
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
    // The old edge supplies its own sound. Reserve the score chime for
    // gate passes, landings and the mogul line.
    const other = p.points - p.carvePoints
    if (!cue && score < other) {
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
    score = other
  }
  return {
    update,
    context,
    rest(quiet: boolean) {
      bed.gain.setTargetAtTime(quiet ? 0 : 1, context.currentTime, 0.068)
    },
  }
}
