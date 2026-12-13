import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import {
  mountain,
  CLASSIC,
  regions,
  LENGTH,
  TILE,
  BASIN,
  WILD,
  WOODS,
  CIRQUE,
  RESORT,
  PARK,
  trees,
  isTree,
  type Prop,
} from './mountain'
import { controls, Run } from './physics'

const world = mountain(CLASSIC)
const { height, scatter, region } = world
const dt = 1 / 120

test('the exported Blender asset contains the live rig, markers and both tree detail levels', () => {
  const file = readFileSync('public/skiing/alpine.glb')
  assert.equal(file.toString('ascii', 0, 4), 'glTF')
  assert.equal(file.readUInt32LE(8), file.length)
  const data = JSON.parse(
    file.toString('utf8', 20, 20 + file.readUInt32LE(12)),
  ) as {
    nodes: { name: string; skin?: number; mesh?: number }[]
    skins: { joints: number[] }[]
    meshes: { primitives: { attributes: Record<string, number> }[] }[]
  }
  const nodes = new Map(data.nodes.map((n) => [n.name, n]))
  for (const name of [
    'Freerider',
    'Start',
    'Finish',
    'CliffWarning',
    ...trees,
    ...trees.map((t) => t + 'Far'),
  ])
    assert.ok(nodes.has(name), name)
  const skin = nodes.get('Shell')!.skin!
  const joints = data.skins[skin].joints.map((i) => data.nodes[i].name)
  const limbs = ['Thigh', 'Shin', 'Ski', 'Arm', 'Elbow', 'Grip']
  for (const bone of [
    'Hips',
    'Spine',
    'Head',
    ...limbs.flatMap((l) => [l + 'L', l + 'R']),
  ])
    assert.ok(joints.includes(bone), bone)
  for (const part of ['Shell', 'Equipment', 'Lens']) {
    const node = nodes.get(part)!
    assert.equal(node.skin, skin)
    for (const { attributes } of data.meshes[node.mesh!].primitives)
      for (const channel of ['NORMAL', 'COLOR_0', 'JOINTS_0', 'WEIGHTS_0'])
        assert.ok(channel in attributes, part + ' ' + channel)
  }
})

test('a given tile and run are independent of the order in which tiles load', () => {
  const sample = scatter(-13, 423)
  assert.ok(sample.length)
  scatter(1345, 14)
  assert.deepEqual(scatter(-13, 423), sample)
  const a = new Run(world),
    b = new Run(world)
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
    const run = new Run(world)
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

test('the opening wind lip carries a complete rotation and awards it on landing', () => {
  for (const trick of ['spin', 'flip'] as const) {
    const p = new Run(world)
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
  const p = new Run(world)
  const input = controls()
  const obstacle: Prop = {
    model: 'RedGate',
    gateX: 0,
    x: 5.8,
    d: 4,
    y: height(5.8, 4),
    scale: 1,
    radius: 0,
    top: 0,
    yaw: 0,
  }
  const course = { x: 0, start: 1, finish: 24, gates: 1 }
  const pair = [
    { ...obstacle, course, model: 'Start', x: 0, d: 1 },
    { ...obstacle, course },
    { ...obstacle, course, x: -5.8 },
  ]
  for (let i = 0; i < 120; i++) p.step(dt, input, pair)
  assert.equal(p.gates, 1)
  assert.equal(p.points, 100)
  // Skiing the same distance OUTSIDE a flag must not count as passing it.
  for (const x of [-11.6, 11.6]) {
    const outside = new Run(world)
    outside.x = x
    outside.d = 2
    outside.y = height(x, 2)
    outside.race = { course, elapsed: 1, hits: 0 }
    for (let i = 0; i < 65; i++) outside.step(dt, input, pair)
    assert.equal(outside.points, 0)
  }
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
  const run = new Run(world)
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

test('reopening a seed reproduces slopes, cliff rims and glades even after visiting another world', () => {
  const sample = (seed: number) => {
    const m = mountain(seed)
    return [m.height(-85, 650), m.cliffBand(0, 0, 1), m.scatter(-2, 12)]
  }
  const a = sample(183055)
  assert.notDeepEqual(sample(183056), a)
  assert.deepEqual(sample(183055), a)
})

test('taps trim the line, holds carve and edge changes preserve speed across frame rates', () => {
  for (const step of [dt, 1 / 144, 1 / 240]) {
    for (const direction of [-1, 1]) {
      const run = new Run(world)
      run.speed = 28
      const input = controls()
      const ride = (seconds: number, steer: number) => {
        input.steer = steer * direction
        for (let i = 0; i < Math.round(seconds / step); i++)
          run.step(step, input, [])
      }
      ride(0.1, 1)
      assert.ok(run.turn * direction > 0.45)
      assert.ok(Math.abs(run.yaw) < 0.15)
      ride(0.7, 0)
      const trim = run.x * direction
      assert.ok(trim > 0.8 && trim < 1.3)
      assert.ok(Math.abs(run.yaw) < 0.01)
      ride(0.45, 1)
      assert.ok(run.x * direction - trim > 3)
      assert.ok(run.yaw * direction > 0.6)
      ride(0.45, -1)
      assert.ok(run.yaw * direction < -0.1)
      assert.ok(run.speed > 26)
    }
  }
})

test('glades beside the groomers have diverse trees and space between trunks across tiles', () => {
  const forest: Prop[] = []
  for (let tx = -4; tx <= 4; tx++)
    for (let td = 64; td <= 74; td++) {
      for (const p of scatter(tx, td)) {
        if (!isTree(p.model)) continue
        for (const q of forest) assert.ok(Math.hypot(p.x - q.x, p.d - q.d) >= 5)
        forest.push(p)
      }
    }
  assert.deepEqual(new Set(forest.map((p) => p.model)), new Set(trees))
  assert.ok(forest.length > 220 && forest.length < 430)
})

test('cliffs have downhill entries, downward takeoffs, deep air and a skiable landing', () => {
  for (const seed of [CLASSIC, 321553, 838431]) {
    const m = mountain(seed)
    for (let i = 0; i < 4; i++) {
      const { lip, depth } = m.cliffBand(0, 0, i)
      for (let d = lip - 18; d < lip; d += 0.5) {
        assert.ok(m.height(0, d) > m.height(0, d + 0.5))
        assert.ok(!m.atKicker(0, d))
      }
      const p = new Run(m)
      p.speed = 27
      p.d = lip - 28
      p.y = m.height(0, p.d)
      const input = controls()
      for (let j = 0; j < 200 && !p.airborne; j++) p.step(dt, input, [])
      assert.ok(p.airborne && p.vy < 0 && Math.abs(p.d - lip) < 1)
      let clearance = 0
      for (let j = 0; j < 300 && p.airborne; j++) {
        p.step(dt, input, [])
        clearance = Math.max(clearance, p.y - m.height(p.x, p.d))
      }
      assert.ok(clearance > depth * 0.9)
      assert.ok(!p.airborne && p.airTime > 0.85)
      assert.equal(p.crash, 0)
      assert.equal(p.y, m.height(p.x, p.d))
    }
  }
})

test('a wild summit leads into sustained biomes and different adjoining valleys', () => {
  const layouts = new Set<string>()
  for (const seed of [CLASSIC, 7583, 1628, 532814, 235014]) {
    const m = mountain(seed)
    for (let td = 0; td < 15; td++) {
      for (let tx = -6; tx < 6; tx++) {
        const x = tx * TILE,
          d = td * TILE
        assert.equal(m.region(x, d), WILD)
        assert.equal(m.snow(x, d).groomed, 0)
        for (const p of m.scatter(tx, td))
          assert.ok(isTree(p.model) || p.model === 'Granite')
      }
    }
    const first = Array.from({ length: 6 }, (_, i) =>
      m.region(0, (i + 0.5) * LENGTH),
    )
    assert.deepEqual(
      new Set(first),
      new Set([WILD, WOODS, CIRQUE, RESORT, PARK]),
    )
    layouts.add(first.join())
    for (let row = 0; row < first.length; row++) {
      const area = first[row]
      for (let d = 98; d < LENGTH - 98; d += 24)
        for (let x = -225; x <= 225; x += 30)
          assert.equal(m.region(x, d + LENGTH * row), area)
    }
    const adjacent = new Set<number>()
    for (let v = -7; v <= 7; v++) adjacent.add(m.region(BASIN * v, LENGTH / 2))
    assert.ok(adjacent.size > 1)
    // A course can only belong to a resort, with long stretches without one.
    let races = 0
    for (let v = -5; v <= 5; v++)
      for (let i = 0; i < 60; i++) {
        const course = m.course(v, i)
        if (!course) continue
        races++
        assert.equal(m.region(course.x, course.start), RESORT)
        assert.equal(m.region(course.x, course.finish), RESORT)
        assert.ok(course.finish - course.start > 340)
      }
    assert.ok(races > 5 && races < 66)
  }
  assert.ok(layouts.size > 2)
})

test('warning boards line up with real lips and leave bypass gullies open', () => {
  for (const seed of [CLASSIC, 788, 35983, 213545, 815825]) {
    const m = mountain(seed)
    const signs: Prop[] = []
    const top = (Math.floor(m.cliffBand(0, 0, 0).lip / LENGTH) * LENGTH) / TILE
    for (let td = top; td < top + LENGTH / TILE; td++)
      for (let tx = -6; tx < 6; tx++)
        signs.push(
          ...m.scatter(tx, td).filter((p) => p.model === 'CliffWarning'),
        )
    for (let lane = -1; lane <= 1; lane++) {
      const line = signs.filter((p) => Math.abs(p.x - lane * 96) < 48)
      assert.equal(line.length, 4)
      for (let i = 0; i < line.length; i++) {
        const p = line[i]
        const { lip, exposure } = m.cliffBand(p.x, 0, i)
        assert.ok(exposure > 0.7)
        assert.ok(lip - p.d >= 32 && lip - p.d <= 37)
        assert.ok(m.height(p.x, lip - 1) - m.height(p.x, lip + 2) > 6)
        assert.ok(
          Math.abs(p.x - lane * 96) >= 4 && Math.abs(p.x - lane * 96) < 7,
        )
      }
    }
  }
})

test('the timed course is optional, awards a clean finish and lets a skier exit', () => {
  const course = world.course(0, 3)!
  const props: Prop[] = []
  for (let td = (3 * LENGTH) / TILE; td < (4 * LENGTH) / TILE; td++)
    for (let tx = -10; tx <= 10; tx++)
      props.push(...scatter(tx, td).filter((p) => p.course))
  assert.equal(props.filter((p) => p.model === 'Start').length, 1)
  assert.equal(props.filter((p) => p.model === 'Finish').length, 1)
  assert.equal(
    props.filter((p) => p.model.endsWith('Gate')).length,
    2 * course.gates,
  )

  for (const mode of ['race', 'bypass', 'leave']) {
    const p = new Run(world),
      input = controls()
    let i = 0,
      goal = world.station(course, 0)
    p.x = goal.x + (mode === 'bypass' ? 11 : 0)
    p.d = goal.d - 20
    p.speed = 29
    p.y = height(p.x, p.d)
    for (let tick = 0; tick < 30 * 120 && p.d <= course.finish + 8; tick++) {
      if (mode === 'leave' && i >= 1) input.steer = 1
      else if (i > 0 && i <= course.gates + 1) {
        const aim = Math.atan2(goal.x - p.x, goal.d - p.d)
        input.steer = Math.min(
          1,
          Math.max(-1, (aim - p.yaw) * 3.4 + aim * 1.55),
        )
      } else input.steer = 0
      p.step(dt, input, props)
      if (mode === 'bypass') assert.equal(p.race, undefined)
      if (p.d >= goal.d) {
        i++
        goal = world.station(course, i)
        if (i === 1) assert.equal(!!p.race, mode !== 'bypass')
      }
      if (mode === 'leave' && p.popup === 'Course exited') break
    }
    assert.equal(p.race, undefined)
    if (mode === 'leave') assert.equal(p.popup, 'Course exited')
    else assert.ok(p.d > course.finish)
    if (mode === 'race') {
      assert.match(p.popup, /Perfect \+500 · \d+\.\d{2}s/)
      assert.equal(p.points, course.gates * 100 + 500)
      assert.equal(p.gates, course.gates)
    } else if (mode === 'bypass') assert.equal(p.points, 0)
  }
})

test('groomers have a smoother, faster base than the loose and tracked snow beside them', () => {
  const sample = (d0: number, x: number) => {
    let rough = 0,
      depth = 0,
      tracks = 0
    for (let d = d0; d < d0 + 170; d++) {
      const cover = world.snow(x, d)
      rough += Math.abs(height(x, d - 1) + height(x, d + 1) - 2 * height(x, d))
      depth += cover.depth
      tracks = Math.max(cover.tracked, tracks)
    }
    const p = new Run(world),
      input = controls()
    p.x = x
    p.speed = 26
    p.d = d0
    p.y = height(x, d0)
    for (let j = 0; j < 480; j++) p.step(dt, input, [])
    return { rough, depth: depth / 170, tracks, speed: p.speed }
  }
  const groomer = sample(2120, 0),
    glade = sample(2120, 41),
    forest = sample(850, 0)
  assert.ok(groomer.rough < glade.rough * 0.3)
  assert.ok(groomer.depth < 0.13 && glade.depth > 0.14 && forest.depth > 0.67)
  assert.ok(sample(215, 0).tracks > 0.7)
  assert.ok(groomer.speed > forest.speed + 2)
})

test('a key tap between frames still loads the ski and then releases it', () => {
  for (const s of [-1, 1]) {
    const p = new Run(world),
      input = controls()
    input.tap = s
    for (let i = 0; i < 15; i++) p.step(dt, input, [])
    assert.equal(input.tap, 0)
    assert.ok(p.lean * s > 0.1 && p.x * s > 0)
    for (let i = 0; i < 105; i++) p.step(dt, input, [])
    assert.ok(Math.abs(p.lean) < 0.01 && Math.abs(p.yaw) < 0.005)
  }
})
