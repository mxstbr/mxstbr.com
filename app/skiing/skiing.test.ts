import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { PerspectiveCamera, Vector3 } from 'three'
import { ChaseCamera } from './camera'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { athlete } from './skier'
import {
  mountain,
  CLASSIC,
  BASE_GRADE,
  PIPE_LIP,
  regions,
  LENGTH,
  TILE,
  SLOPE,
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
import { controls, MAX_SPEED, Run } from './physics'
import { FrameBudget } from './frame-budget'
import { buildSurface } from './surface'

const world = mountain(CLASSIC)
const { height, scatter, region } = world
const dt = 1 / 120

function modelData() {
  const file = readFileSync('public/skiing/alpine.glb')
  assert.equal(file.toString('ascii', 0, 4), 'glTF')
  assert.equal(file.readUInt32LE(8), file.length)
  return JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12))) as {
    asset: object
    scenes: object[]
    nodes: { name: string; skin?: number; mesh?: number }[]
    skins: { joints: number[] }[]
    meshes: { primitives: { attributes: Record<string, number> }[] }[]
  }
}

test('the exported Blender asset contains the live rig, markers and both tree detail levels', () => {
  const data = modelData()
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

test('taps trim the line and linked turns scrub speed across frame rates', () => {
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
      const entry = run.speed
      assert.ok(entry > 28)
      ride(0.55, 1)
      assert.ok(run.x * direction - trim > 4)
      assert.ok(run.yaw * direction > 0.6)
      const apex = run.speed
      assert.ok(apex < entry - 2)
      ride(0.65, -1)
      assert.ok(run.yaw * direction < -0.1)
      assert.ok(run.speed > 21 && run.speed < apex - 3)
    }
  }
})

test('the fall line builds speed, linked turns control it, and straightening restores it', () => {
  for (const tuck of [false, true]) {
    const p = new Run(world)
    const input = { ...controls(), tuck }
    const ski = (seconds: number, steer: number) => {
      input.steer = steer
      for (let i = 0; i < seconds * 120; i++) p.step(dt, input, [])
    }
    ski(10, 0)
    const straight = p.speed
    assert.ok(straight > (tuck ? 40 : 37))
    assert.ok(p.rush > 0.75)
    for (let i = 0; i < 8; i++) ski(0.75, i % 2 ? 1 : -1)
    assert.ok(p.speed > 21 && p.speed < straight * 0.7)
    assert.ok(p.rush < 0.05)
    ski(4, 0)
    assert.ok(p.speed > straight * 0.85)
    assert.ok(p.rush > 0.6)
  }
})

test('on the same pitch, groomers carry speed and deep powder absorbs it', () => {
  function glide(grade: number, depth: number, groomed: number, tuck = false) {
    const cover = { ...world.snow(0, 0), depth, groomed }
    const p = new Run({
      ...world,
      height: (_x, d) => -grade * d,
      snow: () => cover,
      atKicker: () => false,
    })
    p.speed = 22
    const input = { ...controls(), tuck }
    p.step(dt, input, [])
    const acceleration = (p.speed - 22) / dt
    for (let i = 1; i < 480; i++) p.step(dt, input, [])
    return { acceleration, speed: p.speed }
  }
  for (const tuck of [false, true]) {
    const piste = glide(0.38, 0.035, 1, tuck)
    const loose = glide(0.38, 0.24, 0, tuck)
    const deep = glide(0.38, 0.94, 0, tuck)
    assert.ok(piste.acceleration > loose.acceleration + 1)
    assert.ok(loose.acceleration > deep.acceleration + 2)
    assert.ok(piste.speed > loose.speed + 2 && loose.speed > deep.speed + 6)
    // A gentle pitch can drive a glide on packed snow but drag in powder.
    assert.ok(glide(0.18, 0.035, 1, tuck).speed > 26)
    assert.ok(glide(0.18, 0.94, 0, tuck).speed < 22)
    assert.ok(glide(0, 0.035, 1, tuck).speed < 16)
    const steep = glide(0.54, 0.94, 0, tuck)
    assert.ok(
      steep.acceleration > deep.acceleration + 2 &&
        steep.speed > deep.speed + 3,
    )
  }
})

test('the summit and rolling groomers keep a downhill pitch with frequent changes in grade', () => {
  for (const seed of [CLASSIC, 1930, 58016, 198583, 6603000]) {
    const slope = mountain(seed)
    const grade = (slope.height(0, 0) - slope.height(0, 40)) / 40
    assert.ok(grade > 0.41 && grade < 0.5)
  }
  let steep = false,
    changes = 0
  for (let d = 2030; d < 2460; d += 10) {
    const x = -world.trail(0, d).across
    const grade = (height(x, d) - height(x, d + 10)) / 10
    if ((steep && grade < 0.34) || (!steep && grade > 0.42)) {
      steep = !steep
      changes++
    }
  }
  assert.ok(changes >= 4)
})

function parkRun(x: number, d: number, speed: number) {
  const p = new Run(world)
  Object.assign(p, {
    x,
    d,
    speed,
    y: height(x, d),
    area: region(x, d),
    snow: world.snow(x, d),
  })
  assert.equal(p.area, PARK)
  return p
}

test('park jumps release at the marked lip at low speed and at full speed', () => {
  let count = 0
  for (let tile = (5 * LENGTH) / TILE; tile < (6 * LENGTH) / TILE; tile++) {
    const flags = scatter(0, tile).filter((p) => p.model === 'Wand')
    if (!flags.length) continue
    count++
    const lip = Math.max(...flags.map((p) => p.d)) + 1
    const center = flags.reduce((sum, p) => sum + p.x, 0) / flags.length
    for (const step of [dt, 1 / 144, 1 / 240]) {
      for (const speed of [18, MAX_SPEED]) {
        for (const pop of [false, true]) {
          const p = parkRun(center, lip - 18.03, speed)
          const input = controls()
          let pressed = false
          while (p.d < lip && !p.airborne) {
            if (pop && !pressed && p.d > lip - 2) input.jump = pressed = true
            p.step(step, input, [])
          }
          assert.ok(p.airborne && p.d >= lip && p.d - lip < MAX_SPEED * step)
          let clearance = 0
          input.spin = true
          while (p.airborne && p.airTime < 3) {
            p.step(step, input, [])
            clearance = Math.max(clearance, p.y - height(p.x, p.d))
          }
          assert.ok(!p.airborne && !p.fall && p.points >= 200)
          assert.ok(p.airTime > (speed === MAX_SPEED ? 1.5 : 0.85))
          assert.ok(clearance > (speed === MAX_SPEED ? 12 : 5))
        }
      }
    }
  }
  assert.equal(count, 5)
})

test('both pipe walls give air and turn the skis back into the pipe on release', () => {
  const d = 3470
  const center = -world.trail(0, d).across
  for (const side of [-1, 1]) {
    for (const speed of [25, MAX_SPEED]) {
      const p = parkRun(center, d, speed)
      p.yaw = 0.73 * side
      const input = { ...controls(), steer: side }
      for (let i = 0; i < 240 && !p.airborne; i++) p.step(dt, input, [])
      assert.ok(p.airborne && Math.abs(p.snow.across - side * PIPE_LIP) < 0.1)
      input.steer = 0
      input.flip = true
      let clearance = 0
      for (let i = 0; i < 260 && p.airborne; i++) {
        p.step(dt, input, [])
        clearance = Math.max(clearance, p.y - height(p.x, p.d))
      }
      assert.ok(!p.airborne && !p.fall && p.points >= 200)
      assert.ok(clearance > 2 && p.airTime > 0.9)
      assert.ok(p.yaw * side < 0 && p.snow.across * side < PIPE_LIP - 1)
    }
  }
})

test('holding out over a wall clears the deck without repeatedly launching on the rim', () => {
  const d = 3470
  for (const side of [-1, 1]) {
    for (const speed of [22, 24, MAX_SPEED]) {
      const p = parkRun(-world.trail(0, d).across, d, speed)
      p.yaw = side * 0.73
      const input = { ...controls(), steer: side }
      let launches = 0
      for (let i = 0; i < 480 && p.snow.across * side < 22; i++) {
        const flying = p.airborne
        p.step(dt, input, [])
        if (p.airborne && !flying) launches++
      }
      assert.equal(launches, 1)
      assert.ok(!p.airborne && p.snow.across * side >= 22)
    }
  }
})

test('the camera skims the snow on a straight and absorbs a high-speed park landing', () => {
  for (const aspect of [1.6, 0.46]) {
    const camera = new PerspectiveCamera(50, aspect, 0.055, 2000)
    const p = parkRun(5, 3230, 45)
    const chase = new ChaseCamera(p)
    const input = controls()
    const boots = new Vector3()
    let last = 0,
      airborne = false,
      landed = false,
      low = 0
    for (let i = 1; i <= 360; i++) {
      p.step(dt, input, [])
      p.step(dt, input, [])
      chase.update(camera, p, 1 / 60, i / 60)
      const { x, y, z } = camera.position
      const clearance = p.y + y - height(p.x + x, p.d - z)
      const foot = boots.set(0, 0, 0).project(camera).y
      if (i > 120) {
        assert.ok(clearance > 0.6 && foot > -0.8 && foot < 0)
        assert.ok(Math.abs(foot - last) < 0.05)
        if (!p.airborne && clearance < 1.4) low++
        if (p.airborne) airborne = true
        else if (airborne) landed = true
      }
      last = foot
    }
    assert.ok(landed && low > 30)
  }
})

test('the chase camera holds a level horizon and keeps the next stretch of snow in view', () => {
  for (const aspect of [1.6, 0.45]) {
    for (const fps of [30, 60, 144]) {
      const p = new Run(world)
      const camera = new PerspectiveCamera(50, aspect, 0.055, 2000)
      const chase = new ChaseCamera(p)
      const input = controls()
      const steps = Math.ceil(120 / fps)
      chase.update(camera, p, 0, 0)
      const path = new Vector3()
      for (let frame = 0; frame < fps * 16; frame++) {
        const t = frame / fps
        // A trim, a long straight, then a full traverse in both directions.
        input.steer = 0
        if ((t >= 2.5 && t < 2.6) || (t >= 8 && t < 10.5)) input.steer = 1
        if (t >= 10.5 && t < 13) input.steer = -1
        const { x: pitch, y: pan } = camera.rotation
        const fov = camera.fov
        for (let i = 0; i < steps; i++) p.step(1 / (fps * steps), input, [])
        chase.update(camera, p, 1 / fps, t + 1 / fps)
        assert.equal(camera.rotation.z, 0)
        assert.ok(
          Math.abs(camera.rotation.y - pan) * fps < (aspect > 1 ? 0.31 : 0.7),
        )
        if (t < 2) continue
        assert.ok(Math.abs(camera.rotation.x - pitch) * fps < 0.1)
        assert.ok(Math.abs(camera.fov - fov) * fps < 4.6)
        if (t < 8) assert.ok(Math.abs(camera.rotation.y) < 0.012)
        const x = 0.6 * p.speed * Math.sin(p.yaw)
        const d = 0.6 * p.speed * Math.cos(p.yaw)
        path.set(x, height(p.x + x, p.d + d) - p.y, -d).project(camera)
        assert.ok(Math.abs(path.x) < 0.9 && Math.abs(path.y) < 0.9)
      }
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

test('glancing impacts slide away from contact and hand back the edges before standing', () => {
  for (const step of [dt, 1 / 144, 1 / 240]) {
    for (const side of [-1, 1]) {
      const p = new Run(world),
        input = controls()
      p.speed = 29
      const obstacle: Prop = {
        model: 'Fir',
        x: -side * 0.24,
        d: 0.36,
        y: p.y,
        scale: 1,
        yaw: 0,
        radius: 0.32,
        top: 9,
      }
      p.step(step, input, [obstacle])
      const fall = p.fall
      assert.ok(fall && fall.side === side)
      assert.ok(p.speed > 28 && p.skid === 0)
      let lowest = p.speed,
        contact = 0
      for (let i = 0; i < Math.floor((0.9 * fall.duration) / step); i++) {
        const speed = p.speed,
          d = p.d
        input.steer = side
        input.jump = input.spin = true
        p.step(step, input, [obstacle])
        assert.equal(p.fall, fall)
        assert.ok(p.d > d && p.speed > speed * 0.93 && !p.airborne)
        assert.equal(p.spin, 0)
        lowest = Math.min(lowest, p.speed)
        contact = Math.max(contact, p.snowImpact)
      }
      assert.ok(lowest < 15 && p.speed > lowest && contact > 0.98)
      assert.ok(p.x * side > 0.7 && p.turn * side > 0.4)
      for (let i = 0; i < 0.5 / step; i++) p.step(step, input, [])
      assert.equal(p.fall, undefined)
      assert.equal(p.skid, 0)
      assert.ok(p.speed > lowest)
    }
  }
})

test('a missed rotation keeps its angle on impact and cannot score or queue another trick', () => {
  for (const trick of ['flip', 'spin'] as const) {
    // Use a constant slope to isolate the mid-rotation impact from changes
    // to the approach speed and the landing terrain.
    const p = new Run({ ...world, height: (_x, d) => -BASE_GRADE * d }),
      input = { ...controls(), jump: true }
    for (let i = 0; i < 54; i++) p.step(dt, input, [])
    input[trick] = true
    for (let i = 0; i < 120 && p.airborne; i++) p.step(dt, input, [])
    assert.ok(p.fall && p[trick] > 0.35 && p[trick] < 0.75)
    assert.equal(p.points, 0)
    const initial = p[trick]
    p.step(dt, input, [])
    assert.ok(p[trick] > initial && p[trick] - initial < 0.02)
    for (let i = 0; i < 200; i++) {
      input[trick] = !!p.crash
      p.step(dt, input, [])
    }
    assert.equal(p.crash, 0)
    assert.equal(p[trick], 0)
    assert.equal(p.points, 0)
    input.jump = true
    p.step(dt, input, [])
    assert.ok(p.airborne && !p.flip && !p.spin)
  }
})

test('streamed surfaces match the collision field across seams and cliff faces', () => {
  for (const row of [0, 25, 42, 65, 110, 1_000_042]) {
    const left = buildSurface(world, -1, row)
    const right = buildSurface(world, 0, row)
    const rows = right.pos.length / 3 / (TILE + 1)
    assert.deepEqual(right.props, scatter(0, row))
    for (let j = 0; j < rows; j++) {
      const k = j * (TILE + 1) * 3,
        b = k + 3 * TILE
      assert.equal(left.pos[b + 1], right.pos[k + 1])
      assert.deepEqual(
        left.norm.subarray(b, b + 3),
        right.norm.subarray(k, k + 3),
      )
      const attr = j * (TILE + 1) * 4
      assert.deepEqual(
        right.snowpack.subarray(attr, attr + 4),
        left.snowpack.subarray(attr + 4 * TILE, attr + 4 * TILE + 4),
      )
      const d = row * TILE - right.pos[k + 2]
      assert.ok(
        Math.abs(right.pos[k + 1] - row * TILE * SLOPE - height(0, d)) < 0.001,
      )
    }
  }
})

test('render quality ignores isolated stalls and fixed refresh caps, recovers slowly after load', () => {
  const budget = new FrameBudget()
  const frames = (n: number, dt: number) => {
    for (let i = 0; i < n; i++) budget.sample(dt)
  }
  frames(300, 1 / 30)
  budget.sample(0.25)
  frames(400, 1 / 60)
  assert.equal(budget.level, 0)
  frames(400, 1 / 35)
  assert.equal(budget.level, 3)
  assert.equal(budget.pixelRatio(500 * 400, 1, false), 1)
  assert.ok(budget.pixelRatio(390 * 844, 3, true) > 1.3)
  assert.ok(budget.pixelRatio(1920 * 1080, 2, false) < 1)
  frames(140, 1 / 60)
  assert.equal(budget.level, 3)
  frames(2400, 1 / 60)
  assert.equal(budget.level, 0)
})

test('a slow slide past a large rock cannot trigger a second wipeout on recovery', () => {
  const p = new Run(world),
    input = { ...controls(), brake: true }
  const rock: Prop = {
    model: 'Buttress',
    x: 0,
    d: 5.6,
    radius: 5.6,
    y: p.y,
    top: 7,
    scale: 6,
    yaw: 0,
  }
  let crashes = 0
  for (let i = 0; i < 480; i++) {
    const previous = p.fall
    p.step(dt, input, [rock])
    if (previous !== p.fall && p.fall) crashes++
  }
  assert.ok(p.d > rock.d + rock.radius)
  assert.equal(crashes, 1)
})

test('the Blender rig carries a failed backflip into a low slide without a one-frame snap', async () => {
  // Keep the actual bind transforms without loading textures in Node.
  const { asset, scenes, nodes } = modelData()
  const transforms = nodes.map(({ mesh, skin, ...rest }) => rest)
  const skeleton = JSON.stringify({ asset, scenes, nodes: transforms })
  const { scene } = await new GLTFLoader().parseAsync(skeleton, '')
  const skier = athlete(scene)
  const head = skier.root.getObjectByName('Head')!
  const hips = skier.root.getObjectByName('Hips')!
  const last = new Vector3(),
    point = new Vector3()
  // Start from a uniform grade so the flip reaches the same phase at
  // contact regardless of how the seeded run-in is shaped.
  for (const delay of [36, 44, 59, 63]) {
    const p = new Run({ ...world, height: (_x, d) => -BASE_GRADE * d }),
      input = controls()
    let low = Infinity,
      missed = false
    for (let i = 0; i < 460; i++) {
      input.jump = i === 0
      input.flip = i === delay
      p.step(dt, input, [])
      if (i % 2) continue
      skier.pose(p, i * dt, 0)
      head.getWorldPosition(point)
      if (p.fall) {
        missed = true
        assert.ok(point.distanceTo(last) < 0.25)
        low = Math.min(low, hips.getWorldPosition(new Vector3()).y)
      }
      last.copy(point)
    }
    assert.ok(missed && low < 0.25 && !p.fall)
    assert.ok(point.y > 1)
  }
})
