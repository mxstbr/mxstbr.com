import { mountain, type Mountain } from './mountain'
import { buildSurface, type TileJob } from './surface'

let slope: Mountain | undefined

self.onmessage = ({ data }: MessageEvent<TileJob>) => {
  const { seed, tx, td } = data
  if (slope?.seed !== seed) slope = mountain(seed)
  const surface = buildSurface(slope, tx, td)
  const { pos, norm, color, uv, snowpack, indices } = surface
  self.postMessage(surface, {
    transfer: [
      pos.buffer,
      norm.buffer,
      color.buffer,
      uv.buffer,
      snowpack.buffer,
      surface.conditions.buffer,
      indices.buffer,
      ...(surface.race ? [surface.race.buffer] : []),
    ],
  })
}
