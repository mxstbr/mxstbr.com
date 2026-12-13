import { mix, type Mountain, type Prop } from './mountain'
import {
  itinerary,
  isStop,
  type Stamp,
  type Stop,
  type Entry,
} from './discoveries'
import type { Run } from './physics'

export type Site = {
  x: number
  d: number
  y: number
  width: number
  hit: number
}
const lanes = {
  bells: [0, 8, -4, 4, -7, 1],
  bubbles: [2, 6, -3, -8, 0, 6, 1, -6, 0],
  pins: [0, -6, 5],
  caps: [1, 7, 0, -7, 0],
}
const stride = { pins: 84, bells: 52, caps: 79, bubbles: 35 }
const reach = { pins: 3.8, bells: 4.2, caps: 2.9, bubbles: 3.25 }

export function sites(p: Run, id: Stamp, side: number) {
  const { height } = p.mountain
  const out: Site[] = []
  function place(dx: number, ahead: number, width: number) {
    const x = p.x + Math.sin(p.heading) * Math.min(23, ahead * 0.2) + dx * side
    const d = p.d + ahead
    out.push({ x, d, y: height(x, d), width, hit: -1 })
  }
  if (id in lanes) {
    const k = id as keyof typeof lanes
    lanes[k].forEach((x, i) => place(x, 103 + i * stride[k], reach[k]))
  } else if (isStop(id)) place(10, 151, 7)
  else if (id === 'mill') {
    for (let i = 0; i < 5; i++)
      place((i % 2 ? -1 : 1) * (14 + (i % 3) * 4), 93 + i * 61, 8)
  } else if (id === 'crowd') {
    for (let i = 0; i < 15; i++) {
      const gap = 7 + 2 * Math.sin(i * 0.65)
      place(-gap, 88 + i * 13, 2)
      place(gap, 88 + i * 13, 2)
    }
  } else if (id === 'train') place(0, 184, 4)
  else if (id === 'moon') place(8, 102, 5)
  return out
}

export class Encounter {
  age = 0
  readonly side: number
  readonly sites: Site[]
  readonly stop?: Stop
  readonly entry: Entry
  readonly duration: number
  visited = false
  hits = 0
  lastHit = -1
  private prevD: number
  private prevX: number
  private loaded = false
  private jumped = false
  constructor(
    readonly id: Stamp,
    p: Run,
    ordinal: number,
  ) {
    this.entry = {
      id,
      seed: p.mountain.seed,
      area: p.area,
      distance: Math.floor(p.distance),
      x: Math.round(p.x),
      d: Math.round(p.d),
    }
    this.side = p.mountain.random(ordinal, 619, 8) > 0.5 ? 1 : -1
    this.sites = sites(p, id, this.side)
    if (isStop(id)) this.stop = id
    this.duration = this.stop
      ? 10
      : id in lanes
        ? 21
        : id === 'prism' || id === 'moon'
          ? 20
          : id === 'aurora'
            ? 18
            : 13
    this.prevD = p.d
    this.prevX = p.x
    this.loaded = p.rebound > 0.25
  }

  get playing() {
    return this.id in lanes || this.id === 'prism' || this.id === 'moon'
  }

  get seconds() {
    return Math.max(0, Math.ceil(this.duration - this.age))
  }

  // The visual gap and collision exclusion must be identical.
  clears(prop: Prop) {
    if (!prop.radius || prop.course || prop.model === 'Tower') return false
    // Clear a continuous path through a glade, including the space where
    // skis travel from one target to the next. Don't erase a tree right
    // in front of the rider as the first gate appears.
    if (this.id in lanes && prop.d > this.entry.d + 61) {
      let from = this.entry.d,
        x = this.entry.x
      for (const site of this.sites) {
        if (prop.d <= site.d) {
          const centre = mix(x, site.x, (prop.d - from) / (site.d - from))
          if (Math.abs(prop.x - centre) < site.width + prop.radius + 1.8)
            return true
          break
        }
        from = site.d
        x = site.x
      }
    }
    for (const site of this.sites) {
      if (Math.abs(site.d - prop.d) > site.width + 5) continue
      if (Math.abs(site.x - prop.x) < site.width + prop.radius + 1.6)
        return true
    }
    return false
  }

  private hit(p: Run, amount: number) {
    this.hits++
    this.lastHit = this.age
    p.points += amount
  }

  step(dt: number, p: Run) {
    this.age += dt
    const { id } = this
    const finishingJump =
      id === 'moon' && this.jumped && this.age >= this.duration
    if (id in lanes) {
      for (const spot of this.sites) {
        if (spot.hit >= 0 || spot.d <= this.prevD || spot.d > p.d || p.fall)
          continue
        const t = (spot.d - this.prevD) / (p.d - this.prevD)
        const dx = Math.abs(mix(this.prevX, p.x, t) - spot.x)
        const above = p.y - p.mountain.height(p.x, p.d)
        if (
          dx > spot.width ||
          above > (id === 'bubbles' ? 5.8 : id === 'bells' ? 6 : 2.5)
        )
          continue
        if (id === 'caps') {
          if (p.airborne) continue
          p.trampoline = true
        }
        spot.hit = this.age
        this.hit(p, id === 'pins' && dx < 1.18 ? 250 : 100)
      }
    } else if (id === 'prism') {
      if (!this.loaded && p.rebound > 0.25 && !p.fall) this.hit(p, 125)
      this.loaded = p.rebound > 0.25
    } else if (id === 'moon') {
      if (this.jumped && !p.airborne && !p.fall && p.airTime > 1)
        this.hit(p, 150)
      this.jumped = p.airborne
    }
    this.prevX = p.x
    this.prevD = p.d
    if (finishingJump && p.airborne && this.age < this.duration + 6) return true
    const last = this.sites[this.sites.length - 1]
    // Keep set pieces alive behind the camera until the last one is clear.
    if (
      last &&
      !this.stop &&
      this.id !== 'moon' &&
      p.d < last.d + 25 &&
      this.age < this.duration + 12
    )
      return true
    return (
      this.age < this.duration &&
      !(last && !this.stop && this.id !== 'moon' && p.d > last.d + 54)
    )
  }
}

// The mountain is spatial. Visitors appear on the line actually skied.
// Count skiing time, so long traverses don't starve the player of encounters.
export class Excursion {
  current?: Encounter
  private queue: Stamp[]
  private until: number
  private round = 0
  private ordinal = 0
  private previous?: Stamp
  constructor(
    private slope: Mountain,
    first?: Stamp,
  ) {
    this.queue = itinerary(slope.random, 0, first)
    this.until = first ? 5 : 60 + 14 * slope.random(1, 0, 848)
  }

  step(dt: number, p: Run, ready = true) {
    if (!p.fall) this.until -= dt
    if (this.current && !this.current.step(dt, p)) {
      this.current = undefined
      p.moon = false
    }
    if (
      !ready ||
      this.current ||
      this.until > 0 ||
      p.airborne ||
      p.race ||
      p.fall
    )
      return
    // Wait for a gap between big turns so fixed landmarks appear in view.
    // A long traverse still gets a visitor.
    if (Math.abs(p.heading) > 0.57 && this.until > -3.2) return
    if (!this.queue.length)
      this.queue = itinerary(
        this.slope.random,
        ++this.round,
        undefined,
        this.previous,
      )
    const id = this.queue.shift()!
    this.previous = id
    this.current = new Encounter(id, p, this.ordinal++)
    p.moon = id === 'moon'
    this.until = 66 + 40 * this.slope.random(this.ordinal, 1, 848)
    return this.current.entry
  }
}
