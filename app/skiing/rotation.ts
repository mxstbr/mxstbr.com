import { clamp, mix, smooth } from './mountain'
import type { Controls } from './physics'

const stop = 24
const degrees = (turns: number) => Math.round(Math.abs(turns) * 360)
const upright = (value: number, tolerance: number) =>
  Math.abs(value - Math.round(value)) <= tolerance
const coast = (rate: number) => (rate * Math.abs(rate)) / (2 * stop)

// Angular speeds are in turns per second. Opening up stops the rotation
// faster than tucking starts it, without snapping to the nearest trick.
function accelerate(speed: number, target: number, dt: number) {
  const step = (target ? 13 : stop) * dt
  return speed + clamp(target - speed, -step, step)
}

// Carry a committed rotation through a wipeout. Unwind a shallow attempt.
function settleAt(turns: number) {
  return Math.sign(turns) * Math.floor(Math.abs(turns) + 0.64)
}

export class Rotation {
  spin = 0
  flip = 0
  private spinSpeed = 0
  private flipSpeed = 0
  private entrySteer = 0
  private entryPace = 0
  private contactSpin = 0
  private contactFlip = 0
  private settling = 0

  launch(input: Controls, jump: boolean) {
    this.spin = this.flip = this.spinSpeed = this.flipSpeed = 0
    // Carry a pre-existing turn or tuck over a natural lip without
    // accidentally starting a trick. A fresh input in the air takes over.
    this.entrySteer = jump ? 0 : input.steer
    this.entryPace = jump ? 0 : input.pace
  }

  step(dt: number, input: Controls) {
    const { steer, pace } = input
    if (Math.abs(steer) < 0.1 || Math.abs(steer - this.entrySteer) > 0.21)
      this.entrySteer = 0
    if (Math.abs(pace) < 0.1 || Math.abs(pace - this.entryPace) > 0.21)
      this.entryPace = 0

    const yaw = input.spin ? 1 : this.entrySteer ? 0 : steer
    const pitch = input.flip ? 1 : this.entryPace ? 0 : -pace
    const spin = accelerate(this.spinSpeed, yaw * 1.34, dt)
    const flip = accelerate(this.flipSpeed, pitch * 1.23, dt)
    this.spin += (this.spinSpeed + spin) * 0.5 * dt
    this.flip += (this.flipSpeed + flip) * 0.5 * dt
    this.spinSpeed = spin
    this.flipSpeed = flip
  }

  get active() {
    return !!(this.spin || this.flip)
  }

  get aligned() {
    return upright(this.spin, 0.082) && upright(this.flip, 0.072)
  }

  get ready() {
    // Account for the last few degrees the skier will coast on release.
    return (
      this.turns > 0 &&
      this.aligned &&
      upright(this.spin + coast(this.spinSpeed), 0.082) &&
      upright(this.flip + coast(this.flipSpeed), 0.072)
    )
  }

  get turns() {
    return Math.round(Math.abs(this.spin)) + Math.round(Math.abs(this.flip))
  }

  get label() {
    const spin = degrees(this.spin)
    const flip = degrees(this.flip)
    return [
      spin && 'Spin ' + spin + '°',
      flip && (this.flip < 0 ? 'Front ' : 'Back ') + flip + '°',
    ]
      .filter(Boolean)
      .join(' · ')
  }

  get trick() {
    const spin = Math.round(Math.abs(this.spin))
    const flip = Math.round(Math.abs(this.flip))
    return [
      spin && 360 * spin + '°',
      flip &&
        (flip > 1 ? flip + '× ' : '') +
          (this.flip < 0 ? 'Frontflip' : 'Backflip'),
    ]
      .filter(Boolean)
      .join(' + ')
  }

  get tumble() {
    return Math.max(
      Math.abs(Math.sin(this.flip * Math.PI)),
      Math.abs(Math.sin(this.spin * Math.PI)),
    )
  }

  contact() {
    this.contactSpin = this.spin
    this.contactFlip = this.flip
    this.settling = 0
  }

  settle(dt: number, falling: boolean) {
    if (!this.active) return
    const spin = settleAt(this.contactSpin),
      flip = settleAt(this.contactFlip)
    const arc = Math.max(
      Math.abs(spin - this.contactSpin),
      Math.abs(flip - this.contactFlip),
    )
    this.settling += dt / (falling ? 0.108 + 0.45 * arc : 0.145)
    if (this.settling >= 1) this.spin = this.flip = 0
    else {
      const t = arc > 0.36 ? this.settling : smooth(0, 1, this.settling)
      this.spin = mix(this.contactSpin, spin, t)
      this.flip = mix(this.contactFlip, flip, t)
    }
  }
}
