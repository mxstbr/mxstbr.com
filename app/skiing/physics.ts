import { clamp, mix, type Mountain, type Prop } from './mountain'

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
  y: number
  constructor(private readonly mountain: Mountain) {
    this.y = mountain.height(0, 0)
  }
  distance = 0
  points = 0
  gates = 0
  speed = 7
  vy = 0
  turn = 0
  yawRate = 0
  braking = 0
  compression = 0
  turnLoad = 0
  private lastGrade = 0.32
  yaw = 0
  pitch = -0.32
  roll = 0
  tuck = 0
  airborne = false
  airTime = 0
  hang = 0
  crash = 0
  impact = 0
  landingBend = 0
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

  get stance() {
    return (
      0.168 + 0.048 * this.turnLoad + 0.092 * this.braking - 0.035 * this.tuck
    )
  }

  announce(text: string) {
    this.popup = text
    this.popupTime = 1.45
  }

  step(dt: number, input: Controls, near: Prop[]) {
    const { height, region, trail, atKicker } = this.mountain
    const control = this.crash > 0 ? 0 : clamp(input.steer, -1, 1)
    this.popupTime -= dt
    this.crash = Math.max(0, this.crash - dt)
    this.impact = Math.max(0, this.impact - dt * 2.5)
    this.landingBend = damp(this.landingBend, this.impact, 18, dt)
    this.jumpTimer -= dt
    // Pressure rolls the skis onto their edges immediately. Momentum changes
    // along an arc. A quick tap trims the line, a long press traverses.
    const speed = clamp(this.speed / 35)
    this.braking = damp(this.braking, input.brake ? 1 : 0, 10, dt)
    this.tuck = damp(this.tuck, input.tuck && !input.brake ? 1 : 0, 6, dt)
    const reversing = control * this.yaw < 0
    const grip = 2.15 - speed * 0.48 + this.braking * 0.65
    const arc = reversing
      ? 1 + Math.min(0.8, Math.abs(this.yaw) * 1.9)
      : 1 - (this.yaw / 1.29) ** 2
    const recenter = clamp(5.25 * this.yaw, -2.6, 2.6)
    const targetRate = control * grip * arc - (1 - Math.abs(control)) * recenter
    const rate = this.airborne ? 0.36 * control : targetRate
    this.yawRate = damp(this.yawRate, rate, this.airborne ? 10 : 19, dt)
    this.yaw = clamp(this.yaw + dt * this.yawRate, -1.29, 1.29)
    const edge = clamp(
      control * 0.34 +
        this.yawRate * (0.21 + 0.11 * Math.abs(control)) +
        this.yaw * 0.26,
      -1,
      1,
    )
    this.turn = damp(this.turn, edge, this.airborne ? 5 : 13, dt)
    this.turnLoad = damp(this.turnLoad, Math.abs(this.turn), 9, dt)
    const side = Math.sin(this.yaw),
      forward = Math.cos(this.yaw)
    const ground = height(this.x, this.d)
    const ahead = height(this.x + side * 0.85, this.d + forward * 0.85)
    const rawGrade = (ground - ahead) / 0.85
    const grade = clamp(rawGrade, -0.48, 1)
    if (!this.airborne) {
      const gravity = 3.45 + grade * 11.5 + this.tuck * 3.2
      const drag =
        this.speed ** 2 *
        (0.0085 - 0.002 * this.tuck + 0.0016 * trail(this.x, this.d).powder)
      const scrub =
        (1.1 + 1.5 * speed) * this.turnLoad ** 2 +
        1.65 * side ** 2 +
        this.braking * 24
      this.speed = clamp(this.speed + (gravity - drag - scrub) * dt, 4, 42)
      // Legs absorb small changes in pitch. A ledge releases the skis
      // with the velocity from the approach, before the steep face.
      const breakover = this.lastGrade - grade
      this.compression = damp(
        this.compression,
        clamp(breakover * 9, -0.6, 1),
        10,
        dt,
      )
      this.lastGrade = damp(this.lastGrade, grade, 12, dt)
      const kicker = atKicker(this.x, this.d)
      const ledge =
        rawGrade > 1.12 &&
        ground -
          height(
            this.x + side * this.speed * dt,
            this.d + forward * this.speed * dt,
          ) >
          this.speed * dt * 1.06
      const launch =
        this.jumpTimer <= 0 &&
        this.crash === 0 &&
        (ledge ||
          (this.speed > 9 &&
            kicker &&
            this.floorSpeed + grade * this.speed > 3.1) ||
          (this.area === 3 && this.floorSpeed + grade * this.speed > 5.2))
      if ((input.jump && this.jumpTimer <= 0 && !this.crash) || launch) {
        this.interrupted = false
        this.airborne = true
        this.vy = this.floorSpeed + (input.jump ? 6.9 : kicker ? 3.4 : 0)
        this.airTime = 0
        this.jumpTimer = 0.38
      } else {
        if (rawGrade <= 1.12)
          this.floorSpeed = damp(this.floorSpeed, -grade * this.speed, 17, dt)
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
        this.impact = clamp((-this.vy - grade * this.speed) / 17, 0.2, 1)
        this.y = floor
        this.airborne = false
        this.lastGrade = grade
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
        : -Math.atan(mix(grade, this.lastGrade, 0.26)),
      this.airborne ? 6 : 19,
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
    this.crash = 0.88
    this.speed = Math.max(4, this.speed * 0.36)
    this.impact = 1
    this.announce('Wipeout')
  }
}
