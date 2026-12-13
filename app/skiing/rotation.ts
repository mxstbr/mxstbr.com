import { mix, smooth } from './mountain'
import type { Controls } from './physics'

const degrees = (turns: number) => Math.round(Math.abs(turns) * 360)
const level = (value: number, interval: number, tolerance: number) =>
  Math.abs(value - Math.round(value / interval) * interval) <= tolerance

// Angular speeds are turns per second. A critically damped response
// starts with zero acceleration, and opens up faster than it winds up.
// Use the integrated curve, including its tail, to preview release.
const release = 43
class Axis {
  private rate = 0
  private acceleration = 0
  reset() {
    this.rate = this.acceleration = 0
  }
  get coast() {
    return (2 * this.rate + this.acceleration / release) / release
  }
  move(target: number, dt: number) {
    const w = target ? 22 : release
    const error = this.rate - target
    const b = this.acceleration + w * error
    const decay = Math.exp(-w * dt)
    this.rate = target + (error + b * dt) * decay
    this.acceleration = (this.acceleration - w * b * dt) * decay
    if (
      !target &&
      Math.abs(this.rate) < 0.0001 &&
      Math.abs(this.acceleration) < 0.005
    )
      this.reset()
    return target * dt + ((error + b / w) * (1 - decay) - b * dt * decay) / w
  }
}

function settleAt(turns: number) {
  return Math.sign(turns) * Math.floor(Math.abs(turns) + 0.64)
}

export class Rotation {
  spin = 0
  flip = 0
  switched = false
  fromSwitch = false
  grip = 0
  look = 0
  private hold = 0
  private longest = 0
  private grabbed = 0
  private yaw = new Axis()
  private pitch = new Axis()
  private entrySteer = 0
  private entryPace = 0
  private contactSpin = 0
  private contactFlip = 0
  private settling = 0

  launch(input: Controls, jump: boolean) {
    this.spin =
      this.flip =
      this.grip =
      this.hold =
      this.longest =
      this.grabbed =
        0
    this.fromSwitch = this.switched
    this.yaw.reset()
    this.pitch.reset()
    // Carry a pre-existing turn or tuck over a natural lip without
    // accidentally starting a trick. A fresh input in the air takes over.
    this.entrySteer = jump ? 0 : input.steer
    this.entryPace = jump ? 0 : input.pace
  }

  step(dt: number, input: Controls, landing = false) {
    this.look *= Math.exp(-10 * dt)
    const { steer, pace } = input
    if (Math.abs(steer) < 0.1 || Math.abs(steer - this.entrySteer) > 0.21)
      this.entrySteer = 0
    if (Math.abs(pace) < 0.1 || Math.abs(pace - this.entryPace) > 0.21)
      this.entryPace = 0

    const yaw = input.spin ? 1 : this.entrySteer ? 0 : steer
    const pitch = input.flip ? 1 : this.entryPace ? 0 : -pace
    this.spin += this.yaw.move(yaw * 1.15, dt)
    this.flip += this.pitch.move(pitch * 1.08, dt)

    const grab = landing ? 0 : input.grab
    this.grip = mix(this.grip, grab, 1 - Math.exp(-(grab ? 15 : 22) * dt))
    if (grab * this.grip > 0.78) {
      this.hold += dt
      if (this.hold > this.longest) {
        this.longest = this.hold
        this.grabbed = grab
      }
    } else this.hold = 0
  }

  get active() {
    return !!(this.spin || this.flip)
  }

  get aligned() {
    return level(this.spin, 0.5, 0.079) && level(this.flip, 1, 0.075)
  }

  get ready() {
    return (
      (this.turns > 0 || this.grabPoints > 0) &&
      level(this.spin + this.yaw.coast, 0.5, 0.075) &&
      level(this.flip + this.pitch.coast, 1, 0.072)
    )
  }

  get turns() {
    return (
      Math.round(Math.abs(this.spin) * 2) * 0.5 +
      Math.round(Math.abs(this.flip))
    )
  }

  get grabPoints() {
    return this.longest < 0.066
      ? 0
      : 80 + Math.floor(Math.min(1, this.longest) * 10) * 15
  }

  get label() {
    const spin = degrees(this.spin)
    const flip = degrees(this.flip)
    return [
      spin && 'Spin ' + spin + '°',
      flip && (this.flip < 0 ? 'Front ' : 'Back ') + flip + '°',
      Math.abs(this.grip) > 0.55 && (this.grip > 0 ? 'Safety' : 'Mute'),
    ]
      .filter(Boolean)
      .join(' · ')
  }

  get trick() {
    const half = Math.round(Math.abs(this.spin) * 2)
    const flip = Math.round(Math.abs(this.flip))
    return [
      half && 180 * half + '°',
      flip &&
        (flip > 1 ? flip + '× ' : '') +
          (this.flip < 0 ? 'Frontflip' : 'Backflip'),
      this.grabPoints && (this.grabbed > 0 ? 'Safety' : 'Mute'),
    ]
      .filter(Boolean)
      .join(' + ')
  }

  get tumble() {
    return Math.max(
      Math.abs(Math.sin(this.flip * Math.PI)),
      Math.abs(Math.sin(this.spin * Math.PI * 2)),
    )
  }

  contact(crash = false) {
    this.contactSpin = this.spin
    this.contactFlip = this.flip
    this.settling = 0
    if (!crash && this.aligned && Math.abs(Math.round(2 * this.spin)) % 2)
      this.switched = !this.switched
  }

  settle(dt: number, falling: boolean) {
    this.look = mix(this.look, Number(this.switched), 1 - Math.exp(-9 * dt))
    this.grip *= Math.exp(-22 * dt)
    if (!this.active) return
    // Leave the half-turn on the rig after landing. Changing the camera
    // heading or reversing world velocity would send the skier uphill.
    const spin = falling
        ? settleAt(this.contactSpin)
        : Math.round(2 * this.contactSpin) * 0.5,
      flip = settleAt(this.contactFlip)
    const arc = Math.max(
      Math.abs(spin - this.contactSpin),
      Math.abs(flip - this.contactFlip),
    )
    this.settling += dt / (falling ? 0.108 + 0.45 * arc : 0.145)
    if (this.settling >= 1) {
      this.spin = this.flip = 0
      this.fromSwitch = this.switched
    } else {
      const t = arc > 0.36 ? this.settling : smooth(0, 1, this.settling)
      this.spin = mix(this.contactSpin, spin, t)
      this.flip = mix(this.contactFlip, flip, t)
    }
  }
}
