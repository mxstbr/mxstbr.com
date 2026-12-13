// Work in metres along the transition. Near the rim a metre of skiing
// is almost a metre up and only a few centimetres across the hill.
export const PIPE_LIP = 11
export const WALL_HEIGHT = 6.7
const lipAngle = (85 * Math.PI) / 180
const radius = WALL_HEIGHT / (1 - Math.cos(lipAngle))
const flat = PIPE_LIP - radius * Math.sin(lipAngle)
const length = radius * lipAngle

export function bank(across: number) {
  const gap = Math.abs(across)
  return gap <= flat || gap > PIPE_LIP
    ? 0
    : (Math.sign(across) * (gap - flat)) / radius
}

export function rise(gap: number) {
  if (gap <= flat) return 0
  if (gap >= PIPE_LIP) return WALL_HEIGHT
  const s = (gap - flat) / radius
  return radius * (1 - Math.sqrt(1 - s * s))
}

function arc(gap: number) {
  return gap <= flat ? gap - flat : radius * Math.asin((gap - flat) / radius)
}

// Distance remaining to the top, measured along the wall.
export const remaining = (gap: number) => length - arc(gap)

export function project(across: number, travel: number) {
  const side = Math.sign(across),
    gap = Math.abs(across)
  if (!side || gap > PIPE_LIP || gap + Math.abs(travel) <= flat) return travel
  const end = arc(gap) + side * travel
  const to =
    end <= 0
      ? flat + end
      : flat + radius * Math.sin(Math.min(length, end) / radius)
  return side * (to - gap)
}
