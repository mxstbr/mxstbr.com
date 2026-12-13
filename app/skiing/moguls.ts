// Five zipper lines. The skis swing around each shoulder while the
// torso can stay pointed downhill. Keep the spacing periodic in a tile.
export const BEAT = 16 / 3
export const LANE_WIDTH = 4
export const SWING = 0.88
export const mogulPhase = (d: number) => Math.cos(d * (Math.PI / BEAT))
export const crest = (x: number, d: number) => {
  const wave = mogulPhase(d)
  const side = Math.cos(
    (x + (LANE_WIDTH / 2 - SWING) * wave) * ((2 * Math.PI) / LANE_WIDTH),
  )
  // Dome and a longer, scraped front face. The low part sits right on
  // the change of direction, 1.76 metres from the preceding trough.
  const crown = 0.5 + 0.5 * side
  return crown * crown * wave * wave
}

export class MogulLine {
  streak = 0
  private previous?: number
  private side = 0
  step(from: number, to: number, x: number, steer: number, weight: number) {
    if (weight < 0.86 || to < 32) {
      this.streak = this.side = 0
      this.previous = undefined
      return 0
    }
    const row = Math.floor(to / BEAT)
    if (row === Math.floor(from / BEAT)) return 0
    const lane = Math.round(x / LANE_WIDTH)
    const direction = row % 2 ? -1 : 1
    const delta = x - lane * LANE_WIDTH - direction * SWING
    const onLine = Math.abs(delta) < 0.63 && steer * direction < -0.15
    const linked = this.previous === lane && this.side === -direction
    this.streak = onLine ? (linked ? this.streak + 1 : 1) : 0
    this.previous = lane
    this.side = direction
    return this.streak > 0 && this.streak % 8 === 0 ? 400 : 0
  }
}
