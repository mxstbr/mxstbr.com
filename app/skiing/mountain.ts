// Terrain coordinates are metres east (x) and metres down the fall line (d).
// Every decision is spatial so revisiting a tile never advances a shared PRNG.
export const CLASSIC = 7043
export const TILE = 32
export const PIPE_LIP = 15
export const regions = [
  'Arlberg Pass',
  'Shirakaba Woods',
  'Granite Cirque',
  'Glacier Park',
  'High Country',
]
export const clamp = (v: number, low = 0, high = 1) =>
  Math.max(low, Math.min(high, v))
export const mix = (a: number, b: number, t: number) => a + (b - a) * t
export function smooth(a: number, b: number, value: number) {
  const t = clamp((value - a) / (b - a))
  return t * t * (3 - 2 * t)
}
export const RESORT = 0,
  WOODS = 1,
  CIRQUE = 2,
  PARK = 3,
  WILD = 4
export const LENGTH = 640
export const BASIN = 768
const cycle = 6 * LENGTH
const apronGrade = 0.183
const faceHeight = [11, 15, 9, 13]
const priorDrop = [0, 11, 26, 35]
const extraDescent = LENGTH * apronGrade + 48
// Tile-local rendering stays close to the origin even many runs below the summit.
export const BASE_GRADE = 0.38
export const SLOPE = BASE_GRADE + extraDescent / cycle

export const trees = ['Pine', 'Fir', 'StonePine', 'Spruce', 'Birch'] as const
export function isTree(model: string) {
  return trees.some((species) => species === model)
}

export type Course = { x: number; start: number; finish: number; gates: number }
export type Prop = {
  course?: Course
  gateX?: number
  model: string
  x: number
  d: number
  y: number
  scale: number
  yaw: number
  radius: number
  top: number
  stretch?: number
}

export type Mountain = ReturnType<typeof mountain>
export function mountain(seed: number) {
  function random(x: number, d: number, salt = 0) {
    let n =
      Math.imul(x, 374761393) ^
      Math.imul(d, 668265263) ^
      Math.imul(seed + salt, 1597334677)
    n = Math.imul(n ^ (n >>> 13), 1274126177)
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296
  }
  function noise(x: number, d: number) {
    const i = Math.floor(x),
      j = Math.floor(d)
    const u = smooth(0, 1, x - i),
      v = smooth(0, 1, d - j)
    return mix(
      mix(random(i, j), random(i + 1, j), u),
      mix(random(i, j + 1), random(i + 1, j + 1), u),
      v,
    )
  }

  // Broad watersheds have their own sequence of biomes. The headwall
  // stays at a shared altitude, but can flatten into a tree-lined pass in
  // the next valley. Keep only the small working set around active tiles.
  function headwall(block: number) {
    if (block === 0 && seed === CLASSIC) return 2
    return 1 + Math.floor((block === 0 ? 3 : 4) * random(block, 91, 39))
  }
  const plans: { valley: number; block: number; areas: number[] }[] = []
  function kind(valley: number, row: number) {
    if (row < 0) return WILD
    const block = Math.floor(row / 6)
    const key = (valley & 7) + ((block & 3) << 3)
    let plan = plans[key]
    if (!plan || plan.valley !== valley || plan.block !== block) {
      const pick = (i: number) => random(valley, block, i + 961)
      const forest = pick(7) < 0.62 ? WOODS : WILD
      // The starting valley always has a backcountry approach and a
      // chance to try every discipline. Shuffle the order on new worlds.
      const opening = valley === 0 && block === 0
      const areas = opening
        ? [WILD, WOODS, RESORT, forest, PARK]
        : [
            WILD,
            WOODS,
            pick(8) < 0.7 ? RESORT : forest,
            forest,
            pick(9) < 0.42 ? PARK : WILD,
          ]
      const keep = opening ? (seed === CLASSIC ? areas.length : 2) : 0
      for (let i = areas.length - 1; i > keep; i--) {
        const j = keep + Math.floor(pick(i) * (i + 1 - keep))
        const area = areas[j]
        areas[j] = areas[i]
        areas[i] = area
      }
      areas.splice(
        headwall(block),
        0,
        valley === 0 || pick(13) < 0.66 ? CIRQUE : WILD,
      )
      if (block === 0 && !opening) areas[0] = pick(4) < 0.68 ? WOODS : WILD
      plan = plans[key] = { valley, block, areas }
    }
    return plan.areas[row % 6]
  }

  function valleyCoord(x: number, d: number) {
    return (
      (x + 167 * (noise(x / 470, d / 306) - 0.5) + 20 * Math.sin(d * 0.009)) /
      BASIN
    )
  }
  function rowCoord(x: number, d: number) {
    const offset =
      96 * (noise(x / 298, d / 390) - 0.5) + 18 * Math.sin(x * 0.012)
    // Keep the complete rim inside the rock biome at both ends.
    const block = Math.floor(d / cycle)
    const mid = block * cycle + (headwall(block) + 0.5) * LENGTH
    const warp =
      0.28 + 0.72 * smooth(LENGTH * 0.5, LENGTH * 0.84, Math.abs(d - mid))
    return (d + warp * offset) / LENGTH
  }
  function region(x: number, d: number) {
    return kind(Math.round(valleyCoord(x, d)), Math.floor(rowCoord(x, d)))
  }

  const sunlight = {
    warmth: smooth(0.45, 0.97, random(91, 2, 720)),
    side: random(91, 3, 730) < 0.5 ? 1 : -1,
  }
  const phase = seed === CLASSIC ? 0 : random(91, 1) * 2 * Math.PI
  function center(lane: number, d: number) {
    const bend =
      10 * Math.sin(d * 0.021 + lane * 17 + phase) * Math.sin(d * 0.008) +
      5 * Math.sin(d * 0.041 + lane * 9 + phase * smooth(0, 60, d))
    const wander = 14 * (noise(lane * 9, d / 74) - 0.5)
    return 96 * lane + mix(bend, 0.72 * bend + wander, smooth(220, 560, d))
  }
  function trail(x: number, d: number) {
    const lane = Math.round(x / 96)
    const across = x - center(lane, d)
    const gap = Math.abs(across)
    const col = valleyCoord(x, d),
      row = rowCoord(x, d) - 0.5
    const a = Math.round(col),
      b = Math.round(row)
    const cx = col < a ? a - 1 : a + 1,
      cy = row < b ? b - 1 : b + 1
    const u = 0.5 * smooth(0.372, 0.5, Math.abs(col - a))
    const v = 0.5 * smooth(0.36, 0.5, Math.abs(row - b))
    const area = kind(a, b),
      neighbor = u ? kind(cx, b) : area,
      below = v ? kind(a, cy) : area
    const corner = u && v ? kind(cx, cy) : area
    function amount(id: number) {
      return (
        (area === id ? (1 - u) * (1 - v) : 0) +
        (neighbor === id ? u * (1 - v) : 0) +
        (below === id ? v * (1 - u) : 0) +
        (corner === id ? u * v : 0)
      )
    }
    const park = amount(PARK),
      powder = amount(WOODS),
      cliffs = amount(CIRQUE)
    const wild = amount(WILD),
      resort = amount(RESORT)
    const width =
      14 +
      park * 6 -
      powder * 9 -
      cliffs * 4 -
      wild * 5 +
      (3 + wild * 9) * (noise(lane * 15, d / 55) - 0.5)
    const groomed =
      (resort + park) * (1 - smooth(width - 1.7, width + 0.6, gap))
    return {
      lane,
      gap,
      across,
      width,
      groomed,
      park,
      pipe: lane % 4 === 0 ? park * park : 0,
      powder,
      cliffs,
      wild,
      resort,
      area,
    }
  }

  // A continuous snowpack drives the texture, edge grip, ski penetration,
  // plumes and sound. Sheltered pockets keep fresh snow even on a busy run.
  function snow(x: number, d: number, surface = trail(x, d)) {
    const { groomed, powder, cliffs, resort, across, park } = surface
    const lee = noise(x / 36 + 61, d / 88)
    const drift = noise(x / 10, d / 28 + 413)
    const traffic = noise(x / 30 + 194, d / 72 + 35)
    const dust = smooth(0.36, 0.92, lee * 0.55 + drift * 0.45)
    const tracked =
      smooth(
        0.38,
        0.72,
        traffic + 0.12 * resort - 0.21 * powder - 0.07 * cliffs,
      ) *
      (1 - 0.59 * groomed) *
      (1 - 0.55 * park)
    const loose = clamp(
      0.17 + 0.46 * dust + 0.55 * powder - 0.11 * cliffs - 0.2 * tracked,
      0.095,
      1,
    )
    const depth = mix(loose, 0.018 + 0.135 * dust * dust, groomed)
    return { depth, groomed, tracked, across, powder, pipe: surface.pipe }
  }

  // Share the vertex spacing across a whole row, including bypass gullies.
  function steepRow(d: number) {
    const block = Math.floor(d / cycle)
    return block >= 0 && Math.floor(d / LENGTH) % 6 === headwall(block)
  }

  // Thousands of height samples can lie on one wind lip. Bound the
  // working set explicitly so the cache never grows during a long run.
  const features: ReturnType<typeof makeFeature>[] = []
  function feature(lane: number, row: number) {
    const key = (lane & 7) + ((row & 7) << 3)
    const stored = features[key]
    if (stored?.lane === lane && stored.row === row) return stored
    return (features[key] = makeFeature(lane, row))
  }
  function makeFeature(lane: number, row: number) {
    const first = lane === 0 && row === 0
    const d =
      row * 112 +
      (first
        ? seed === CLASSIC
          ? 64
          : 61 + Math.floor(random(1, 0, 85) * 18)
        : 39 + Math.floor(random(lane, row, 55) * 38))
    const x = first
      ? 0
      : Math.round(center(lane, d) + (random(lane, row, 27) - 0.5) * 15)
    const type = region(x, d)
    // Wind lips are wide, irregular rolls of snow. Only the park has
    // constructed kickers, flags or a halfpipe.
    const natural = type === WILD
    const active =
      (type === PARK || (natural && (first || random(lane, row, 1) > 0.76))) &&
      region(x, d + 44) === type &&
      region(x, d - 19) === type
    const width = natural
      ? 9 + 6 * random(lane, row, 99)
      : 3.8 + random(lane, row, 99) * 2
    return {
      lane,
      row,
      x,
      d,
      width,
      height: natural ? 2.45 : 4.4,
      active,
      natural,
    }
  }

  // Every cirque loses the same total elevation, even in the bypass gullies.
  // The lip can wander laterally without adding a mound on either side.
  function cliffBand(x: number, block: number, band: number) {
    const id = block * 4 + band
    const start = block * cycle + headwall(block) * LENGTH
    const lip =
      start +
      band * 160 +
      80 +
      8 * Math.sin(x * 0.055 + id * 4) +
      13 * (noise(x / 19, id + 87) - 0.5) +
      3 * (noise(x / 5, id + 33) - 0.5) +
      12 * (random(block, band, 112) - 0.5)
    const traverse =
      x + 11 * Math.sin(id * 5.34) + 16 * (noise(x / 60, id + 18) - 0.5)
    const apron = Math.abs(traverse - Math.round(traverse / 96) * 96)
    const coord = valleyCoord(x, lip)
    const valley = Math.round(coord)
    const row = block * 6 + headwall(block)
    const face =
      kind(valley, row) === CIRQUE
        ? 1 - smooth(0.375, 0.49, Math.abs(coord - valley))
        : 0
    const exposure = (1 - smooth(19, 41, apron)) * face
    return { lip, exposure, depth: faceHeight[band] }
  }

  function profile(x: number, d: number) {
    if (d < 0) return -BASE_GRADE * d
    const block = Math.floor(d / cycle)
    const approach = d - block * cycle - headwall(block) * LENGTH
    const initial = -BASE_GRADE * d - block * extraDescent
    if (approach <= 0) return initial
    if (approach >= LENGTH) return initial - extraDescent
    const band = Math.floor(approach / 160)
    const { lip, exposure, depth } = cliffBand(x, block, band)
    const drop = mix(
      smooth(-55, 55, d - lip),
      smooth(-0.5, 1.55, d - lip),
      exposure,
    )
    return initial - approach * apronGrade - priorDrop[band] - depth * drop
  }

  function rampMask(width: number, offset: number) {
    return 1 - smooth(width * 0.62, width + 3, Math.abs(offset))
  }

  // Check the entire contact step. A time-filtered ground velocity can
  // point into the last metre of a rising ramp at high speed.
  function parkTakeoff(
    x: number,
    d: number,
    dx: number,
    dd: number,
    cover: ReturnType<typeof snow>,
  ) {
    const f = feature(Math.round(x / 96), Math.floor(d / 112))
    if (f.active && !f.natural && d <= f.d && d + dd > f.d) {
      const fraction = (f.d - d) / dd
      const lipX = x + fraction * dx
      if (rampMask(f.width, lipX - f.x) > 0.12) {
        return { x: lipX, d: f.d, fraction, wall: 0, across: 0 }
      }
    }

    const gap = Math.abs(cover.across)
    if (
      cover.pipe < 0.55 ||
      gap > PIPE_LIP ||
      gap + Math.abs(dx) + dd < PIPE_LIP
    )
      return
    const wall = Math.sign(cover.across)
    const across = trail(x + dx, d + dd).across * wall - gap
    if (gap + across <= PIPE_LIP) return
    const fraction = (PIPE_LIP - gap) / across
    return {
      x: x + dx * fraction,
      d: d + dd * fraction,
      fraction,
      wall,
      across,
    }
  }

  function atKicker(x: number, d: number) {
    const f = feature(Math.round(x / 96), Math.floor(d / 112))
    return f.active && Math.abs(f.d - d) < 2 && Math.abs(x - f.x) < f.width
  }

  // Blend the summit into the first roll. Anchor it to the real terrain
  // below so the initial pitch can't flatten out on an unlucky seed.
  const runIn = 40
  const openingGrade = 0.45
  const summit: number = height(0, runIn) + openingGrade * runIn
  function height(x: number, d: number, surface = trail(x, d)) {
    const { lane, gap, groomed, pipe, powder, cliffs, wild } = surface
    const rolling =
      5 * (noise(x / 58, d / 59) - 0.5) + 1.4 * (noise(x / 19, d / 24) - 0.5)
    const rough =
      (noise(x / 8, d / 9) - 0.5) * 0.65 + (noise(x / 3, d / 5) - 0.5) * 0.15
    const bank = smooth(10, 35, gap) * (1 - groomed)
    let y =
      profile(x, d) +
      // Broad pitches break into shorter rolls, with a slightly different
      // rhythm on each mountain. Their bounded heights keep distant tiles aligned.
      2.48 * Math.cos(d * 0.033) +
      0.54 * Math.sin(d * 0.056 + phase) +
      rolling * (1 - 0.89 * groomed) +
      rough * (1 - 0.988 * groomed) +
      bank *
        (1.65 + noise(x / 34, d / 46) * (3 + cliffs * 2 + powder)) *
        (1 - 0.8 * wild)
    // Wind-shaped bowls span several lines in the open backcountry.
    y +=
      wild *
      (9 * (noise(x / 67, d / 108) - 0.5) + 2.9 * (noise(x / 14, d / 31) - 0.5))
    // Low powder pillows in the woods leave room to link turns.
    y += powder * (0.35 + bank * 1.1) * (noise(x / 12, d / 13) - 0.5)
    y +=
      powder *
      (0.18 + 0.55 * bank) *
      smooth(0.34, 0.89, noise(x / 5 + 62, d / 6))
    // A curved transition rises all the way to the lip. Only the outer
    // deck flattens and feathers into the mountain.
    if (pipe > 0) {
      const wall = clamp((gap - 4) / (PIPE_LIP - 4))
      y +=
        pipe *
        5.6 *
        wall ** 2 *
        (0.25 + 0.75 * wall) *
        (1 - smooth(17, 29, gap))
    }
    const f = feature(lane, Math.floor(d / 112))
    const t = d - f.d
    if (f.active && f.natural) {
      const dx = (x - f.x) / f.width
      const along = t - 1.8 * dx + 2.4 * dx * dx
      const roll = smooth(-15, 0, along) * (1 - smooth(0, 7, along))
      y += f.height * roll * (1 - smooth(0.15, 1, Math.abs(dx)))
    } else if (
      f.active &&
      Math.abs(x - f.x) < f.width + 3 &&
      t >= -13 &&
      t <= 6
    ) {
      const mask = rampMask(f.width, x - f.x)
      const rise = Math.pow(clamp(1 + t / 13), 2)
      y += mask * f.height * rise * (1 - smooth(0, 6, t))
    }
    if (Math.abs(d) < runIn && Math.abs(x) < runIn)
      return mix(
        summit - openingGrade * d,
        y,
        smooth(4, runIn, Math.hypot(x, d)),
      )
    return y
  }

  // A race occupies one piste in a selected resort, never all the groomers.
  // Leave a free traverse on both sides of each arch.
  function course(valley: number, row: number): Course | undefined {
    const first = valley === 0 && row < 6
    if (
      kind(valley, row) !== RESORT ||
      (!first && random(valley, row, 220) > 0.45)
    )
      return
    const start = row * LENGTH + 123 + Math.floor(random(valley, row, 224) * 28)
    const offset =
      seed === CLASSIC && first
        ? 0
        : Math.round((random(valley, row, 227) - 0.5) * 4)
    return {
      x: valley * BASIN + 96 * offset,
      start,
      finish: row * LENGTH + 504,
      gates: 8 + Math.floor(3 * random(valley, row, 225)),
    }
  }
  function station(race: Course, index: number) {
    const lane = race.x / 96
    const d = mix(race.start, race.finish, index / (race.gates + 1))
    const bend =
      index === 0 || index > race.gates
        ? 0
        : (index % 2 ? 1 : -1) * (3.75 + random(lane, index, 211) * 2)
    return { x: center(lane, d) + bend, d }
  }

  // One finite lift span per resort, anchored over the ungroomed dividers.
  function lift(x: number, d: number) {
    const valley = Math.round(x / BASIN)
    const row = Math.floor(d / LENGTH)
    if (kind(valley, row) !== RESORT) return
    const line = row * LENGTH + 260
    return { x: valley * BASIN, d: line, y: profile(0, line) + 18 }
  }

  function scatter(tx: number, td: number) {
    const props: Prop[] = []
    function add(
      model: string,
      x: number,
      d: number,
      scale = 1,
      yaw = 0,
      radius = 0,
      top = 0,
      y = height(x, d),
    ) {
      props.push({
        model,
        x,
        d,
        y,
        scale,
        yaw,
        radius: radius * scale,
        top: top * scale,
      })
    }
    // Stagger a single candidate per 8 m cell. Even across tile borders the
    // nearest pair of trunks has a 5 m gap. Leave broad, winding fall lines
    // through the glades between pistes.
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 4; j++) {
        const a = tx * 4 + i,
          b = td * 4 + j
        const pick = (salt: number) => random(a, b, salt)
        const x = a * 8 + 4 + (pick(1) - 0.5) * 3
        const d = b * 8 + 4 + (pick(2) - 0.5) * 3
        const t = trail(x, d)
        if (d < 43 && Math.abs(x) < 24 && d > -18) continue
        if (t.gap < t.width + 2 + 2 * pick(3)) {
          // Low islands of krummholz and exposed rock give open bowls a
          // foreground. Leave the fall line and the wind lips unobstructed.
          if (
            d > 43 &&
            t.wild > 0.8 &&
            Math.abs(x - 96 * t.lane) > 5.8 &&
            pick(91) < 0.27
          ) {
            const f = feature(t.lane, Math.floor(d / 112))
            if (
              f.active &&
              Math.abs(d - f.d) < 22 &&
              Math.abs(x - f.x) < f.width + 1
            )
              continue
            if (pick(92) < 0.33) {
              add(
                'Granite',
                x,
                d,
                0.46 + 0.45 * pick(93),
                pick(94) * 6,
                0.75,
                0.92,
              )
            } else {
              const pine = pick(95) > 0.44
              add(
                pine ? 'StonePine' : 'Fir',
                x,
                d,
                0.19 + 0.28 * pick(93),
                pick(94) * 6,
                0.28,
                9,
              )
              const sapling = props[props.length - 1]
              sapling.stretch = 0.6 + 0.33 * pick(96)
              sapling.top *= sapling.stretch * (pine ? 0.86 : 1)
            }
          }
          continue
        }
        const grove = noise(x / 22, d / 35)
        const glade = Math.floor(x / 96)
        const line =
          96 * glade +
          48 +
          8 * Math.sin(d * 0.033 + glade * 3) +
          11 * (noise(glade, d / 68) - 0.5)
        if (Math.abs(x - line) < 6.6 - 2 * t.powder) continue
        const density =
          0.45 -
          0.24 * t.wild +
          0.28 * t.powder -
          0.24 * t.cliffs -
          0.13 * t.park +
          0.48 * (grove - 0.5)
        if (
          pick(4) > density ||
          (t.cliffs > 0.49 && (t.gap < 14 || Math.abs(x - 96 * t.lane) < 10))
        )
          continue
        const size = (0.58 + 0.67 * pick(6)) * (1 - 0.19 * t.wild)
        // Avoid planting trees on exposed vertical rock.
        if (Math.abs(height(x, d - 2) - height(x, d + 2)) > 4) continue
        if (pick(5) < 0.045 + 0.85 * t.cliffs + 0.29 * t.wild) {
          add(
            'Granite',
            x,
            d,
            size * (0.76 + pick(7) * 1.37 + 1.7 * t.cliffs),
            pick(8) * 6,
            0.78,
            0.96,
          )
        } else {
          const pickTree = pick(9) * 0.84 + noise(x / 20, d / 27) * 0.16
          const species =
            t.powder > 0.5
              ? pickTree < 0.45
                ? 'Birch'
                : pickTree < 0.55
                  ? 'StonePine'
                  : pickTree < 0.93
                    ? 'Fir'
                    : 'Pine'
              : t.wild > 0.5
                ? pickTree < 0.36
                  ? 'StonePine'
                  : pickTree < 0.73
                    ? 'Fir'
                    : 'Spruce'
                : pickTree < 0.06
                  ? 'Birch'
                  : pickTree < 0.36
                    ? 'Spruce'
                    : pickTree < 0.51
                      ? 'StonePine'
                      : pickTree < 0.82
                        ? 'Pine'
                        : 'Fir'
          add(
            species,
            x,
            d,
            size,
            pick(8) * Math.PI * 2,
            species === 'Birch' ? 0.18 : 0.28,
            9,
          )
          const p = props[props.length - 1]
          p.stretch = 0.78 + pick(10) * 0.57
          p.top *=
            p.stretch *
            (species === 'Spruce' ? 1.32 : species === 'StonePine' ? 0.86 : 1)
        }
      }
    // An open saddle with two uneven clusters, never a funnel or gate.
    if (tx === 0 && td === 0) {
      for (const [x, d, s, k] of [
        [-12, 5, 1.11, 1],
        [-16, 11, 1.18, 3],
        [-11, 16, 0.69, 2],
        [-21, 25, 0.94, 1],
        [12, 8, 1.14, 3],
        [16, 13, 0.95, 1],
        [10, 23, 0.84, 2],
        [19, 26, 0.75, 1],
        [-17, 38, 0.81, 2],
      ])
        add(trees[k], x, d, s * (0.89 + 0.24 * random(x, d, 52)), d, 0.27, 9)
      for (const [x, d, s] of [
        [-8, 7, 1.27],
        [15, 10, 1.15],
        [-18, 17, 1.7],
        [20, 20, 1.66],
      ])
        add('Granite', x, d, s, d, 0.8, 0.96)
    }
    const block = Math.floor((td * TILE) / cycle)
    if (steepRow(td * TILE)) {
      const lane = Math.round(tx / 3)
      for (let band = 0; band < 4; band++) {
        const id = block * 4 + band
        for (const side of [-1, 1]) {
          const x = lane * 96 + side * (17 + random(lane, id, side) * 11)
          if (Math.floor(x / TILE) !== tx) continue
          const { lip, depth } = cliffBand(x, block, band)
          if (Math.floor(lip / TILE) !== td || region(x, lip) !== CIRQUE)
            continue
          const width = 3.8 + random(lane, band, side + 33) * 4
          add('Buttress', x, lip - 1, width, side * band * 0.89, 0.83, 1)
          const crag = props[props.length - 1]
          crag.stretch = (0.42 * depth + width * 0.24) / width
          crag.top *= crag.stretch
        }
        // Only exposed drops warrant a marker. A single board sits off
        // the fall line about a second before takeoff, clear of the gullies.
        const side = random(lane, id, 79) < 0.5 ? -1 : 1
        const x = lane * 96 + side * (4.5 + 2 * random(lane, id, 82))
        if (Math.floor(x / TILE) !== tx) continue
        const { lip, exposure } = cliffBand(x, block, band)
        const warning = lip - 32 - 5 * random(lane, id, 80)
        if (exposure > 0.7 && Math.floor(warning / TILE) === td)
          add('CliffWarning', x, warning, 1, -0.1 * side)
      }
    }
    const line = lift(tx * TILE, td * TILE)
    if (
      line &&
      Math.floor(line.d / TILE) === td &&
      Math.abs(tx * TILE + 16 - line.x) <= 240 &&
      (tx * TILE - line.x - 32) % 96 === 0
    ) {
      const x = tx * TILE + 16
      add('Tower', x, line.d, 1, 0, 0.43, line.y - height(x, line.d))
    }
    if (tx % 3 === 0) {
      const lane = tx / 3
      const f = feature(lane, Math.floor((td * TILE) / 112))
      if (f.active && !f.natural && Math.floor(f.d / TILE) === td) {
        for (const side of [-1, 1])
          for (const dist of [1, 8])
            add(
              'Wand',
              f.x + side * f.width * 0.65,
              f.d - dist,
              1,
              side === 1 ? 0 : Math.PI,
            )
      }
      const race = course(
        Math.round(lane / 8),
        Math.floor((td * TILE) / LENGTH),
      )
      if (race && race.x === lane * 96) {
        for (let i = 0; i <= race.gates + 1; i++) {
          const { x, d } = station(race, i)
          if (Math.floor(d / TILE) !== td) continue
          if (i === 0 || i > race.gates) {
            add(i === 0 ? 'Start' : 'Finish', x, d)
            props[props.length - 1].course = race
          } else
            for (const s of [-1, 1]) {
              add(i % 2 ? 'RedGate' : 'BlueGate', x + s * 5.8, d)
              const gate = props[props.length - 1]
              gate.course = race
              gate.gateX = x
            }
        }
      }
    }
    return props
  }
  return {
    seed,
    sunlight,
    random,
    noise,
    trail,
    snow,
    steepRow,
    region,
    height,
    profile,
    cliffBand,
    atKicker,
    parkTakeoff,
    course,
    station,
    lift,
    scatter,
  }
}
