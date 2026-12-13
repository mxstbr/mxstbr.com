import { clamp } from './mountain'
import type { Controls } from './physics'

type Point = Pick<
  PointerEvent,
  'pointerId' | 'clientX' | 'clientY' | 'pointerType' | 'timeStamp'
>
type Swipe = {
  id: number
  axis: 'steer' | 'pace'
  origin: number
  range: number
  start: number
  x: number
  y: number
  tap: boolean
  still: boolean
}

// The side where a thumb lands owns that pointer until release, even
// when the thumbs cross the middle or lift in the opposite order.
export class Swipes {
  steer?: Swipe
  pace?: Swipe

  start(e: Point, width: number, height: number, air?: Controls) {
    const mouse = e.pointerType === 'mouse'
    const axis = mouse || e.clientX < width * 0.5 ? 'steer' : 'pace'
    if (this[axis]) return false
    const range = mouse
      ? Math.min(147, width * 0.21)
      : clamp(Math.min(width, height) * 0.155, 48, 86)
    this[axis] = {
      id: e.pointerId,
      axis,
      range,
      origin: axis === 'steer' ? e.clientX : -e.clientY,
      start: e.timeStamp,
      x: e.clientX,
      y: e.clientY,
      tap: !air && axis === 'pace',
      still: !!air,
    }
    if (air) air.grab = axis === 'pace' ? 1 : -1
    return true
  }

  private get(id: number) {
    return this.steer?.id === id
      ? this.steer
      : this.pace?.id === id
        ? this.pace
        : undefined
  }

  move(e: Point, input: Controls) {
    const swipe = this.get(e.pointerId)
    if (!swipe) return
    if (
      (swipe.tap || swipe.still) &&
      Math.hypot(e.clientX - swipe.x, e.clientY - swipe.y) > 9
    ) {
      swipe.tap = false
      if (swipe.still) {
        swipe.still = false
        input.grab = this.pace?.still ? 1 : this.steer?.still ? -1 : 0
      }
    }
    const position = swipe.axis === 'steer' ? e.clientX : -e.clientY
    const offset = position - swipe.origin
    // Give the thumb room to rest, then roll in pressure smoothly.
    // Slide the origin at full travel so a reversal never needs a re-grip.
    const dead = e.pointerType === 'mouse' ? 0 : 4
    const amount = clamp((Math.abs(offset) - dead) / (swipe.range - dead))
    input[swipe.axis] = Math.sign(offset) * amount * (0.74 + 0.26 * amount)
    if (amount === 1) swipe.origin = position - Math.sign(offset) * swipe.range
    return swipe.axis
  }

  end(e: Point, input: Controls, released: boolean) {
    const swipe = this.get(e.pointerId)
    if (!swipe) return
    if (released) {
      this.move(e, input)
      if (swipe.tap && e.timeStamp - swipe.start < 225) input.jump = true
      if (
        !swipe.still &&
        swipe.axis === 'steer' &&
        e.timeStamp - swipe.start < 85
      )
        input.tap = input.steer
    }
    input[swipe.axis] = 0
    this[swipe.axis] = undefined
    if (swipe.still)
      input.grab = this.pace?.still ? 1 : this.steer?.still ? -1 : 0
    return swipe.axis
  }
}
