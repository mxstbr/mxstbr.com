import {
  atKicker,
  clamp,
  height,
  mix,
  region,
  trail,
  type Prop,
} from './mountain'

export const controls = () => ({
  steer: 0,
  tuck: false,
  brake: false,
  jump: false,
  spin: false,
  flip: false,
})
export type Controls = ReturnType<typeof controls>
export const damp = (n: number, target: number, rate: number, dt: number) =>
  mix(n, target, 1 - Math.exp(-dt * rate))

export class Run {
  x = 0
  d = 0
  y = height(0, 0)
  distance = 0
  points = 0
  gates = 0
  speed = 7
  vy = 0
  turn = 0
  yaw = 0
  pitch = -0.32
  roll = 0
  tuck = 0
  airborne = false
  airTime = 0
  hang = 0
  crash = 0
  impact = 0
  spin = 0
  flip = 0
  spinDirection = 1
  tricks: string[] = []
  popup = ''
  popupTime = 0
  nextGate = -1
  area = 0
  private interrupted = false
  private jumpTimer = 0
  private queued = ''
  private floorSpeed = -0.32 * this.speed

  announce(text: string) {
    this.popup = text
    this.popupTime = 1.45
  }

  step(dt: number, input: Controls, near: Prop[]) {
    const control = this.crash > 0 ? 0 : input.steer
    this.popupTime -= dt
    this.crash = Math.max(0, this.crash - dt)
    this.impact = Math.max(0, this.impact - dt * 2.5)
    this.jumpTimer -= dt
    this.turn = damp(this.turn, control, this.airborne ? 2 : 7, dt)
    this.tuck = damp(this.tuck, input.tuck ? 1 : 0, 6, dt)
    this.yaw = damp(this.yaw, this.turn * 1.34, this.airborne ? 0.7 : 4.25, dt)
    const side = Math.sin(this.yaw),
      forward = Math.cos(this.yaw)
    const ground = height(this.x, this.d)
    const ahead = height(this.x + side * 0.55, this.d + forward * 0.55)
    const grade = clamp((ground - ahead) / 0.55, -0.48, 1)
    if (!this.airborne) {
      const gravity = 4.3 + grade * 10 + this.tuck * 3.2
      const drag =
        this.speed *
        this.speed *
        (0.0085 - 0.002 * this.tuck + 0.002 * trail(this.x, this.d).powder)
      const scrub = 6 * this.turn ** 2 + (input.brake ? 23 : 0)
      this.speed = clamp(
        this.speed + (gravity - drag - scrub) * dt,
        input.brake || this.crash > 0 ? 4 : 7,
        42,
      )
      // Keep the incoming velocity at a lip, instead of sticking to its backside.
      this.floorSpeed = damp(this.floorSpeed, -grade * this.speed, 19, dt)
      if (
        (input.jump && this.jumpTimer <= 0 && this.crash <= 0) ||
        (this.floorSpeed + grade * this.speed > 3.1 && this.speed > 10)
      ) {
        this.interrupted = false
        this.airborne = true
        this.vy =
          Math.max(-this.speed * 0.4, this.floorSpeed) +
          (input.jump ? 6.9 : atKicker(this.x, this.d) ? 4.2 : 0.7)
        this.airTime = 0
        this.jumpTimer = 0.38
      }
    }
    if (!this.interrupted && (input.spin || input.flip)) {
      this.queued = input.flip ? 'flip' : 'spin'
    }
    input.jump = input.spin = input.flip = false
    const delta = this.speed * dt
    this.x += side * delta
    this.d += forward * delta
    this.distance += delta
    const floor = height(this.x, this.d)
    if (this.airborne) {
      this.airTime += dt
      this.hang = damp(this.hang, 1, 7, dt)
      this.vy -= 16.8 * dt
      this.y += this.vy * dt
      if (this.queued && !this.spin && !this.flip) {
        this.spinDirection = this.turn < 0 ? -1 : 1
        if (this.queued === 'flip') this.flip = 0.001
        else this.spin = 0.001
        this.queued = ''
      }
      if (this.spin || this.flip) {
        const spinning = !!this.spin
        const progress =
          (spinning ? this.spin : this.flip) + dt * (spinning ? 1.58 : 1.37)
        if (progress >= 1) {
          this.tricks.push(spinning ? '360' : 'Backflip')
          this.spin = this.flip = 0
        } else if (spinning) this.spin = progress
        else this.flip = progress
      }
      if (this.y <= floor) {
        this.impact = clamp((-this.vy - grade * this.speed) / 15, 0.3, 1)
        this.y = floor
        this.airborne = false
        this.floorSpeed = -this.speed * grade
        this.jumpTimer = 0.2
        const rotation = this.flip || this.spin
        if (this.interrupted || (rotation > 0.12 && rotation < 0.77)) {
          this.wipeout()
        } else if (this.airTime > 0.23) {
          if (rotation >= 0.77) this.tricks.push(this.flip ? 'Backflip' : '360')
          const bonus =
            Math.round(this.airTime * 50) + this.tricks.length ** 2 * 200
          this.points += bonus
          this.announce(
            (this.tricks.join(' + ') || this.airTime.toFixed(1) + 's air') +
              '  +' +
              bonus,
          )
        }
        this.tricks.length = 0
        this.spin = this.flip = 0
      }
    } else {
      this.hang = damp(this.hang, 0, 10, dt)
      this.y = floor
      this.queued = ''
    }
    this.pitch = damp(
      this.pitch,
      this.airborne
        ? clamp(Math.atan2(this.vy, this.speed), -0.56, 0.38)
        : -Math.atan(grade),
      13,
      dt,
    )
    const slope =
      (height(this.x + forward * 0.47, this.d - side * 0.47) -
        height(this.x - forward * 0.47, this.d + side * 0.47)) /
      0.94
    this.roll = damp(
      this.roll,
      this.airborne ? 0 : clamp(Math.atan(slope), -0.64, 0.64),
      14,
      dt,
    )
    for (const p of near) {
      const dx = Math.abs(this.x - p.x),
        dd = this.d - p.d
      if (Math.abs(dd) > 5) continue
      if (
        p.radius &&
        !this.crash &&
        this.y < p.y + p.top &&
        dx * dx + dd * dd < (p.radius + 0.24) ** 2
      ) {
        this.wipeout()
      }
      if (
        !this.crash &&
        p.model.endsWith('Gate') &&
        dd >= 0 &&
        dd < 0.65 &&
        p.d > this.nextGate &&
        Math.abs(dx - 5.8) < 5 &&
        this.y - p.y < 3
      ) {
        this.points += 100
        this.gates++
        this.nextGate = p.d
        this.announce('Gate  +100')
      }
    }
    this.area = region(this.x, this.d)
  }

  private wipeout() {
    this.interrupted = this.airborne
    this.queued = ''
    this.tricks.length = 0
    this.spin = this.flip = 0
    this.crash = 1.24
    this.speed = 4
    this.impact = 1
    this.announce('Wipeout')
  }
}
