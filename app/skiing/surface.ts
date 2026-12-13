import {
  BASIN,
  LENGTH,
  mix,
  type Mountain,
  PIPE_LIP,
  smooth,
  SLOPE,
  TILE,
} from './mountain'

const side = TILE + 1
export type TileJob = { tx: number; td: number; seed: number }
export type Surface = ReturnType<typeof buildSurface>

// Follow a smooth arc through the gate openings. Bake the line once per
// row, so crossing the tile boundary doesn't change the dye or tracks.
function raceLine(
  mountain: Mountain,
  x: number,
  d: number,
  rows: number,
  resolution: number,
) {
  const race = mountain.course(
    Math.round((x + TILE / 2) / BASIN),
    Math.floor(d / LENGTH),
  )
  if (
    !race ||
    x + TILE <= race.x - TILE ||
    x >= race.x + TILE ||
    d + TILE < race.start ||
    d > race.finish
  )
    return
  const gates = Array.from({ length: race.gates + 2 }, (_, i) =>
    mountain.station(race, i),
  )
  const data = new Float32Array(rows * side * 3)
  let i = 1
  for (let j = 0; j < rows; j++) {
    const at = d + j / resolution
    if (at < race.start || at > race.finish) continue
    while (at > gates[i].d) i++
    const a = gates[i - 1],
      b = gates[i]
    const center = mix(a.x, b.x, smooth(a.d, b.d, at))
    const closest = at - a.d < b.d - at ? i - 1 : i
    const paint =
      closest > 0 && closest <= race.gates
        ? (closest % 2 ? 1 : -1) *
          Math.max(0, 2 - Math.abs(gates[closest].d - at))
        : 0
    const fade = smooth(0, 10, Math.min(at - race.start, race.finish - at))
    for (let k = 0; k < side; k++) {
      const index = (j * side + k) * 3
      data[index] = x + k - center
      data[index + 1] = paint
      data[index + 2] = fade
    }
  }
  return data
}

// Return plain transferables so the same generator can build the initial
// view synchronously and stream the rest from a worker.
export function buildSurface(mountain: Mountain, tx: number, td: number) {
  const x = tx * TILE,
    d = td * TILE
  const { height, snow, trail, steepRow } = mountain
  const props = mountain.scatter(tx, td)
  // Resolve the near-vertical faces more finely in the downhill direction.
  const resolution = steepRow(d) && d % 160 >= 32 && d % 160 < 128 ? 3 : 1
  const rows = TILE * resolution + 1
  const count = rows * side
  const pos = new Float32Array(count * 3),
    norm = new Float32Array(count * 3)
  const conditions = new Uint8Array(count * 4)
  const snowpack = new Float32Array(count * 4),
    uv = new Float32Array(count * 2),
    color = new Float32Array(count * 3)
  const indices = new Uint16Array((rows - 1) * TILE * 6)
  const values = new Float64Array((rows + 2) * (side + 2))
  let offset = 0
  for (let j = -1; j <= rows; j++)
    for (let i = -1; i <= side; i++) {
      const X = x + i,
        D = d + j / resolution
      const surface = trail(X, D)
      values[offset++] = height(X, D, surface)
      if (i < 0 || i >= side || j < 0 || j >= rows) continue
      const pack = snow(X, D, surface)
      const k = (i + j * side) * 3
      color[k + 1] = pack.groomed
      const s = (i + j * side) * 4
      conditions[s] = Math.round(255 * pack.ice)
      conditions[s + 1] = Math.round(255 * pack.slush)
      conditions[s + 2] = Math.round(255 * pack.wind)
      conditions[s + 3] = Math.round(
        255 * pack.bumps * (0.17 + 0.83 * pack.hump),
      )
      snowpack[s] = pack.depth
      snowpack[s + 1] = pack.tracked
      snowpack[s + 2] = pack.across
      // The lateral coordinate wraps at the boundary between two lanes.
      // Fade out the rim attribute well before crossing that seam.
      snowpack[s + 3] = Math.abs(pack.across) < PIPE_LIP + 4 ? pack.pipe : 0
    }
  offset = 0
  let min = Infinity,
    max = -Infinity
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < side; i++) {
      const k = (j + 1) * (side + 2) + i + 1
      const a = i + j * side,
        b = a + side
      const dx = (values[k + 1] - values[k - 1]) / 2
      const dz =
        (values[k + side + 2] - values[k - side - 2]) * 0.5 * resolution
      const l = Math.sqrt(dx * dx + 1 + dz * dz)
      const v = j / resolution
      const h = values[k] + d * SLOPE
      min = Math.min(min, h)
      max = Math.max(max, h)
      pos[a * 3] = i
      pos[a * 3 + 1] = h
      pos[a * 3 + 2] = -v
      norm[a * 3] = -dx / l
      norm[a * 3 + 1] = 1 / l
      norm[a * 3 + 2] = dz / l
      uv[a * 2] = (x % 4096) + i
      uv[a * 2 + 1] = (d % 4096) + v
      color[3 * a] = smooth(1.22, 2.26, l - 1 / l)
      if (j < rows - 1 && i < TILE) {
        indices[offset++] = a
        indices[offset++] = a + 1
        indices[offset++] = b
        indices[offset++] = b
        indices[offset++] = a + 1
        indices[offset++] = b + 1
      }
    }
  // Soft blue contact occlusion under the canopy and at rock bases.
  for (const p of props) {
    if (!p.radius) continue
    const ix = p.x - x,
      jx = p.d - d
    const r = Math.min(2.5, 0.9 + p.scale * 1.46)
    for (
      let j = Math.max(0, Math.ceil((jx - r) * resolution));
      j < rows && j <= (jx + r) * resolution;
      j++
    )
      for (
        let i = Math.max(0, Math.ceil(ix - r));
        i < side && i <= ix + r;
        i++
      ) {
        const k = (i + j * side) * 3 + 2
        color[k] = Math.max(
          color[k],
          1 - smooth(0, r, Math.hypot(i - ix, j / resolution - jx)),
        )
      }
  }

  const race = raceLine(mountain, x, d, rows, resolution)
  return {
    tx,
    td,
    props,
    pos,
    norm,
    snowpack,
    conditions,
    uv,
    color,
    race,
    indices,
    min,
    max,
  }
}
