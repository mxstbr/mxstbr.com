import assert from 'node:assert/strict'
import test from 'node:test'
import { height, scatter, region, regions, type Prop } from './mountain'
import { controls, Run } from './physics'

const dt = 1 / 120

test('a given tile and run are independent of the order in which tiles load', () => {
  const sample = scatter(-13, 423)
  assert.ok(sample.length)
  scatter(1345, 14)
  assert.deepEqual(scatter(-13, 423), sample)
  const a = new Run(),
    b = new Run()
  const input = controls()
  for (let i = 0; i < 1200; i++) {
    input.steer = Math.sin(i * 0.016)
    a.step(dt, input, [])
    scatter(i % 3, i % 20)
    b.step(dt, input, [])
  }
  assert.deepEqual(a, b)
})

test('both traverses continue past adjoining runs and cannot turn uphill', () => {
  for (const steer of [-1, 1]) {
    const run = new Run()
    const input = { ...controls(), steer }
    for (let i = 0; i < 120 * 36; i++) {
      const prev = run.d
      run.step(dt, input, [])
      assert.ok(run.d > prev)
      assert.ok(Number.isFinite(run.y))
    }
    assert.ok(run.x * steer > 210)
  }
})

test('the first kicker carries a complete rotation and awards it on landing', () => {
  for (const trick of ['spin', 'flip'] as const) {
    const p = new Run()
    const input = controls()
    for (let i = 0; i < 600 && !p.airborne; i++) p.step(dt, input, [])
    assert.ok(p.airborne)
    assert.ok(p.d > 60 && p.d < 68)
    input[trick] = true
    for (let i = 0; i < 360 && p.airborne; i++) {
      assert.equal(p.points, 0)
      p.step(dt, input, [])
    }
    assert.ok(!p.airborne)
    assert.ok(p.points >= 200)
    assert.equal(p.y, height(p.x, p.d))
    assert.equal(p.crash, 0)
  }
})

test('gates score once per pair and a collision slows the skier before recovery', () => {
  const p = new Run()
  const input = controls()
  const obstacle: Prop = {
    model: 'RedGate',
    x: 5.8,
    d: 4,
    y: height(5.8, 4),
    scale: 1,
    radius: 0,
    top: 0,
    yaw: 0,
  }
  const pair = [obstacle, { ...obstacle, x: -5.8 }]
  for (let i = 0; i < 120; i++) p.step(dt, input, pair)
  assert.equal(p.gates, 1)
  assert.equal(p.points, 100)
  const fir = {
    ...obstacle,
    model: 'Fir',
    x: p.x,
    d: p.d,
    radius: 0.34,
    top: 9,
  }
  p.step(dt, input, [fir])
  assert.ok(p.crash > 0)
  const before = p.speed
  for (let i = 0; i < 300; i++) p.step(dt, input, [fir])
  assert.equal(p.crash, 0)
  assert.ok(p.speed > before)
  assert.ok(p.d > fir.d + 10)
})

test('the fall line visits every region and continues across distant coordinates', () => {
  const seen = new Set<number>()
  for (let d = 0; d < 4000; d += 8) seen.add(region(0, d))
  assert.equal(seen.size, regions.length)
  for (const x of [-10_000_000, 0, 10_000_000]) {
    const d = 100_000_000
    assert.ok(Number.isFinite(height(x, d)))
    assert.ok(height(x, d) > height(x, d + 480))
    assert.ok(regions[region(x, d)])
  }
})
test('a midair impact cancels trick and airtime points for that landing', () => {
  const run = new Run()
  const input = { ...controls(), jump: true, spin: true }
  for (let i = 0; i < 45; i++) run.step(dt, input, [])
  assert.ok(run.airborne)
  run.step(dt, input, [
    {
      model: 'Fir',
      x: run.x,
      d: run.d,
      y: 0,
      radius: 0.4,
      top: 9,
      scale: 1,
      yaw: 0,
    },
  ])
  for (let i = 0; i < 80; i++) run.step(dt, input, [])
  assert.ok(!run.airborne)
  assert.equal(run.points, 0)
  assert.equal(run.popup, 'Wipeout')
})
