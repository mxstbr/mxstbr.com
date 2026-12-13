import assert from 'node:assert/strict'
import test from 'node:test'
import { CLASSIC, mountain, type Prop } from './mountain'
import { Run, controls } from './physics'
import { ids, itinerary, isStop, isStamp, type Stamp } from './discoveries'
import { Encounter, Excursion } from './excursion'

const slope = mountain(CLASSIC)
test('routes are seeded, varied and visit every destination once per deck', () => {
  assert.equal(ids.length, 24)
  const starters = new Set()
  for (let i = 0; i < 512; i++) {
    const m = mountain(i + 1)
    const list = itinerary(m.random, 0)
    starters.add(list[0])
    assert.deepEqual(list, itinerary(m.random, 0))
    for (let j = 0; j < 24; j += 4)
      assert.equal(list.slice(j, j + 4).filter(isStop).length, 1)
    assert.deepEqual(new Set(list), new Set(ids))
    assert.notEqual(itinerary(m.random, 1, undefined, list[23])[0], list[23])
  }
  assert.equal(starters.size, ids.length)
})

test('encounter spacing follows active time, independent of the route and frame rate', () => {
  for (const rate of [15, 60, 120]) {
    const run = new Run(slope)
    const tour = new Excursion(slope)
    const found: Stamp[] = []
    let duration = 0
    for (let i = 0; i < rate * 6100 && found.length < 48; i++) {
      run.x += (i % 96 > 48 ? 8 : -8) / rate
      run.d += (rate === 15 ? 5 : 42) / rate
      duration += 1 / rate
      const entry = tour.step(1 / rate, run)
      if (!entry) continue
      assert.ok(duration >= 59.99 && duration <= 106.1)
      duration = 0
      found.push(entry.id)
    }
    assert.deepEqual(found.slice(0, 24), itinerary(slope.random, 0))
    assert.deepEqual(new Set(found.slice(24)), new Set(ids))
  }
})

test('a shared postcard brings a stop forward without interrupting flight, a race or a fall', () => {
  assert.equal(isStamp('__proto__'), false)
  assert.equal(isStamp('toString'), false)
  assert.equal(isStamp(undefined), false)
  for (const id of ids) {
    const run = new Run(slope)
    const tour = new Excursion(slope, id)
    run.airborne = true
    tour.step(6, run)
    assert.equal(tour.current, undefined)
    run.airborne = false
    run.race = {
      course: slope.course(0, 3)!,
      elapsed: 0,
      hits: 0,
      missed: false,
    }
    tour.step(0.2, run)
    run.race = undefined
    run.fall = { time: 0, duration: 1, side: 1, age: 0, strength: 1, tumble: 0 }
    tour.step(0.2, run)
    run.fall = undefined
    assert.equal(tour.step(0.1, run)?.id, id)
    assert.equal(run.moon, id === 'moon')
    run.d += 400
    tour.step(40, run)
    assert.equal(run.moon, false)
    assert.equal(tour.current, undefined)
  }
})

test('swept crossings score once, require steering and never count a crash', () => {
  for (const id of ['caps', 'bells', 'pins', 'bubbles'] as const) {
    for (const reason of ['clean', 'wide', 'fall']) {
      const missed = reason !== 'clean'
      const run = new Run(slope)
      const scene = new Encounter(id, run, 4)
      if (reason === 'fall')
        run.fall = {
          time: 0,
          duration: 1,
          side: 1,
          age: 0,
          strength: 1,
          tumble: 0,
        }
      for (const spot of scene.sites) {
        run.x = spot.x + (reason === 'wide' ? 6 : 0)
        run.d = spot.d - 1.1
        run.y = slope.height(run.x, run.d)
        scene.step(0.04, run)
        run.d += 3.2
        run.y = slope.height(run.x, run.d)
        scene.step(0.08, run)
        scene.step(0.02, run)
      }
      assert.equal(scene.hits, missed ? 0 : scene.sites.length)
      assert.equal(run.trampoline, id === 'caps' && !missed)
      assert.equal(run.points, scene.hits * (id === 'pins' ? 250 : 100))
    }
  }
})

test('parked objects clear their footprint for rendering and collision', () => {
  const scene = new Encounter('lodge', new Run(slope), 0)
  const prop = {
    ...scene.sites[0],
    model: 'Pine',
    radius: 0.5,
  } as unknown as Prop
  assert.ok(scene.clears(prop))
  assert.ok(!scene.clears({ ...prop, x: prop.x + 14 }))
  assert.ok(!scene.clears({ ...prop, model: 'Tower' }))
  assert.ok(!scene.clears({ ...prop, course: slope.course(0, 3)! }))
})

test('a cap launches you and the lunar jump retains its arc after leaving low gravity', () => {
  function flight(trampoline: boolean, moon: boolean) {
    const p = new Run(slope)
    p.trampoline = trampoline
    p.moon = moon
    p.step(1 / 120, { ...controls(), jump: !trampoline }, [])
    assert.ok(p.airborne)
    p.moon = false
    let high = 0
    while (p.airborne && p.airTime < 6) {
      high = Math.max(high, p.y - slope.height(p.x, p.d))
      p.step(1 / 120, controls(), [])
    }
    assert.ok(!p.airborne && !p.fall)
    return high
  }
  const base = flight(false, false)
  assert.ok(flight(true, false) > base * 2)
  assert.ok(flight(false, true) > base * 1.65)
})

test('a late model download or a long traverse cannot skip an invitation', () => {
  const p = new Run(slope)
  const tour = new Excursion(slope, 'lodge')
  p.yaw = 0.8
  assert.equal(tour.step(5.3, p, false), undefined)
  assert.equal(tour.step(1, p), undefined)
  const entry = tour.step(2, p)
  assert.equal(entry?.id, 'lodge')
  assert.equal(tour.current?.seconds, 10)
  tour.step(10.01, p)
  assert.equal(tour.current, undefined)
})

test('a prism only charges for fresh edge releases and lunar flight only scores a clean landing', () => {
  const p = new Run(slope)
  p.rebound = 1
  const rainbow = new Encounter('prism', p, 0)
  rainbow.step(0.016, p)
  assert.equal(p.points, 0)
  for (const rebound of [0.8, 0, 0.82, 0.78, 0.34, 0, 0.47]) {
    p.rebound = rebound
    rainbow.step(0.016, p)
  }
  assert.equal(p.points, 250)
  const moon = new Encounter('moon', p, 0)
  for (const seconds of [0.84, 1.58]) {
    p.airborne = true
    moon.step(0.01, p)
    p.airTime = seconds
    p.airborne = false
    moon.step(0.01, p)
    moon.step(0.01, p)
  }
  assert.equal(p.points, 400)
  moon.step(20, p)
  assert.equal(moon.seconds, 0)
})

test('every pair of targets has a clear line, with trees beyond it left intact', () => {
  const p = new Run(slope)
  for (const id of ['bells', 'caps', 'bubbles', 'pins'] as const) {
    const e = new Encounter(id, p, 0)
    const [a, b] = e.sites
    const pine = {
      x: 0.5 * (a.x + b.x),
      d: 0.5 * (a.d + b.d),
      model: 'Pine',
      radius: 0.45,
    } as Prop
    assert.ok(e.clears(pine))
    assert.ok(!e.clears({ ...pine, x: pine.x + 13 }))
    assert.ok(!e.clears({ ...pine, d: 18 }))
  }
})

test('a last-second lunar jump keeps the landing bonus after time is up', () => {
  const run = new Run(slope)
  const e = new Encounter('moon', run, 0)
  e.step(19.8, run)
  run.airborne = true
  assert.ok(e.step(0.15, run))
  assert.ok(e.step(1, run))
  run.airborne = false
  run.airTime = 1.4
  assert.ok(!e.step(0.01, run))
  assert.equal(run.points, 150)
})
