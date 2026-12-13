// React to sustained missed frames, without resizing for a single hitch,
// pause or wipeout. A locked 30 Hz display can be perfectly steady.
export class FrameBudget {
  level = 0
  private seconds = 0
  private frames = 0
  private steady30 = 0
  private smoothWindows = 0
  private slowWindows = 0

  pixelRatio(pixels: number, deviceRatio: number, compact: boolean) {
    const native = Math.min(
      deviceRatio,
      1.75,
      Math.sqrt((compact ? 1450000 : 3200000) / pixels),
    )
    const floor = Math.sqrt(620000 / pixels)
    return Math.min(native, Math.max(floor, native * 0.84 ** this.level))
  }

  sample(dt: number) {
    if (dt <= 0) return false
    this.seconds += Math.min(dt, 0.09)
    this.frames++
    if (Math.abs(dt - 1 / 30) < 0.0015) this.steady30++
    if (this.seconds < 1.25) return false

    const fps = this.frames / this.seconds
    const locked = this.steady30 >= this.frames * 0.95 && fps > 28.5
    this.seconds = this.frames = this.steady30 = 0
    this.smoothWindows = fps > 58 ? this.smoothWindows + 1 : 0
    this.slowWindows = fps < 51 && !locked ? this.slowWindows + 1 : 0
    if (this.slowWindows >= 2 && this.level < 3) {
      this.slowWindows = 0
      this.level++
      return true
    }
    if (this.smoothWindows >= 9 && this.level > 0) {
      this.smoothWindows = 0
      this.level--
      return true
    }
    return false
  }
}
