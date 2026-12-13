// Terrain coordinates are metres east (x) and metres down the fall line (d).
// Every decision is spatial so revisiting a tile never advances a shared PRNG.
export const CLASSIC = 7043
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
const LENGTH = 480
const cycle = 4 * LENGTH
const apronGrade = 0.22
const faceHeight = [11, 15, 9, 13]
const priorDrop = [0, 11, 26, 35]
const extraDescent = LENGTH * apronGrade + 48
// Tile-local rendering stays close to the origin even many runs below the summit.
export const SLOPE = 0.32 + extraDescent / cycle

export const trees = ['Pine', 'Fir', 'StonePine', 'Spruce', 'Birch'] as const
export function isTree(model: string) {
  return trees.some((species) => species === model)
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

  function zone(x: number, d: number) {
    return (
      (d + 14 * Math.sin(x * 0.004) + 30 * (noise(x / 380, d / 650) - 0.5)) /
      LENGTH
    )
  }
  function kind(i: number) {
    if (i < 1) return 0
    // Shuffle pairs deeper in the mountain, always visiting all four regions.
    const block = Math.floor(i / 4)
    return ((i % 4) + (block && random(block, 0) > 0.5 ? 2 : 0)) % 4
  }
  function region(x: number, d: number) {
    return kind(Math.floor(zone(x, d)))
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
    const gap = Math.abs(x - center(lane, d))
    const z = zone(x, d),
      n = Math.floor(z),
      blend = smooth(0.32, 0.49, Math.abs(z - n - 0.5))
    const here = kind(n),
      next = kind(z - n < 0.5 ? n - 1 : n + 1)
    function amount(type: number) {
      return (
        (here === type ? 1 - 0.5 * blend : 0) +
        (next === type ? 0.5 * blend : 0)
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
      row * 112 +
      (start
        ? seed === CLASSIC
          ? 64
          : 55 + Math.floor(random(1, 0, 85) * 20)
        : 39 + Math.floor(random(lane, row, 55) * 38))
    const x = start
      ? 0
      : Math.round(center(lane, d) + (random(lane, row, 27) - 0.5) * 15)
    const type = region(x, d)
    const width = 3.8 + random(lane, row, 99) * 2
    const height = type === 3 ? 4.4 : 2.9
    const active =
      type !== 2 &&
      region(x, d + 44) !== 2 &&
      region(x, d - 19) !== 2 &&
      (type !== 1 || random(lane, row, 1) > 0.55)
    return { x, d, width, height, active }
  }

  // Every cirque loses the same total elevation, even in the bypass gullies.
  // The lip can wander laterally without adding a mound on either side.
  function cliffBand(x: number, block: number, band: number) {
    const id = block * 4 + band
    const start = block * cycle + (kind(block * 4) === 2 ? 0 : 2 * LENGTH)
    const lip =
      start +
      band * 120 +
      60 +
      8 * Math.sin(x * 0.055 + id * 4) +
      13 * (noise(x / 19, id + 87) - 0.5) +
      3 * (noise(x / 5, id + 33) - 0.5) +
      12 * (random(block, band, 112) - 0.5)
    const traverse =
      x + 11 * Math.sin(id * 5.34) + 16 * (noise(x / 60, id + 18) - 0.5)
    const apron = Math.abs(traverse - Math.round(traverse / 96) * 96)
    const exposure = 1 - smooth(19, 41, apron)
    return { lip, exposure, depth: faceHeight[band] }
  }

  function profile(x: number, d: number) {
    if (d < 0) return -0.32 * d
    const block = Math.floor(d / cycle)
    const approach =
      d - block * cycle - (kind(block * 4) === 2 ? 0 : 2 * LENGTH)
    const initial = -0.32 * d - block * extraDescent
    if (approach <= 0) return initial
    if (approach >= LENGTH) return initial - extraDescent
    const band = Math.floor(approach / 120)
    const { lip, exposure, depth } = cliffBand(x, block, band)
    const drop = mix(
      smooth(-37, 37, d - lip),
      smooth(-0.5, 1.55, d - lip),
      exposure,
    )
    return initial - approach * apronGrade - priorDrop[band] - depth * drop
  }

  function atKicker(x: number, d: number) {
    const f = feature(Math.round(x / 96), Math.floor(d / 112))
    return f.active && Math.abs(f.d - d) < 2 && Math.abs(x - f.x) < f.width
  }

  function height(x: number, d: number) {
    const { lane, gap, groomed, park, powder, cliffs } = trail(x, d)
    const rolling =
      5 * (noise(x / 58, d / 59) - 0.5) + 1.4 * (noise(x / 19, d / 24) - 0.5)
    const rough =
      (noise(x / 8, d / 9) - 0.5) * 0.65 + (noise(x / 3, d / 5) - 0.5) * 0.15
    const bank = smooth(9, 36, gap)
    let y =
      profile(x, d) +
      2.7 * Math.cos(d * 0.025) +
      rolling * (1 - 0.75 * groomed) +
      rough * (1 - 0.92 * groomed) +
      bank * (1.65 + noise(x / 34, d / 46) * (3 + cliffs * 2 + powder))
    // Low powder pillows in the woods leave room to link turns.
    y += powder * bank * 1.25 * (noise(x / 12, d / 13) - 0.5)
    // Both walls roll up into a lip, then feather back into the surrounding slope.
    const pipe = park * park * (1 - smooth(17, 29, gap))
    y += pipe * 5.6 * Math.pow(smooth(3, 15, gap), 2)
    const f = feature(lane, Math.floor(d / 112))
    const t = d - f.d
    if (f.active && Math.abs(x - f.x) < f.width + 3 && t >= -13 && t <= 6) {
      const mask = 1 - smooth(f.width * 0.62, f.width + 3, Math.abs(x - f.x))
      const rise = Math.pow(clamp(1 + t / 13), 2)
      y += mask * f.height * rise * (1 - smooth(0, 6, t))
    }
    return y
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
        if (
          (d < 43 && Math.abs(x) < 24 && d > -18) ||
          t.gap < t.width + 2 + 2 * pick(3)
        )
          continue
        const grove = noise(x / 22, d / 35)
        const glade = Math.floor(x / 96)
        const line =
          96 * glade +
          48 +
          8 * Math.sin(d * 0.033 + glade * 3) +
          11 * (noise(glade, d / 68) - 0.5)
        if (Math.abs(x - line) < 6.6 - 2 * t.powder) continue
        const density =
          0.45 +
          0.28 * t.powder -
          0.24 * t.cliffs -
          0.13 * t.park +
          0.48 * (grove - 0.5)
        if (pick(4) > density) continue
        const size = 0.58 + 0.67 * pick(6)
        // Avoid planting trees on exposed vertical rock.
        if (Math.abs(height(x, d - 2) - height(x, d + 2)) > 4) continue
        if (pick(5) < 0.063 + 0.59 * t.cliffs) {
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
              ? pickTree < 0.28
                ? 'Birch'
                : pickTree < 0.44
                  ? 'StonePine'
                  : pickTree < 0.84
                    ? 'Fir'
                    : 'Pine'
              : pickTree < 0.16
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
    // A small clearing at the summit frames the first drop.
    if (tx === 0 && td === 0) {
      for (const [x, d, s, k] of [
        [-9, 4, 1.01, 0],
        [-13, 10, 1.05, 3],
        [-7.8, 13, 0.77, 4],
        [-16, 19, 1.19, 2],
        [-11, 23, 0.81, 0],
        [-14, 31, 1.21, 3],
        [-20, 36, 1.35, 1],
        [7.2, 6, 1.13, 1],
        [11, 11, 1.1, 3],
        [8.4, 17, 0.79, 2],
        [15, 21, 1.07, 0],
        [11, 27, 0.76, 4],
        [18, 30, 0.93, 1],
        [15, 38, 1.02, 3],
        [-9.7, 39, 0.67, 2],
      ]) {
        const tree =
          seed === CLASSIC || d <= 6
            ? k
            : Math.floor(random(x, d, 20) * trees.length)
        add(trees[tree], x, d, s * (0.87 + 0.25 * random(x, d, 52)), d, 0.27, 9)
      }
      for (const [x, d, s] of [
        [-6, 6, 1.21],
        [8, 9, 1.33],
        [-12, 17, 1.7],
        [16, 19, 1.8],
      ]) {
        add('Granite', x, d, s, d, 0.8, 0.96)
      }
    }
    // Crags bracketing the drop give a sight line to the lip from above.
    // Leave both the central fall line and the long bypass unobstructed.
    const block = Math.floor((td * TILE) / cycle)
    if (block >= 0) {
      const lane = Math.round(tx / 3)
      for (let band = 0; band < 4; band++)
        for (const side of [-1, 1]) {
          const x =
            lane * 96 + side * (17 + random(lane, block * 4 + band, side) * 11)
          if (Math.floor(x / TILE) !== tx) continue
          const { lip, depth } = cliffBand(x, block, band)
          if (Math.floor(lip / TILE) !== td) continue
          const rim = height(x, lip - 1)
          const width = 3.8 + random(lane, band, side + 33) * 4
          add('Buttress', x, lip - 1, width, side * band * 0.89, 0.83, 1, rim)
          const crag = props[props.length - 1]
          crag.stretch = (0.42 * depth + width * 0.24) / width
          crag.top *= crag.stretch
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
        18 + profile(0, cable) - height(tx * TILE, cable),
      )
    }
    if (tx % 3 === 0) {
      const lane = tx / 3
      const row = Math.floor((td * TILE) / 112)
      const f = feature(lane, row)
      if (f.active && Math.floor(f.d / TILE) === td) {
        for (const side of [-1, 1]) {
          for (const dist of [1, 8])
            add(
              'Wand',
              f.x + side * f.width * 0.65,
              f.d - dist,
              1,
              side === 1 ? 0 : Math.PI,
            )
        }
      }
      const d = td * TILE + 14
      const x = center(lane, d)
      if (region(x, d) === 0 && (d > 90 || lane !== 0)) {
        const offset = 4.5 * Math.sin(td * 1.96 + lane * 5 + phase)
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
  return {
    seed,
    sunlight,
    random,
    noise,
    trail,
    region,
    height,
    profile,
    cliffBand,
    atKicker,
    scatter,
  }
}
