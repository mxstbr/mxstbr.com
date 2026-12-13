import {
  clamp,
  mix,
  smooth,
  type Course,
  type Mountain,
  type Prop,
  BASE_GRADE,
  GATE_WIDTH,
  PIPE_LIP,
  WILD,
  PARK,
} from './mountain'
import { MogulLine, LANE_WIDTH, SWING, mogulPhase } from './moguls'
import { bank, project } from './halfpipe'
import { Rotation } from './rotation'

export const MAX_YAW = 1.06
export const MAX_SPEED = 51
// Distance and speed are scaled for the short runs between features.
const DOWNHILL_GRAVITY = 36
const GRAVITY = 16.8
const PARK_GRAVITY = 32

export const controls = () => ({
  steer: 0,
  tap: 0,
  pace: 0,
  jump: false,
  spin: false,
  flip: false,
  grab: 0,
})
export type Controls = ReturnType<typeof controls>
export const damp = (n: number, target: number, rate: number, dt: number) =>
  mix(n, target, 1 - Math.exp(-dt * rate))

export type DropIn = { x: number; d: number }

export function readDrop(value: string | null): DropIn | undefined {
  if (!value || !/^[-+]?\d+(?:\.\d+)?,\d+(?:\.\d+)?$/.test(value)) return
  const [x, d] = value.split(',').map(Number)
  if (Math.abs(x) <= 1e8 && d <= 1e8) return { x, d }
}

export class Run {
  x = 0
  d = 0
  y: number
  snow: ReturnType<Mountain['snow']>
  constructor(
    readonly mountain: Mountain,
    { x, d }: DropIn = { x: 0, d: 0 },
  ) {
    this.x = x
    this.d = d
    this.snow = mountain.snow(x, d)
    this.area = mountain.region(x, d)
    this.y = mountain.height(x, d)
  }
  distance = 0
  points = 0
  carvePoints = 0
  linkedTurns = 0
  longestLink = 0
  private transfer = 0
  private edgeValue = 0
  gates = 0
  readonly moguls = new MogulLine()
  speed = 7
  vy = 0
  turn = 0
  yawRate = 0
  braking = 0
  compression = 0
  turnLoad = 0
  private edge = 0
  // An edge stores energy while it bends through the turn.
  private edgeSide = 0
  private edgeAngle = 0
  private edgeTime = 0
  private unwind = 0
  private edgeLoad = 0
  private spring = 0
  private springTime = 0
  private radius = 0
  releaseSide = 0
  snap = 0
  flex = 0
  rebound = 0
  carve = 0
  float = 0
  wobble = 0
  chatter = 0
  private weave = 0
  rush = 0
  lean = 0
  release = 0
  slip = 0
  plant = 0
  private leanSpeed = 0
  private lastSteer = 0
  private swing = 0
  private pulse = 0
  private pulseTime = 0
  private lastGrade = BASE_GRADE
  yaw = 0
  wallYaw = 0
  pitch = -Math.atan(BASE_GRADE)
  roll = 0
  tuck = 0
  airborne = false
  // Optional excursions affect the next takeoff only. The landing keeps
  // its launch gravity even if the encounter ends during a long flight.
  moon = false
  trampoline = false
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
  impact = 0
  landingBend = 0
  readonly rotation = new Rotation()
  popup = ''
  popupTime = 0
  nextGate = -1
  area = WILD
  race?: { course: Course; elapsed: number; hits: number; missed: boolean }
  private lastObstacle?: Prop
  private jumpTimer = 0
  private popTimer = 0
  private usedWall = 0
  private airGravity = GRAVITY
  private wallFlight?: {
    side: number
    vx: number
    vd: number
    grade: number
    center: number
    exit: boolean
  }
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

  get rhythm() {
    return clamp(Math.max(this.linkedTurns / 4, this.moguls.streak / 8))
  }

  get extension() {
    return clamp(this.springTime)
  }
  get bend() {
    return this.flex + this.spring * (1 - smooth(0, 0.29, this.springTime))
  }

  get crouch() {
    return mix(0.72 * this.rush, 1, this.tuck)
  }

  // The lens follows the intended line while the skis hunt for an edge.
  get heading() {
    return this.yaw - this.weave
  }

  get stance() {
    return (
      0.153 -
      0.039 * this.snow.depth +
      (0.032 + 0.043 * this.carve - 0.023 * this.float) * this.turnLoad +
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
    const { groomed, depth, tracked, ice, slush, wind, bumps, hump } = this.snow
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
    const pace = this.airborne ? 0 : input.pace * steering
    this.braking = damp(this.braking, clamp(-pace), 10, dt)
    this.tuck = damp(this.tuck, clamp(pace), 6, dt)
    // Ease pressure through a surface change rather than switching the
    // steering response at the groomer boundary.
    this.carve = damp(this.carve, groomed * (1 - 0.66 * depth), 10, dt)
    this.float = damp(
      this.float,
      smooth(0.25, 0.94, depth) * (1 - slush),
      9,
      dt,
    )
    const { carve, float, heading } = this
    const inPipe =
      this.snow.pipe >= 0.72 && Math.abs(this.snow.across) <= PIPE_LIP
    const wallBank = inPipe ? bank(this.snow.across) : 0
    const slopeForce = -GRAVITY * wallBank
    const reversing = control * heading < 0
    const grip =
      1.83 -
      speed ** 2 * 0.67 +
      this.braking * 0.46 -
      0.075 * this.tuck +
      0.54 * carve -
      0.22 * float +
      0.07 * tracked -
      0.48 * ice -
      0.21 * slush +
      1.96 * bumps
    // Open the radius at speed. Coming off an edge should describe a
    // second arc, including when swapping straight from left to right.
    const arc = reversing ? 1 : 1 - (heading / MAX_YAW) ** 2
    const releaseRate =
      1.68 - 0.42 * speed + 0.3 * carve - 0.15 * float - 0.37 * ice
    const centre = clamp(
      heading * (4.8 + 1.32 * carve - 0.84 * float - 1.75 * ice),
      -releaseRate,
      releaseRate,
    )
    // Gravity turns a slow approach back into the pipe. Steep snow
    // limits how much edge input can alter that trajectory.
    // On firm snow, keep the early bite of a short turn but draw out the
    // middle of a longer one. A reversal always takes the new edge at once.
    const sweep = reversing ? 0 : carve * smooth(0.29, 0.72, this.edgeTime)
    // The outside ski bites as the rider crosses it. Roll the pressure off
    // through the fall line without a step in yaw rate.
    const bite =
      carve *
      (0.53 * this.snap +
        fast * (0.32 + 0.38 * smooth(0, 0.16, -heading * control)))
    const turnRate =
      (control * (grip + bite) * arc * (1 - 0.26 * sweep) -
        (1 - Math.abs(control)) * centre) *
      (1 - 0.86 * Math.abs(wallBank))
    // Both shoulders of a groove resist a long skid. Banking from
    // one to the other takes short pole plants. A sustained traverse
    // breaks out of the line and can cross into the next one.
    const offset = this.x - LANE_WIDTH * Math.round(this.x / LANE_WIDTH)
    const laneForce =
      bumps *
      (1 - smooth(0.47, 0.77, this.edgeTime)) *
      (1 - smooth(1.5, 2, Math.abs(offset)))
    const targetRate = mix(
      turnRate,
      control * 4.5 * arc - 3 * offset - 9 * heading,
      laneForce,
    )
    const rate = this.airborne ? 0 : targetRate
    this.yawRate = damp(
      this.yawRate,
      rate + deflect,
      this.airborne
        ? 14
        : 15.5 + 8.5 * carve - 7.2 * float - 6.1 * ice - 4 * slush + 14 * bumps,
      dt,
    )
    // A very fast, flat ski wanders. Use distance, not frame noise, so
    // the same snow gives the same small corrections at any frame rate.
    const loose =
      this.airborne || fall
        ? 0
        : smooth(
            36 - 1.8 * tracked - 4.5 * ice - 2.6 * wind,
            46 - 3 * ice,
            this.speed,
          ) *
          (1 -
            smooth(
              0.05,
              0.45,
              Math.abs(control) + Math.abs(heading) + this.braking,
            ))
    this.wobble = damp(this.wobble, loose, loose > this.wobble ? 1.42 : 9, dt)
    const s = this.distance
    this.chatter =
      (this.wobble + 0.19 * ice * this.turnLoad + 0.11 * wind) *
      (0.62 * Math.sin(s * 0.51) + 0.38 * Math.sin(s * 0.88 + 1))
    this.weave = this.airborne
      ? 0
      : this.wobble *
        (0.051 * Math.sin(s * 0.135) +
          0.023 * Math.sin(s * 0.26 + 1.5) +
          0.012 * Math.sin(s * 0.414))
    if (wind && !this.airborne && !fall)
      this.weave +=
        wind *
        0.032 *
        Math.sin(0.085 * this.d + 0.017 * this.x) *
        smooth(10, 32, this.speed) *
        (1 - 0.8 * this.turnLoad)
    if (this.wallFlight) {
      const wall = this.wallFlight
      const vertical = this.vy + wall.grade * wall.vd
      // The skis follow the arc through its apex. There's no fixed
      // flight duration, steering target or predetermined touchdown.
      const landing = Math.atan2(
        wall.exit && this.airTime > 0.3 ? wall.vx : wall.side * vertical,
        wall.vd,
      )
      this.yaw = damp(this.yaw, clamp(landing, -MAX_YAW, MAX_YAW), 10, dt)
      this.yawRate = 0
    } else {
      const bankRate = this.airborne
        ? 0
        : (slopeForce * Math.cos(heading)) / this.speed
      this.yaw = clamp(
        (this.airborne ? this.yaw : heading + this.weave) +
          dt * (this.yawRate + bankRate),
        -MAX_YAW,
        MAX_YAW,
      )
    }
    const pressure = clamp(
      control * 0.44 +
        this.yawRate * (0.22 + 0.104 * Math.abs(control)) +
        this.yaw * 0.12,
      -1,
      1,
    )
    this.turn = damp(
      this.turn,
      pressure,
      this.airborne ? 6 : 13 + 5 * carve - 2.5 * float,
      dt,
    )
    this.slip = damp(
      this.slip,
      this.airborne
        ? 0
        : this.yawRate *
            (0.039 +
              this.braking * 0.07 +
              0.09 * float -
              0.029 * carve +
              0.014 * tracked +
              0.19 * ice +
              0.034 * slush),
      14,
      dt,
    )
    this.turnLoad = damp(this.turnLoad, Math.abs(this.turn), 11, dt)

    this.loadEdge(
      control,
      dt,
      !inPipe && !this.race && bumps < 0.3 && pace >= -0.08,
    )
    // Keep the centre of mass moving through edge changes. The critically
    // damped response gives the feet a head start, with no pendulum bounce.
    const goal = this.airborne
      ? 0
      : clamp(
          this.turn * (1.08 + 0.11 * carve - 0.19 * float - 0.16 * ice) +
            this.weave * 3.05,
          -1,
          1,
        )
    const omega = 20 + 3 * carve - 4.2 * float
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
    const downGrade = inPipe ? ground - height(this.x, this.d + 1) : 0
    const runningGrade =
      bumps > 0
        ? (ground -
            this.snow.relief -
            ahead +
            this.mountain.trail(this.x + side * 0.85, this.d + forward * 0.85)
              .relief) /
          0.85
        : rawGrade
    const grade = inPipe
      ? clamp(downGrade * forward, -0.45, 1)
      : clamp(runningGrade, -0.48, 1)
    let flightTime = dt
    if (!this.airborne) {
      // Sustained pressure cuts into the snow. A short correction barely
      // scrubs speed, while linked turns keep shedding it between edges.
      const load = 0.6 * Math.abs(control) + 0.4 * this.turnLoad
      this.edge = damp(this.edge, load, load > this.edge ? 7 : 3.8, dt)
      // Speed is measured in the horizontal plane. Project gravity onto
      // the line of travel, then back onto that plane. Tucking reduces air
      // drag. It cannot power the skis up a ramp or across flat snow.
      const pull =
        (DOWNHILL_GRAVITY * grade) / (1 + grade * grade) + slopeForce * side
      const air =
        0.00565 - 0.00145 * this.tuck + 0.0028 * smooth(45, 54, this.speed)
      const snow =
        0.96 -
        0.64 * groomed +
        depth * (1.25 + 0.075 * this.speed) -
        0.71 * ice +
        slush * (1.65 + 0.115 * this.speed) +
        bumps * (0.43 + 5.4 * hump * hump)
      // As the ski straightens, the rider unweights it for the edge change.
      const unload = this.snap * smooth(0.05, 0.32, grade)
      const running = this.flex * carve
      const scrub =
        (0.0094 +
          0.0066 * fast +
          0.0009 * depth -
          0.0027 * carve +
          0.0031 * slush -
          0.0031 * ice) *
          this.edge ** 2 *
          (1 - 0.73 * unload) *
          (1 - 0.46 * running) +
        (0.0058 - 0.0035 * running) * side ** 2
      const rebound =
        unload *
        mix(28 + 8 * carve - 7 * float - 12 * slush - 18 * ice, 11.7, bumps) *
        (1 - 0.79 * smooth(36, 47, this.speed))
      const acceleration =
        pull +
        rebound -
        snow -
        (air + 0.0028 * depth + 0.052 * bumps + scrub) * this.speed ** 2 -
        this.braking * (23 - 9.8 * ice + 3.2 * slush)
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
      const bounce = this.trampoline && !fall
      this.trampoline = false
      const pop = bounce || (input.jump && !fall && this.jumpTimer <= 0)
      if (pop && !lip && this.nextLip(0.24, side, forward)) this.popTimer = 0.27
      const loaded = this.popTimer > 0
      if (loaded) this.popTimer -= dt
      const manual =
        Math.abs(wallBank) < 0.34 && (loaded ? this.popTimer <= 0 : pop)
      if (pop && Math.abs(wallBank) >= 0.34 && !lip) this.popTimer = 0.33
      const ledge =
        !park &&
        bumps < 0.3 &&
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
        this.rotation.launch(input, manual || loaded || pop)
        this.airGravity = GRAVITY
        if (lip) {
          // Start the ballistic arc at the intersection, then integrate
          // only the portion of this step that was actually in the air.
          this.y = height(lip.x, lip.d)
          flightTime *= 1 - lip.fraction
          if (lip.wall) {
            this.launchWall(
              lip,
              forward,
              lip.across / dt,
              loaded || pop,
              control,
            )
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
        if (!lip?.wall) {
          if (bounce) this.vy = Math.max(this.vy, this.floorSpeed + 13.4)
          if (this.moon && (manual || pop)) this.airGravity *= 0.48
        }
        this.airTime = 0
        this.jumpTimer = 0.38
      } else if (park || bumps > 0.3 || rawGrade <= 1.12) {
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
    if (!this.airborne) flightTime = 0
    input.jump = false
    const prevX = this.x,
      prevD = this.d
    const wall = this.wallFlight
    if (wall && wall.exit) {
      if (control * wall.side < 0.35) wall.exit = false
      else if (this.airTime > 0.14) wall.vx += wall.side * flightTime * 7.6
    }
    const vx = wall ? wall.vx : side * this.speed
    const vd = wall ? wall.vd : forward * this.speed
    const onSnow = this.speed * (dt - flightTime)
    const dx = side * onSnow
    this.x +=
      (inPipe && onSnow ? project(this.snow.across, dx) : dx) + vx * flightTime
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
      if (!fall) this.rotation.step(flightTime, input, landing)
      if (this.y <= floor) {
        this.impact = clamp((-this.vy - grade * this.speed) / 17, 0.2, 1)
        this.y = floor
        this.airborne = false
        if (wall) {
          // Convert vertical motion back into speed along the curved landing.
          const s = bank(this.x - wall.center)
          const vertical = this.vy + wall.grade * vd
          const traverse = s ? vx * Math.sqrt(1 - s * s) + vertical * s : vx
          this.speed = clamp(Math.hypot(vd, traverse), 4, MAX_SPEED)
          this.yaw = clamp(Math.atan2(traverse, vd), -MAX_YAW, MAX_YAW)
          this.impact *= 1 - 0.66 * Math.abs(s)
        }
        this.wallFlight = undefined
        this.lastGrade = grade
        this.floorSpeed = -this.speed * grade
        this.jumpTimer = 0.2
        const rotation = this.rotation
        rotation.contact(!!this.fall)
        if (this.fall || !rotation.aligned) {
          if (!this.fall) this.wipeout(rotation.spin || this.yaw || 1)
          else if (this.fall.time === 0) this.fall.tumble = rotation.tumble
          this.impact = 1
        } else if (this.airTime > 0.23) {
          const bonus =
            Math.round(this.airTime * 50) +
            rotation.turns ** 2 * 200 +
            rotation.grabPoints
          this.points += bonus
          this.announce(
            (rotation.trick || this.airTime.toFixed(1) + 's air') +
              '  +' +
              bonus,
          )
        }
      }
    } else {
      this.rotation.settle(dt, !!this.fall)
      this.hang = damp(this.hang, 0, 10, dt)
      this.y = floor
    }
    const wallSine =
      inPipe && !this.airborne ? bank(this.snow.across + this.x - prevX) : 0
    const bankYaw = Math.atan2(
      side * Math.sqrt(1 - wallSine * wallSine),
      forward,
    )
    this.wallYaw = damp(
      this.wallYaw,
      wallSine ? bankYaw - this.yaw : 0,
      wallSine ? 32 : 9,
      dt,
    )
    this.pitch = damp(
      this.pitch,
      this.airborne
        ? clamp(Math.atan2(this.vy, this.speed), -0.56, 0.38)
        : wallSine
          ? Math.atan2(
              side * wallSine - grade,
              Math.sqrt(1 - (side * wallSine) ** 2),
            )
          : -Math.atan(mix(grade, this.lastGrade, 0.26)),
      this.airborne ? 6 : wallSine ? 36 : 19 - 11 * bumps - 5 * wind,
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
        : wallSine
          ? Math.asin(
              clamp(
                (wallSine * Math.cos(bankYaw) +
                  Math.sqrt(1 - wallSine ** 2) *
                    downGrade *
                    Math.sin(bankYaw)) /
                  Math.sqrt(1 + downGrade * downGrade * (1 - wallSine ** 2)),
                -0.994,
                0.994,
              ),
            )
          : clamp(Math.atan(slope * Math.cos(this.pitch)), -0.64, 0.64),
      wallSine ? 36 : 14 - 7 * bumps,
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
      if (!race || p.d <= prevD || p.d > this.d) continue
      const crossing = (p.d - prevD) / (this.d - prevD)
      const offset = Math.abs(mix(prevX, this.x, crossing) - (p.gateX ?? p.x))
      const valid = !this.crash && this.y - p.y < 3
      if (p.model === 'Start' && valid && offset < 6.85) {
        this.race = {
          course: race,
          elapsed: dt * (1 - crossing),
          hits: 0,
          missed: false,
        }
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
      if (p.model === 'Finish' && valid && offset < 6.85) {
        const seconds = active.elapsed - dt * (1 - crossing)
        const clean = active.hits === race.gates
        if (clean) this.points += 500
        this.announce(
          clean
            ? 'Perfect +500 · ' + seconds.toFixed(2) + 's'
            : active.hits + '/' + race.gates + ' gates · DNF',
        )
        this.popupTime = 2.6
        this.race = undefined
      } else if (p.gateX !== undefined && p.d > this.nextGate) {
        this.nextGate = p.d
        if (!valid || offset + this.stance > GATE_WIDTH / 2) {
          active.missed = true
          if (!this.crash) this.announce('Gate missed')
          continue
        }
        active.hits++
        this.gates++
        this.points += 100
        this.announce('Gate ' + active.hits + '  +100')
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
    const linked = this.moguls.step(
      prevD,
      this.d,
      this.x,
      control,
      this.airborne || this.fall ? 0 : bumps,
    )
    if (linked) {
      this.points += linked
      this.announce('Perfect line  +' + linked)
    }
    this.area = region(this.x, this.d)
    this.snow = this.mountain.snow(this.x, this.d)
  }

  private loadEdge(control: number, dt: number, freeSkiing: boolean) {
    if (this.airborne || this.fall || this.braking > 0.25) {
      this.edgeSide =
        this.edgeAngle =
        this.edgeTime =
        this.edgeLoad =
        this.flex =
          0
      this.snap = this.rebound = this.spring = 0
      this.transfer = this.linkedTurns = 0
      return
    }

    // Follow the actual arc under load. A short tap can't bend the ski,
    // and holding the traverse too long washes the pressure away.
    const side = Math.abs(control) > 0.21 ? Math.sign(control) : 0
    this.transfer = Math.max(0, this.transfer - dt)
    if (!freeSkiing) this.transfer = this.linkedTurns = 0
    if (!side && !this.edgeSide && !this.transfer) this.linkedTurns = 0
    if (side !== this.edgeSide) {
      if (this.edgeSide && this.flex > 0) {
        this.spring = this.flex
        this.springTime = 0
        this.releaseSide = this.edgeSide
        this.radius = smooth(0.34, 1.05, this.edgeAngle)
        // Releasing the key unweights the ski. Let a thumb cross centre
        // before requiring a commitment to the opposite edge for points.
        if (freeSkiing && this.flex >= 0.58) {
          this.transfer = 0.36
          // Value time under load so short and long arcs score at a similar rate.
          this.edgeValue = 5 * Math.round(clamp(3 * this.edgeTime, 1, 4))
        }
      }
      if (side && this.transfer && side === -this.releaseSide) {
        this.linkedTurns++
        this.longestLink = Math.max(this.longestLink, this.linkedTurns)
        const bonus = this.edgeValue * Math.min(4, this.linkedTurns)
        this.carvePoints += bonus
        this.points += bonus
      } else if (side || !this.transfer) this.linkedTurns = 0
      if (side) this.transfer = 0
      this.edgeTime = this.edgeAngle = this.edgeLoad = this.flex = 0
      this.edgeSide = side
      this.unwind = Math.max(0, -this.heading * side)
    }
    if (side) {
      this.edgeTime += dt
      this.edgeAngle += Math.max(0, this.yawRate * side) * dt
      this.edgeLoad = Math.max(this.edgeLoad, this.turnLoad)
      // The first part of a linked turn crosses the old arc. Give the
      // skier a full release window once the new downhill edge engages.
      const arc = Math.max(0, this.edgeAngle - this.unwind * 0.78)
      const length =
        this.edgeTime -
        this.unwind * (0.41 + 0.17 * this.float - 0.13 * this.carve)
      // Pressure and direction change, not one target cadence, set the
      // useful arc. Give softer turns time to build up and big GS arcs
      // room to open, but let the edge wash out in a long traverse.
      const { float, carve } = this
      const bend =
        smooth(0.132 + 0.195 * float, 0.324 + 0.268 * float, arc) *
        smooth(0.174 + 0.025 * float, 0.287 + 0.046 * float, length) *
        smooth(0.226, 0.565, this.edgeLoad) *
        smooth(0.004, 0.152, this.heading * side)
      const hold = length - 0.36 * carve - 0.1 * float
      const rollOff =
        (1 - smooth(0.94, 1.31, hold)) * (1 - smooth(1.25, 1.78, arc))
      let ready = bend * rollOff * smooth(7, 18, this.speed)
      if (this.snow.bumps > 0) {
        // In the zipper line the skis are already turning back toward the
        // fall line at the shoulder. Load from displacement into the groove
        // and proximity to that shoulder instead of a big heading change.
        const offset =
          (this.x - LANE_WIDTH * Math.round(this.x / LANE_WIDTH)) * side
        const shoulder = mogulPhase(this.d) * side
        const jab =
          smooth(0.12, 0.244, this.edgeTime) *
          (1 - smooth(0.49, 0.69, this.edgeTime)) *
          smooth(0.24, 0.55, this.edgeAngle) *
          smooth(0.24, SWING * 0.82, offset) *
          (1 - smooth(1.23, 1.8, offset)) *
          smooth(-0.22, 0.48, shoulder) *
          smooth(4.8, 10, this.speed)
        ready = mix(ready, jab, this.snow.bumps)
      }
      this.flex = ready
    }
    // Quick taps don't create free energy. A deep bend returns more speed
    // over a longer extension than a cross-under in a mogul trough.
    const duration = mix(
      0.287 + 0.056 * this.radius + 0.053 * this.float,
      0.205,
      this.snow.bumps,
    )
    this.springTime += dt / duration
    const t = this.springTime
    this.rebound = this.spring * smooth(0, 0.227, t) * (1 - smooth(0.275, 1, t))
    this.snap =
      this.rebound * mix(0.55 + 0.45 * this.radius, 1, this.snow.bumps)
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
    steering: number,
  ) {
    // The wall redirects the transverse component upward. Preserve
    // velocity along the valley; the fall line keeps descending under us.
    const vd = forward * this.speed
    const center = lip.x - lip.wall * PIPE_LIP
    const grade =
      (this.mountain.height(center, lip.d) -
        this.mountain.height(center, lip.d + 12)) /
      12
    const lift = clamp(across * 0.94, 4, 18.4) + (pop ? 3.1 : 0)
    this.airGravity = 21
    this.vy = lift - vd * grade
    this.usedWall = lip.wall
    this.wallFlight = {
      side: lip.wall,
      vd,
      vx: -lip.wall * (0.68 + lift * 0.038),
      grade,
      center,
      exit: steering * lip.wall > 0.4,
    }
  }

  private wipeout(direction: number) {
    const strength = smooth(6, 38, this.speed)
    const tumble = this.airborne ? 0 : this.rotation.tumble
    this.fall = {
      side: Math.sign(direction),
      strength,
      tumble,
      duration: 1.09 + 0.36 * strength + 0.17 * tumble,
      age: 0,
      time: 0,
    }
    this.popTimer = 0
    this.impact = 1
    this.announce('Wipeout')
  }
}
