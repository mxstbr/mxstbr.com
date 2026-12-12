// Terrain coordinates are metres east (x) and metres down the fall line (d).
// Every decision is spatial so revisiting a tile never advances a shared PRNG.
export const SEED = 7043
export const TILE = 32
export const regions = [
  'Arlberg Pass',
  'Shirakaba Woods',
  'Granite Cirque',
  'Glacier Park',
]
export const clamp = (v: number, low = 0, high = 1) =>
  Math.max(low, Math.min(high, v))
export const mix = (a: number, b: number, t: number) => a + (b - a) * t
export function smooth(a: number, b: number, value: number) {
  const t = clamp((value - a) / (b - a))
  return t * t * (3 - 2 * t)
}
export function random(x: number, d: number, salt = 0) {
  let n =
    Math.imul(x, 374761393) ^
    Math.imul(d, 668265263) ^
    Math.imul(SEED + salt, 1597334677)
  n = Math.imul(n ^ (n >>> 13), 1274126177)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296
}
export function noise(x: number, d: number) {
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

export const SLOPE = 0.32
export const LENGTH = 480
function zone(x: number, d: number) {
  return (
    (d +
      88 * Math.sin(x * 0.004) +
      150 * (noise(x / 380, d / 650) - 0.5) +
      30) /
    LENGTH
  )
}
function kind(i: number) {
  if (i < 1) return 0
  // Shuffle pairs deeper in the mountain, always visiting all four regions.
  const block = Math.floor(i / 4)
  return ((i % 4) + (block && random(block, 0) > 0.5 ? 2 : 0)) % 4
}
export function region(x: number, d: number) {
  return kind(Math.floor(zone(x, d)))
}

function center(lane: number, d: number) {
  const bend =
    10 * Math.sin(d * 0.021 + lane * 17) * Math.sin(d * 0.008) +
    5 * Math.sin(d * 0.041 + lane * 9)
  const wander = 14 * (noise(lane * 9, d / 74) - 0.5)
  return 96 * lane + mix(bend, 0.72 * bend + wander, smooth(220, 560, d))
}
export function trail(x: number, d: number) {
  const lane = Math.round(x / 96)
  const gap = Math.abs(x - center(lane, d))
  const z = zone(x, d),
    n = Math.floor(z),
    blend = smooth(0.32, 0.49, Math.abs(z - n - 0.5))
  const here = kind(n),
    next = kind(z - n < 0.5 ? n - 1 : n + 1)
  function amount(type: number) {
    return (
      (here === type ? 1 - 0.5 * blend : 0) + (next === type ? 0.5 * blend : 0)
    )
  }
  const park = amount(3)
  const powder = amount(1)
  const width =
    14 +
    park * 6 -
    powder * 9 -
    amount(2) * 4 +
    3 * (noise(lane * 15, d / 55) - 0.5)
  const groomed = (amount(0) + park) * (1 - smooth(width - 3, width + 1, gap))
  return { lane, gap, width, groomed, park, powder, cliffs: amount(2) }
}

function feature(lane: number, row: number) {
  const start = lane === 0 && row === 0
  const d =
    row * 112 + (start ? 64 : 39 + Math.floor(random(lane, row, 55) * 38))
  const x = start
    ? 0
    : Math.round(center(lane, d) + (random(lane, row, 27) - 0.5) * 15)
  const type = region(x, d)
  const cliff = type === 2
  const width = cliff
    ? 11 + random(lane, row, 33) * 12
    : 3.8 + random(lane, row, 99) * 2
  const height = cliff ? 8 + random(lane, row, 43) * 8 : type === 3 ? 4.4 : 2.9
  const active = type !== 1 || random(lane, row, 1) > 0.55
  return { x, d, width, height, cliff, active }
}

export function atKicker(x: number, d: number) {
  const f = feature(Math.round(x / 96), Math.floor(d / 112))
  return (
    f.active && !f.cliff && Math.abs(f.d - d) < 2 && Math.abs(x - f.x) < f.width
  )
}

export function height(x: number, d: number) {
  const { lane, gap, groomed, park, powder, cliffs } = trail(x, d)
  const rolling =
    5 * (noise(x / 58, d / 59) - 0.5) + 1.4 * (noise(x / 19, d / 24) - 0.5)
  const rough =
    (noise(x / 8, d / 9) - 0.5) * 0.65 + (noise(x / 3, d / 5) - 0.5) * 0.15
  const bank = smooth(7, 30, gap)
  let y =
    -SLOPE * d +
    2.7 * Math.cos(d * 0.025) +
    rolling * (1 - 0.75 * groomed) +
    rough * (1 - 0.92 * groomed) +
    bank * (2 + noise(x / 21, d / 29) * (5 + cliffs * 11 + powder * 2))
  // Carve long, broken shelves into the off-piste terrain. A gradual
  // approach and steep downhill face create additional natural takeoffs.
  if (bank > 0 && (cliffs > 0 || powder > 0)) {
    const shelves =
      d / 87 + 0.3 * noise(x / 21, d / 52) + 0.21 * Math.sin(x / 22)
    const phase = shelves - Math.floor(shelves)
    const shelf = smooth(0.02, 0.75, phase) * (1 - smooth(0.76, 0.825, phase))
    y += bank * (shelf - 0.34) * (cliffs * 12 + powder * 2.5)
  }
  // Both walls roll up into a lip, then feather back into the surrounding slope.
  const pipe = park * park * (1 - smooth(17, 29, gap))
  y += pipe * 5.6 * Math.pow(smooth(3, 15, gap), 2)
  const f = feature(lane, Math.floor(d / 112))
  const t = d - f.d
  if (f.active && Math.abs(x - f.x) < f.width + 3 && t >= -33 && t <= 23) {
    const mask = 1 - smooth(f.width * 0.62, f.width + 3, Math.abs(x - f.x))
    const rise = f.cliff ? smooth(-33, -1, t) : Math.pow(clamp(1 + t / 13), 2)
    y += mask * f.height * rise * (1 - smooth(0, f.cliff ? 3 : 6, t))
  }
  return y
}

export type Prop = {
  model: string
  x: number
  d: number
  y: number
  scale: number
  yaw: number
  radius: number
  top: number
}
export function scatter(tx: number, td: number) {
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
  for (let i = 0; i < 6; i++)
    for (let j = 0; j < 6; j++) {
      const a = tx * 6 + i,
        b = td * 6 + j
      const pick = (salt: number) => random(a, b, salt)
      const x = ((a + 0.1 + 0.8 * pick(1)) * TILE) / 6,
        d = ((b + 0.1 + 0.8 * pick(2)) * TILE) / 6
      const t = trail(x, d)
      const opening = d < 41 && Math.abs(x) < 23 && d > -18
      if (opening || t.gap < t.width + 2 * pick(3)) continue
      const density = 0.42 + t.powder * 0.42 - t.cliffs * 0.24 - 0.16 * t.park
      if (pick(4) > density) continue
      const size = 0.45 + 0.84 * pick(6)
      if (pick(5) < 0.12 + t.cliffs * 0.48) {
        add(
          'Granite',
          x,
          d,
          size * (1 + pick(7) * 1.8 + t.cliffs),
          pick(8) * 6,
          0.84,
          0.96,
        )
      } else {
        add(
          pick(9) < 0.35 + t.powder * 0.63 ? 'Fir' : 'Pine',
          x,
          d,
          size,
          pick(8) * 6,
          0.34,
          8.7,
        )
      }
    }
  // A small clearing at the summit frames the first drop.
  if (tx === 0 && td === 0) {
    for (const [x, d, s] of [
      [-9, 4, 1.01],
      [-10, 9, 0.92],
      [-7.8, 12, 0.66],
      [-14, 19, 1.19],
      [-10, 22, 0.78],
      [-13, 31, 1.19],
      [-16, 34, 1.35],
      [-19, 21, 1],
      [6.35, 6, 1.13],
      [10, 7, 0.9],
      [6.9, 12, 0.66],
      [12, 15, 1.15],
      [14, 21, 0.96],
      [11, 26, 0.73],
      [18, 28, 1.3],
      [15, 35, 0.91],
      [-8.7, 37, 0.66],
    ]) {
      add(d % 2 ? 'Pine' : 'Fir', x, d, s, d, 0.34, 8.7)
    }
    for (const [x, d, s] of [
      [-6, 6, 1.36],
      [7, 9, 1.67],
      [9, 11, 1.2],
      [-10, 17, 2.5],
      [14, 19, 2.8],
    ]) {
      add('Granite', x, d, s, d, 0.84, 0.96)
    }
  }
  // Lift pylons are obstacles too. Keep them tied to the same static cable.
  const cable = 48 + Math.round((td * TILE - 48) / 1920) * 1920
  if (Math.floor(cable / TILE) === td && (tx - 1) % 3 === 0) {
    add(
      'Tower',
      tx * TILE,
      cable,
      1,
      0,
      0.43,
      18 - cable * SLOPE - height(tx * TILE, cable),
    )
  }
  if (tx % 3 === 0) {
    const lane = tx / 3
    const row = Math.floor((td * TILE) / 112)
    const f = feature(lane, row)
    if (f.active && Math.floor(f.d / TILE) === td) {
      for (const side of [-1, 1]) {
        if (!f.cliff) {
          for (const dist of [1, 8])
            add(
              'Wand',
              f.x + side * f.width * 0.65,
              f.d - dist,
              1,
              side === 1 ? 0 : Math.PI,
            )
        } else {
          for (let i = side < 0 ? 1 : 0; i < 7; i++) {
            const x = f.x + (side * f.width * i) / 7
            const d = f.d + 2.4
            const h = height(x, f.d) - height(x, d)
            if (h > 2)
              add('Granite', x, d, h * 0.48, i, 0, 0, height(x, d) + h * 0.34)
          }
        }
      }
    }
    const d = td * TILE + 14
    const x = center(lane, d)
    if (region(x, d) === 0 && (d > 90 || lane !== 0)) {
      const offset = 4.5 * Math.sin(td * 1.96 + lane * 5)
      for (const s of [-1, 1])
        add(td % 2 ? 'RedGate' : 'BlueGate', x + offset + s * 5.8, d)
    }
    if (region(x, d) === 0 || region(x, d) === 3) {
      for (const s of [-1, 1])
        add('Wand', x + s * 13, d, 0.98, s === 1 ? 0 : Math.PI)
    }
  }
  return props
}
