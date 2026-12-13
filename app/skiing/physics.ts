import {
  clamp,
  mix,
  smooth,
  type Course,
  type Mountain,
  type Prop,
  BASE_GRADE,
  PIPE_LIP,
  WILD,
  PARK,
} from './mountain'

export const MAX_YAW = 1.06
export const MAX_SPEED = 48
// Distance and speed are scaled for the short runs between features.
const DOWNHILL_GRAVITY = 36
const GRAVITY = 16.8
const PARK_GRAVITY = 32

export const controls = () => ({
  steer: 0,
  tap: 0,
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
  snow: ReturnType<Mountain['snow']>
  constructor(readonly mountain: Mountain) {
    this.snow = mountain.snow(0, 0)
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
  private edge = 0
  rush = 0
  lean = 0
  release = 0
  slip = 0
  plant = 0
  private leanSpeed = 0
  private lastSteer = 0
  private swing = 0
  private queuedTime = 0
  private pulse = 0
  private pulseTime = 0
  private lastGrade = BASE_GRADE
  yaw = 0
  pitch = -Math.atan(BASE_GRADE)
  roll = 0
  tuck = 0
  airborne = false
  airTime = 0
  hang = 0
  fall?: {
    side: number
    strength: number
    tumble: number
    duration: number
    age: number
    time: number
  }
  private landingRotation = 0
  private settling = 0
  impact = 0
  landingBend = 0
  spin = 0
  flip = 0
  spinDirection = 1
  tricks: string[] = []
  popup = ''
  popupTime = 0
  nextGate = -1
  area = WILD
  race?: { course: Course; elapsed: number; hits: number }
  private lastObstacle?: Prop
  private jumpTimer = 0
  private popTimer = 0
  private usedWall = 0
  private airGravity = GRAVITY
  private wallFlight?: {
    side: number
    vx: number
    vd: number
    duration: number
    from: number
    to: number
    drift: number
  }
  private queued = ''
  private floorSpeed = -BASE_GRADE * this.speed

  get crash() {
    return this.fall ? this.fall.duration - this.fall.time : 0
  }

  get skid() {
    if (!this.fall) return 0
    const t = this.fall.time / this.fall.duration
    return smooth(0, 0.21, t) * (1 - smooth(0.54, 0.9, t))
  }

  get snowImpact() {
    if (!this.fall || this.airborne) return 0
    const t = this.fall.time / this.fall.duration
    return smooth(0.125, 0.2, t) * (1 - smooth(0.2, 0.31, t))
  }

  get crouch() {
    return mix(0.72 * this.rush, 1, this.tuck)
  }

  get stance() {
    return (
      0.153 -
      0.039 * this.snow.depth +
      0.032 * this.turnLoad +
      0.079 * this.braking -
      0.041 * this.crouch -
      0.026 * this.hang
    )
  }

  announce(text: string) {
    this.popup = text
    this.popupTime = 1.45
  }

  step(dt: number, input: Controls, near: Prop[]) {
    const { height, region, atKicker } = this.mountain
    const { groomed, depth, tracked } = this.snow
    // Contact with an obstacle and contact with the snow can be several
    // seconds apart. Only the latter starts the slide and the recovery.
    const fall = this.fall
    let steering = 1
    let deflect = 0
    if (fall) {
      fall.age += dt
      if (!this.airborne) fall.time += dt
      const progress = fall.time / fall.duration
      steering = smooth(0.58, 0.92, progress)
      const contact = 1 - smooth(0, 0.21, fall.age)
      const scrape = this.airborne ? 0 : 1 - smooth(0.22, 0.7, progress)
      this.speed = Math.max(
        4,
        this.speed * Math.exp(-dt * (5.8 * contact + 1.06 * scrape)),
      )
      deflect = fall.side * (1.93 * contact + 0.38 * scrape)
      if (progress >= 1) this.fall = undefined
    }
    // Even a key press entirely between two display frames gets a short,
    // predictable edge impulse. Analogue steering never snaps to full lock.
    if (input.tap) {
      this.pulse = input.tap
      this.pulseTime = 0.054
      input.tap = 0
    }
    this.pulseTime -= dt
    const control =
      steering *
      clamp(input.steer || (this.pulseTime > 0 ? this.pulse : 0), -1, 1)
    this.popupTime -= dt
    this.impact = Math.max(0, this.impact - dt * 2.5)
    this.landingBend = damp(this.landingBend, this.impact, 18, dt)
    this.jumpTimer -= dt
    // Pressure rolls the skis onto their edges immediately. Momentum changes
    // along an arc. A quick tap trims the line, a long press traverses.
    const speed = clamp(this.speed / 40)
    const fast = smooth(24, 44, this.speed)
    this.braking = damp(this.braking, input.brake ? steering : 0, 10, dt)
    this.tuck = damp(
      this.tuck,
      input.tuck && !input.brake ? steering : 0,
      6,
      dt,
    )
    const reversing = control * this.yaw < 0
    const grip =
      1.81 -
      speed ** 2 * 0.67 +
      this.braking * 0.46 -
      0.075 * this.tuck +
      0.12 * groomed -
      0.12 * depth
    // Open the radius at speed. Coming off an edge should describe a
    // second arc, including when swapping straight from left to right.
    const arc = reversing ? 1 : 1 - (this.yaw / MAX_YAW) ** 2
    const releaseRate = 1.68 - 0.42 * speed
    const centre = clamp(this.yaw * 4.8, -releaseRate, releaseRate)
    const targetRate = control * grip * arc - (1 - Math.abs(control)) * centre
    const rate = this.airborne ? 0.22 * control : targetRate
    this.yawRate = damp(
      this.yawRate,
      rate + deflect,
      this.airborne ? 14 : 15.5,
      dt,
    )
    if (this.wallFlight) {
      const wall = this.wallFlight
      const t = (this.airTime + dt) / wall.duration
      const exit = smooth(0.35, 3.4, wall.drift * wall.side)
      const landing = mix(
        wall.to,
        Math.atan2(wall.vx + wall.drift, wall.vd),
        exit,
      )
      const yaw = mix(wall.from, landing, smooth(0, 1, t))
      this.yawRate = (yaw - this.yaw) / dt
      this.yaw = yaw
    } else {
      this.yaw = clamp(this.yaw + dt * this.yawRate, -MAX_YAW, MAX_YAW)
    }
    const pressure = clamp(
      control * 0.44 +
        this.yawRate * (0.22 + 0.104 * Math.abs(control)) +
        this.yaw * 0.12,
      -1,
      1,
    )
    this.turn = damp(this.turn, pressure, this.airborne ? 6 : 13, dt)
    this.slip = damp(
      this.slip,
      this.airborne
        ? 0
        : this.yawRate *
            (0.039 +
              this.braking * 0.07 +
              0.035 * depth -
              0.016 * groomed +
              0.014 * tracked),
      14,
      dt,
    )
    this.turnLoad = damp(this.turnLoad, Math.abs(this.turn), 11, dt)

    // Keep the centre of mass moving through edge changes. The critically
    // damped response gives the feet a head start, with no pendulum bounce.
    const goal = this.airborne ? 0 : clamp(this.turn * 1.08, -1, 1)
    const omega = 20
    const diff = this.lean - goal
    const bend = this.leanSpeed + omega * diff
    const decay = Math.exp(-omega * dt)
    this.lean = goal + (diff + bend * dt) * decay
    this.leanSpeed = (this.leanSpeed - omega * bend * dt) * decay
    this.release = damp(
      this.release,
      smooth(1.7, 5.5, Math.abs(this.leanSpeed)) * (1 - Math.abs(this.lean)),
      14,
      dt,
    )
    // A single pole swing leads each new turn, including direct reversals.
    this.swing = damp(this.swing, 0, 8, dt)
    if (
      Math.abs(control) > 0.24 &&
      control * this.lastSteer <= 0 &&
      !this.airborne
    )
      this.swing = control
    this.plant = damp(this.plant, this.swing * 1.62, 21, dt)
    if (Math.abs(control) < 0.09 || Math.abs(control) > 0.24)
      this.lastSteer = control
    const side = Math.sin(this.yaw),
      forward = Math.cos(this.yaw)
    const ground = height(this.x, this.d)
    const ahead = height(this.x + side * 0.85, this.d + forward * 0.85)
    const rawGrade = (ground - ahead) / 0.85
    const grade = clamp(rawGrade, this.snow.pipe > 0.5 ? -1 : -0.48, 1)
    let flightTime = dt
    if (!this.airborne) {
      // Sustained pressure cuts into the snow. A short correction barely
      // scrubs speed, while linked turns keep shedding it between edges.
      const load = 0.6 * Math.abs(control) + 0.4 * this.turnLoad
      this.edge = damp(this.edge, load, load > this.edge ? 7 : 3.8, dt)
      // Speed is measured in the horizontal plane. Project gravity onto
      // the line of travel, then back onto that plane. Tucking reduces air
      // drag. It cannot power the skis up a ramp or across flat snow.
      const pull = (DOWNHILL_GRAVITY * grade) / (1 + grade * grade)
      const air =
        0.00565 - 0.00145 * this.tuck + 0.0028 * smooth(43, 49, this.speed)
      const snow = 0.96 - 0.64 * groomed + depth * (1.25 + 0.075 * this.speed)
      const scrub =
        (0.013 + 0.011 * fast + 0.002 * depth - 0.0015 * groomed) *
          this.edge ** 2 +
        0.009 * side ** 2
      const acceleration =
        pull -
        snow -
        (air + 0.0028 * depth + scrub) * this.speed ** 2 -
        this.braking * 23
      this.speed = clamp(
        this.speed + acceleration * dt * (0.5 + 0.5 * steering),
        4,
        MAX_SPEED,
      )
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
      const travel = this.speed * dt
      const park = this.area === PARK
      // Re-arm a wall after skiing back inside it. A glancing touch
      // during re-entry is still part of the same hit.
      if (this.usedWall && this.snow.across * this.usedWall < PIPE_LIP - 1.5)
        this.usedWall = 0
      const lip = this.nextLip(dt, side, forward)
      // A jump pressed on the transition loads the skis until the rim.
      // Jumping from an earlier, shallower tangent would hit the wall again.
      const pop = input.jump && !fall && this.jumpTimer <= 0
      if (pop && !lip && this.nextLip(0.24, side, forward)) this.popTimer = 0.27
      const loaded = this.popTimer > 0
      if (loaded) this.popTimer -= dt
      const manual = loaded ? this.popTimer <= 0 : pop
      const ledge =
        !park &&
        rawGrade > 1.12 &&
        ground - height(this.x + side * travel, this.d + forward * travel) >
          travel * 1.06
      const kicker = !park && atKicker(this.x, this.d)
      const windLip =
        kicker && this.speed > 9 && this.floorSpeed + grade * this.speed > 3.1
      // A swept crossing can only happen once. A second ramp immediately
      // after landing must not be suppressed by the manual jump cooldown.
      if (
        lip ||
        manual ||
        (this.jumpTimer <= 0 && (ledge || (!fall && windLip)))
      ) {
        this.popTimer = 0
        this.airborne = true
        this.airGravity = GRAVITY
        if (lip) {
          // Start the ballistic arc at the intersection, then integrate
          // only the portion of this step that was actually in the air.
          this.y = height(lip.x, lip.d)
          flightTime *= 1 - lip.fraction
          if (lip.wall) {
            this.launchWall(lip, forward, lip.across / dt, loaded || pop)
          } else {
            // The built ramps are much steeper than natural wind lips.
            // Carry the incoming tangent and land on the following apron.
            const takeoff = this.y - height(lip.x - side, lip.d - forward)
            this.vy =
              clamp(takeoff, -0.56, 0.4) * this.speed +
              (loaded || pop ? 6.9 : 2.4)
            this.airGravity = PARK_GRAVITY
          }
        } else {
          this.vy = this.floorSpeed + (manual ? 6.9 : kicker ? 3.4 : 0)
        }
        this.airTime = 0
        this.jumpTimer = 0.38
      } else if (park || rawGrade <= 1.12) {
        this.floorSpeed = damp(this.floorSpeed, -grade * this.speed, 17, dt)
      }
    }
    // Build the rush on a flat ski. A brief correction won't reset it,
    // but a sustained carve, a brake or a fall quiets it quickly.
    const flat = (1 - smooth(0.24, 0.91, this.edge)) * (1 - this.braking)
    this.rush = damp(
      this.rush,
      fall ? 0 : smooth(16, 40, this.speed) * flat,
      4.2,
      dt,
    )
    this.queuedTime -= dt
    if (this.queuedTime <= 0) this.queued = ''
    if (!this.fall && (input.spin || input.flip)) {
      this.queued = input.flip ? 'flip' : 'spin'
      this.queuedTime = this.airborne ? 0.5 : Math.max(this.popTimer, 0.235)
    }
    input.jump = input.spin = input.flip = false
    const prevX = this.x,
      prevD = this.d
    const wall = this.wallFlight
    if (wall && this.airTime > 0.18) {
      // Scale the steering force by hang time, so a short jump can
      // still clear the rim instead of repeatedly catching the same wall.
      wall.drift += ((control * 14) / wall.duration ** 2) * flightTime
    }
    const vx = wall ? wall.vx + wall.drift : side * this.speed
    const vd = wall ? wall.vd : forward * this.speed
    const onSnow = this.speed * (dt - flightTime)
    this.x += side * onSnow + vx * flightTime
    this.d += forward * onSnow + vd * flightTime
    this.distance +=
      onSnow + (wall ? Math.hypot(vx, vd) : this.speed) * flightTime
    const floor = height(this.x, this.d)
    if (this.airborne) {
      this.airTime += flightTime
      // Reach for the landing before contact, leaving knee travel to
      // absorb the impact. Look down the trajectory, even on a drop.
      const reach = 0.19
      const targetFloor = height(this.x + vx * reach, this.d + vd * reach)
      const landing =
        this.airTime > 0.21 &&
        this.y + reach * (this.vy - 0.5 * this.airGravity * reach) < targetFloor
      this.hang = damp(this.hang, landing ? 0.12 : 1, landing ? 11 : 8, dt)
      this.y += flightTime * (this.vy - 0.5 * this.airGravity * flightTime)
      this.vy -= this.airGravity * flightTime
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
          if (!this.fall) this.tricks.push(spinning ? '360°' : 'Backflip')
          this.spin = this.flip = 0
        } else if (spinning) this.spin = progress
        else this.flip = progress
      }
      if (this.y <= floor) {
        this.impact = clamp((-this.vy - grade * this.speed) / 17, 0.2, 1)
        this.y = floor
        this.airborne = false
        this.wallFlight = undefined
        this.lastGrade = grade
        this.floorSpeed = -this.speed * grade
        this.jumpTimer = 0.2
        const rotation = this.flip || this.spin
        if (this.fall || (rotation > 0.12 && rotation < 0.77)) {
          if (!this.fall) this.wipeout(this.spinDirection)
          else if (this.fall.time === 0)
            this.fall.tumble = Math.sin(rotation * Math.PI)
          this.impact = 1
        } else if (this.airTime > 0.23) {
          if (rotation >= 0.77)
            this.tricks.push(this.flip ? 'Backflip' : '360°')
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
        this.queued = ''
        // Keep the actual orientation on the frame of contact. Unwind a
        // shallow attempt, or carry a committed rotation through the fall.
        this.landingRotation = rotation
        this.settling = 0
      }
    } else {
      if (this.spin || this.flip) {
        const amount = this.landingRotation
        const committed = amount > 0.36
        const arc = committed ? 1 - amount : amount
        this.settling += dt / (this.fall ? 0.108 + 0.45 * arc : 0.145)
        const settle = committed
          ? mix(amount, 1, this.settling)
          : amount * (1 - smooth(0, 1, this.settling))
        if (this.settling >= 1) this.spin = this.flip = 0
        else if (this.spin) this.spin = settle
        else this.flip = settle
      }
      this.hang = damp(this.hang, 0, 10, dt)
      this.y = floor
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
      this.airborne
        ? 0
        : clamp(Math.atan(slope * Math.cos(this.pitch)), -0.64, 0.64),
      14,
      dt,
    )
    if (this.race) this.race.elapsed += dt
    for (const p of near) {
      const dx = this.x - p.x,
        dd = this.d - p.d
      if (Math.abs(dd) > Math.max(5, p.radius + 0.24)) continue
      if (
        p.radius &&
        !this.crash &&
        p !== this.lastObstacle &&
        this.y < p.y + p.top &&
        dx * dx + dd * dd < (p.radius + 0.24) ** 2
      ) {
        // A large buttress can still surround the skier as they stand.
        // One contact produces one fall, even at minimum speed.
        this.lastObstacle = p
        const across = dx * forward - dd * side
        this.wipeout(
          Math.abs(across) > 0.035 ? across : this.lean || this.yaw || 1,
        )
      }
      const race = p.course
      if (
        !race ||
        this.crash ||
        p.d <= prevD ||
        p.d > this.d ||
        this.y - p.y >= 3
      )
        continue
      const crossing = (p.d - prevD) / (this.d - prevD)
      const offset = Math.abs(mix(prevX, this.x, crossing) - (p.gateX ?? p.x))
      if (p.model === 'Start' && offset < 6.85) {
        this.race = { course: race, elapsed: dt * (1 - crossing), hits: 0 }
        this.announce('Race on')
        continue
      }
      const active = this.race
      if (
        !active ||
        active.course.x !== race.x ||
        active.course.start !== race.start
      )
        continue
      if (p.model === 'Finish' && offset < 6.85) {
        const seconds = active.elapsed - dt * (1 - crossing)
        const clean = active.hits === race.gates
        if (clean) this.points += 500
        this.announce(
          (clean ? 'Perfect +500' : active.hits + '/' + race.gates + ' gates') +
            ' · ' +
            seconds.toFixed(2) +
            's',
        )
        this.popupTime = 2.6
        this.race = undefined
      } else if (p.gateX !== undefined && p.d > this.nextGate && offset < 5) {
        this.nextGate = p.d
        active.hits++
        this.gates++
        this.points += 100
        this.announce('Gate  +100')
      }
    }
    if (
      this.race &&
      (this.d >= this.race.course.finish ||
        Math.abs(this.x - this.race.course.x) > 43)
    ) {
      this.race = undefined
      if (!this.crash) this.announce('Course exited')
    }
    this.area = region(this.x, this.d)
    this.snow = this.mountain.snow(this.x, this.d)
  }

  private nextLip(seconds: number, side: number, forward: number) {
    if (this.area !== PARK || this.fall || this.speed <= 9) return
    const reach = this.speed * seconds
    const lip = this.mountain.parkTakeoff(
      this.x,
      this.d,
      side * reach,
      forward * reach,
      this.snow,
    )
    if (lip?.wall && lip.wall === this.usedWall) return
    return lip
  }

  private launchWall(
    lip: { x: number; d: number; wall: number },
    forward: number,
    across: number,
    pop: boolean,
  ) {
    // Aim down the pipe, slightly inside the next transition. Resolve
    // the takeoff velocity once, then let gravity and steering take over.
    const duration = 0.85 + 0.66 * smooth(6, 26, across) + (pop ? 0.2 : 0)
    const vd = forward * this.speed
    const d = lip.d + vd * duration
    const { trail, height } = this.mountain
    const center = lip.x - trail(lip.x, d).across
    const x = center + lip.wall * (PIPE_LIP - 2.25)
    const vx = (x - lip.x) / duration
    this.vy = (height(x, d) - this.y) / duration + 0.5 * GRAVITY * duration
    this.usedWall = lip.wall
    this.wallFlight = {
      side: lip.wall,
      vx,
      vd,
      duration,
      from: this.yaw,
      to: clamp(Math.atan2(vx, vd) - lip.wall * 0.43, -MAX_YAW, MAX_YAW),
      drift: 0,
    }
  }

  private wipeout(direction: number) {
    const strength = smooth(6, 38, this.speed)
    const tumble = this.airborne
      ? 0
      : Math.sin((this.flip || this.spin) * Math.PI)
    this.fall = {
      side: Math.sign(direction),
      strength,
      tumble,
      duration: 1.09 + 0.36 * strength + 0.17 * tumble,
      age: 0,
      time: 0,
    }
    this.queued = ''
    this.popTimer = 0
    this.tricks.length = 0
    this.impact = 1
    this.announce('Wipeout')
  }
}
