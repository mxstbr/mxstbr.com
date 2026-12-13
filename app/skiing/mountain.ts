import { crest } from './moguls'
import { PIPE_LIP, remaining, rise } from './halfpipe'
export { PIPE_LIP } from './halfpipe'

// Terrain coordinates are metres east (x) and metres down the fall line (d).
// Every decision is spatial so revisiting a tile never advances a shared PRNG.
export const CLASSIC = 7043
export const TILE = 32
// Clear snow between the inner poles, excluding the two 1.54 m panels.
export const GATE_WIDTH = 7.6
const GATE_OFFSET = GATE_WIDTH / 2 + 0.77
export const regions = [
  'Arlberg Pass',
  'Niseko Woods',
  'Granite Cirque',
  'Glacier Park',
  'High Country',
  'Vermont Ice',
  'Summer Glacier',
  'Windward Ridge',
  'Mogul Fields',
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
  WILD = 4,
  ICE = 5,
  SLUSH = 6,
  WIND = 7,
  BUMPS = 8
const naturalAreas = [WILD, WOODS, ICE, SLUSH, WIND, BUMPS]
export const LENGTH = 640
export const BASIN = 768
const cycle = 6 * LENGTH
const apronGrade = 0.183
const faceHeight = [11, 15, 9, 13]
const priorDrop = [0, 11, 26, 35]
const extraDescent = LENGTH * apronGrade + 48
// Tile-local rendering stays close to the origin even many runs below the summit.
export const BASE_GRADE = 0.46
export const SLOPE = BASE_GRADE + extraDescent / cycle

export const trees = [
  'Pine',
  'Fir',
  'StonePine',
  'Spruce',
  'Birch',
  'Maple',
  'FlagPine',
] as const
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

function sample(seed: number, x: number, d: number, salt: number) {
  let n =
    Math.imul(x, 374761393) ^
    Math.imul(d, 668265263) ^
    Math.imul(seed + salt, 1597334677)
  n = Math.imul(n ^ (n >>> 13), 1274126177)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296
}

// Shared by the generator, title screen and saved worlds.
export function openingRegion(seed: number) {
  if (seed === CLASSIC) return WILD
  return naturalAreas[
    Math.floor(sample(seed, 1, 73, 349) * naturalAreas.length)
  ]
}

export type Mountain = ReturnType<typeof mountain>
export function mountain(seed: number) {
  const random = (x: number, d: number, salt = 0) => sample(seed, x, d, salt)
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
    // Continue the summit uphill beyond the spawn point. The boundary
    // warp must never blend in a different biome under the first skis.
    row = Math.max(0, row)
    const block = Math.floor(row / 6)
    const key = (valley & 7) + ((block & 3) << 3)
    let plan = plans[key]
    if (!plan || plan.valley !== valley || plan.block !== block) {
      const pick = (i: number) => random(valley, block, i + 961)
      // Deal the six natural areas across two blocks, so extended runs
      // always visit every surface and each one has a full valley to ski.
      const pair = Math.floor(block / 2)
      const order = naturalAreas.slice()
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(random(valley, pair, 1110 + i) * (i + 1))
        ;[order[i], order[j]] = [order[j], order[i]]
      }
      const opening = valley === 0 && block === 0
      if (valley === 0 && pair === 0) {
        const first = openingRegion(seed)
        const move = (area: number, to: number) => {
          const at = order.indexOf(area)
          ;[order[to], order[at]] = [area, order[to]]
        }
        move(first, 0)
        if (first !== WOODS) move(WOODS, 1)
      }
      const offset = (block % 2) * 3
      const areas = [
        order[offset],
        order[offset + 1],
        opening || pick(8) < 0.7 ? RESORT : order[(offset + 4) % 6],
        order[offset + 2],
        opening || pick(9) < 0.42 ? PARK : order[(offset + 5) % 6],
      ]
      const keep = block === 0 ? 1 : 0
      for (let i = areas.length - 1; i > keep; i--) {
        const j = keep + Math.floor(pick(i) * (i + 1 - keep))
        ;[areas[i], areas[j]] = [areas[j], areas[i]]
      }
      // Retain the original route for saved runs on the classic seed.
      if (valley === 0 && seed === CLASSIC && block === 0)
        areas.splice(
          0,
          areas.length,
          WILD,
          WOODS,
          RESORT,
          pick(7) < 0.62 ? WOODS : WILD,
          PARK,
        )
      if (valley === 0 && seed === CLASSIC && block === 1)
        areas.splice(0, areas.length, ICE, WIND, SLUSH, RESORT, BUMPS)
      areas.splice(
        headwall(block),
        0,
        valley === 0 || pick(13) < 0.66 ? CIRQUE : WILD,
      )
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
      resort = amount(RESORT),
      ice = amount(ICE),
      slush = amount(SLUSH),
      wind = amount(WIND),
      bumps = amount(BUMPS)
    // Spread just the race piste out across the hill. Keep the forest
    // and rough edges beyond the outside panels, including on a traverse.
    const section = Math.floor(d / LENGTH)
    const distance = d - section * LENGTH
    const courseWidth =
      resort && raceLane(Math.round(lane / 8), section) === lane
        ? smooth(5, 90, Math.min(distance, LENGTH - distance))
        : 0
    // A cut pipe is straight down the hill. Bending the center under an
    // airborne skier would move the deck through the outgoing arc.
    const pipe = lane % 4 === 0 ? park * park : 0
    const across =
      x -
      mix(
        center(lane, d),
        lane * 96,
        Math.max(courseWidth, smooth(0, 0.64, pipe), smooth(0.16, 0.82, bumps)),
      )
    const gap = Math.abs(across)
    const width =
      14 +
      13 * courseWidth +
      park * 6 +
      slush * 6 +
      wind * 3 +
      bumps * 6 -
      ice * 4 -
      powder * 9 -
      cliffs * 4 -
      wild * 5 +
      (3 + wild * 9) * (noise(lane * 15, d / 55) - 0.5)
    const groomed =
      Math.max(courseWidth, resort + park) *
      (1 - smooth(width - 1.7, width + 0.6, gap))
    // Straight, regularly cut summer training lanes and softer runouts.
    let hump = 0,
      relief = 0
    const training =
      bumps * (1 - smooth(10, 15, gap)) * smooth(4, 32, Math.abs(d))
    if (training > 0) {
      hump = crest(across, d)
      relief = training * (0.71 * hump - 0.124)
    }
    if (wind > 0) {
      const cross = x + 0.56 * d + 3.1 * noise(x / 16, d / 22)
      relief +=
        wind * (0.16 * Math.sin(0.98 * cross) + 0.074 * Math.sin(1.43 * cross))
    }
    return {
      lane,
      gap,
      across,
      width,
      groomed,
      park,
      pipe,
      powder,
      cliffs,
      wild,
      ice,
      slush,
      wind,
      bumps: training,
      hump,
      relief,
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
        traffic +
          0.12 * resort -
          0.21 * powder -
          0.07 * cliffs +
          0.25 * surface.ice +
          0.22 * surface.bumps +
          0.19 * surface.slush -
          0.28 * surface.wind,
      ) *
      (1 - 0.59 * groomed) *
      (1 - 0.55 * park)
    const loose = clamp(
      0.17 + 0.46 * dust + 0.55 * powder - 0.11 * cliffs - 0.2 * tracked,
      0.095,
      1,
    )
    // Actual grip varies within a biome. Ice is scraped clean along the
    // travelled line. Water collects in the low, tracked snow on the glacier.
    const ice =
      surface.ice *
      (0.25 +
        0.75 *
          smooth(
            0.18,
            0.78,
            0.56 * traffic +
              0.44 * (1 - drift) +
              0.16 * (1 - smooth(6, 20, Math.abs(across))),
          ))
    const slush =
      surface.slush *
      (0.39 + 0.61 * smooth(0.25, 0.81, 0.56 * drift + 0.44 * traffic))
    const wind = surface.wind
    const bumps = surface.bumps
    const cover = mix(loose, 0.018 + 0.135 * dust * dust, groomed)
    const firm = mix(cover, 0.024 + 0.07 * dust, ice)
    const wet = mix(firm, 0.21 + 0.14 * slush, surface.slush)
    const depth = mix(
      mix(wet, 0.066 + 0.35 * dust, wind),
      0.08 + 0.11 * dust,
      bumps,
    )
    return {
      depth,
      groomed,
      tracked,
      across,
      powder,
      pipe: surface.pipe,
      ice,
      slush,
      wind,
      bumps,
      hump: surface.hump,
      relief: surface.relief,
    }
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
    const natural = type === WILD || type === WIND
    const active =
      ((type === PARK && lane % 4 !== 0) ||
        (natural &&
          (first || random(lane, row, 1) > (type === WIND ? 0.58 : 0.76)))) &&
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
    if (cover.pipe < 0.72 || gap > PIPE_LIP || gap + Math.abs(dx) < PIPE_LIP)
      return
    const wall = Math.sign(cover.across)
    const across = wall * dx
    if (across <= 0) return
    const rem = remaining(gap)
    if (across < rem) return
    const fraction = Math.max(0, rem / across)
    return {
      x: x + wall * (PIPE_LIP - gap),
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
  const openingGrade = 0.515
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
      rolling * (1 - 0.89 * groomed - 0.86 * surface.bumps) +
      rough *
        (1 - 0.988 * groomed - 0.66 * surface.ice - 0.95 * surface.bumps) +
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
    // Separate the short relief that the skier's knees absorb from
    // the large-scale contour followed by the chase camera.
    y += surface.relief
    if (surface.wind > 0)
      y += surface.wind * 4.8 * (noise(x / 38 + 72, d / 90) - 0.5)
    if (surface.slush > 0)
      y +=
        surface.slush *
        (6 * (noise(x / 62 + 200, d / 91) - 0.5) +
          0.38 * (noise(x / 6, d / 14) - 0.5) +
          1.8 * bank)
    // A curved transition rises all the way to the lip. Only the outer
    // deck flattens and feathers into the mountain.
    if (pipe > 0) {
      y += pipe * rise(gap) * (1 - smooth(15, 27, gap))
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
  function raceLane(valley: number, row: number) {
    const first = valley === 0 && row < 6
    if (
      kind(valley, row) !== RESORT ||
      (!first && random(valley, row, 220) > 0.45)
    )
      return
    const offset =
      seed === CLASSIC && first
        ? 0
        : Math.round((random(valley, row, 227) - 0.5) * 4)
    return valley * 8 + offset
  }
  function course(valley: number, row: number): Course | undefined {
    const lane = raceLane(valley, row)
    if (lane === undefined) return
    return {
      x: lane * 96,
      start: row * LENGTH + 88 + Math.floor(18 * random(valley, row, 224)),
      finish: row * LENGTH + 544 + Math.floor(14 * random(valley, row, 226)),
      gates: 8 + Math.floor(2 * random(valley, row, 225)),
    }
  }
  function station(race: Course, index: number) {
    if (index === 0) return { x: race.x, d: race.start }
    if (index > race.gates) return { x: race.x, d: race.finish }
    // Scale the fall-line spacing to our speeds. Vary it in groups of
    // turns, then use the shorter adjacent interval to limit the offset.
    const lane = race.x / 96
    const pick = (salt: number) => random(lane, race.start, salt)
    const total = race.gates + 1
    const step = (race.finish - race.start) / total
    const phase = pick(202) * Math.PI * 2
    const along = (i: number) => {
      if (i === 0 || i === total) return i * step
      const entry = i === 1 ? 0.055 : 0
      const rhythm =
        0.16 * Math.sin(1.52 * i + phase) + 0.13 * (pick(240 + i) - 0.5)
      return (i + rhythm + entry) * step
    }
    const position = along(index)
    const gap = Math.min(
      position - along(index - 1),
      along(index + 1) - position,
    )
    const side = (pick(203) < 0.5 ? 1 : -1) * (index % 2 ? 1 : -1)
    const drift = 2.55 * Math.sin(index * 0.62 + phase)
    const offset = 7.35 + smooth(34, 53, gap) * (3.3 + 2.1 * pick(270 + index))
    return { x: race.x + drift + side * offset, d: race.start + position }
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
        // Give the first few seconds a clean landing corridor on every seed.
        if (seed !== CLASSIC && d < 145 && Math.abs(x) < 6.5) continue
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
          0.48 * (grove - 0.5) +
          0.13 * t.ice -
          0.28 * t.slush -
          0.24 * t.wind -
          0.1 * t.bumps
        if (
          pick(4) > density ||
          (t.cliffs > 0.49 && (t.gap < 14 || Math.abs(x - 96 * t.lane) < 10))
        )
          continue
        const size = (0.58 + 0.67 * pick(6)) * (1 - 0.19 * t.wild)
        // Avoid planting trees on exposed vertical rock.
        if (Math.abs(height(x, d - 2) - height(x, d + 2)) > 4) continue
        if (t.slush > 0.44) {
          // Isolated fins of old blue ice stand above the sun-softened snow.
          const ice = pick(5) < 0.63
          const scale =
            size * (ice ? 1.7 + 2.3 * pick(7) : 0.54 + 1.29 * pick(7))
          add(
            ice ? 'Serac' : 'Granite',
            x,
            d,
            scale,
            pick(8) * 6,
            0.85,
            ice ? 1.54 : 1,
          )
        } else if (
          pick(5) <
          0.045 + 0.85 * t.cliffs + 0.29 * t.wild + 0.64 * t.wind
        ) {
          add(
            'Granite',
            x,
            d,
            size * (0.76 + pick(7) * 1.37 + 1.7 * t.cliffs + 0.84 * t.wind),
            pick(8) * 6,
            0.78,
            0.96,
          )
        } else {
          const pickTree = pick(9) * 0.84 + noise(x / 20, d / 27) * 0.16
          const species =
            t.wind > 0.42
              ? 'FlagPine'
              : t.ice > 0.48
                ? pickTree < 0.55
                  ? 'Maple'
                  : pickTree < 0.82
                    ? 'Spruce'
                    : 'Birch'
                : t.powder > 0.5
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
            species === 'FlagPine'
              ? (sunlight.side < 0 ? Math.PI : 0) + (pick(8) - 0.5) * 0.93
              : pick(8) * Math.PI * 2,
            species === 'Birch' ? 0.18 : 0.28,
            9,
          )
          const p = props[props.length - 1]
          p.stretch = 0.78 + pick(10) * 0.57
          p.top *=
            p.stretch *
            (species === 'Spruce'
              ? 1.32
              : species === 'StonePine'
                ? 0.86
                : species === 'FlagPine'
                  ? 0.58
                  : 1)
        }
      }
    // An open saddle with two uneven clusters, never a funnel or gate.
    if (tx === 0 && td === 0 && seed !== CLASSIC) {
      const area = openingRegion(seed)
      for (const side of [-1, 1]) {
        for (let i = 0; i < 6; i++) {
          const r = (k: number) => random(side, i, 1271 + k)
          const d = 3.5 + 6.7 * i + 2.6 * r(0)
          const x = side * (9.8 + 10 * r(1))
          const spin = 6.28 * r(2)
          if (area === SLUSH) {
            if (i % 2 === 0)
              add('Serac', x, d, 1.8 + 2.3 * r(3), spin, 0.85, 1.54)
            else if (r(4) > 0.29)
              add('Granite', x, d, 0.69 + 0.94 * r(3), spin, 0.83, 1)
          } else if (area === WIND) {
            if (i === 0 || i === 4)
              add(
                'FlagPine',
                x,
                d,
                0.87 + 0.32 * r(3),
                sunlight.side < 0 ? Math.PI : 0,
                0.26,
                5,
              )
            else if (i !== 3)
              add('Granite', x, d, 0.72 + 1.9 * r(4), spin, 0.82, 1)
          } else if (area === BUMPS) {
            if (i % 2 === 0)
              add(
                i === 0 ? 'Pine' : 'Spruce',
                x + side * 4,
                d,
                0.82 + 0.23 * r(4),
                spin,
                0.26,
                10,
              )
          } else {
            const tree =
              area === WOODS
                ? i % 3 === 1
                  ? 'Birch'
                  : 'Fir'
                : area === ICE
                  ? i % 3 === 2
                    ? 'Spruce'
                    : 'Maple'
                  : i % 3 === 0
                    ? 'StonePine'
                    : 'Pine'
            if (area === WILD && i % 2 === 0)
              add('Granite', x, d, 0.7 + 1.4 * r(3), spin, 0.8, 1)
            else
              add(
                tree,
                x,
                d,
                0.74 + 0.49 * r(4),
                spin,
                0.25,
                tree === 'Spruce' ? 11 : 9,
              )
          }
        }
      }
    }
    if (tx === 0 && td === 0 && seed === CLASSIC) {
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
    // Mark the shoulders of the five parallel lanes at every third turn.
    const trainingLane = Math.round((tx + 0.5) / 3)
    for (const side of [-1, 1]) {
      const x = 96 * trainingLane + side * 10.5
      if (Math.floor(x / TILE) !== tx) continue
      for (let d = td * TILE; d < (td + 1) * TILE; d += 16) {
        if (d > 34 && trail(x, d).bumps > 0.89)
          add('Wand', x, d, 1, side > 0 ? Math.PI : 0)
      }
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
              add(i % 2 ? 'RedGate' : 'BlueGate', x + s * GATE_OFFSET, d)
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
