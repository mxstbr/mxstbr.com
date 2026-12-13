import * as T from 'three'
import { clamp, smooth } from './mountain'
import { damp } from './physics'
import type { Encounter } from './excursion'
import type { Motion, Stage } from './stage'

const { sin, cos, PI } = Math

// Followers take a line of their own just ahead of the tips. The delayed
// headings make a string of ducklings fan out naturally on a change of edge.
function company(stage: Stage, event: Encounter, narrow: boolean): Motion {
  const { id, side } = event
  const sofa = id === 'sofa',
    fox = id === 'fox',
    ibex = id === 'goat',
    birds = id === 'penguins'
  const count = birds ? 5 : id === 'ducks' ? 6 : 1
  const models = Array.from({ length: count }, (_, i) => {
    const animal = stage.put(
      fox ? 'Fox' : sofa ? 'Sofa' : ibex ? 'Ibex' : birds ? 'Penguin' : 'Duck',
    )
    animal.scale.setScalar(
      fox ? 1.38 : birds ? 1.12 : count > 1 && i ? 0.72 : 1,
    )
    const brush = fox ? stage.put('Brush', 0, 0.64, -0.49, 1, animal) : null
    const legs = fox
      ? Array.from({ length: 4 }, (_, k) =>
          stage.put(
            'Paw',
            k % 2 ? 0.17 : -0.17,
            0.598,
            k > 1 ? 0.32 : -0.32,
            1,
            animal,
          ),
        )
      : []
    const jets = ibex
      ? [-1, 1].map((s) =>
          stage.put('Flame', s * 0.22, 0.988, -0.908, 1, animal),
        )
      : []
    return { animal, brush, legs, jets, direction: 0 }
  })
  let lift = 0
  return (p, dt) => {
    const t = event.age
    const exit = smooth(9, 13, t)
    const enter = 1 - smooth(0, 2.6, t)
    const { height } = p.mountain
    const air = p.airborne ? p.y - height(p.x, p.d) : 0
    lift = damp(lift, clamp(air, 0, 4.2), 14, dt)
    let direction = p.heading
    models.forEach((item, i) => {
      const { animal, legs, brush, jets } = item
      item.direction = damp(item.direction, direction, i ? 7 : 5.1, dt)
      direction = item.direction
      const sign = birds && i % 2 ? -side : side
      const beat = t * (fox ? 18 : 7) + i * 2.3
      const offset = sofa ? 3.68 : ibex ? 3.09 : 2.63
      const lateral =
        sign *
        ((narrow ? 0.68 : 1) * offset +
          (birds ? Math.floor(i / 2) * 0.43 : 0) +
          0.76 * sin(t * 1.52 + i * 0.65) +
          exit * 6)
      const ahead =
        (narrow ? 4.85 : 3.43) +
        enter * 36 +
        exit * 79 +
        1.57 * i +
        1.63 * sin(t * 1.1 + i * 0.47) +
        0.41 * sin(t * 0.4)
      const x = ahead * sin(direction) + lateral * cos(direction)
      const d = ahead * cos(direction) - lateral * sin(direction)
      const ground = height(p.x + x, p.d + d)
      const grade = clamp(
        (height(p.x + x, p.d + d - 1) - height(p.x + x, p.d + d + 1)) * 0.5,
        -0.57,
        1,
      )
      const hop = sofa ? 0.062 : fox ? 0.18 : ibex ? 0.1 : birds ? 0.19 : 0.27
      const flight = ibex
        ? 5.4 * smooth(1, 2.42, t) * (1 - smooth(3.42, 5.17, t)) +
          9 * smooth(7.31, 9.6, t)
        : 0
      const y =
        ground -
        p.y +
        hop * Math.abs(sin(beat)) +
        0.04 +
        lift * (fox ? 1 : 0.7) +
        flight
      const look = sofa
        ? -0.45 * sign
        : fox
          ? -sign * 1.73
          : ibex
            ? -sign * 2.12
            : birds
              ? sign * 0.53
              : sign * 0.87
      animal.position.set(x, y, -d)
      animal.rotation.set(
        -Math.atan(grade) + 0.06 * sin(beat) - 0.057 * flight,
        look + 0.44 * sin(t * 1.34 + i * 0.94) - direction,
        0.062 * cos(beat) - 0.25 * p.lean,
      )
      if (brush) brush.rotation.y = 0.63 * sin(t * 7)
      legs.forEach(
        (o, j) =>
          (o.rotation.x =
            0.86 * sin(beat + (j % 2) * 1.3 + (j > 1 ? PI : 0)) -
            0.38 * clamp(lift)),
      )
      jets.forEach(
        (o, j) =>
          (o.scale.z =
            0.21 +
            (0.43 + Math.abs(sin(t * 38 + j))) * smooth(0, 0.58, flight)),
      )
      if (flight > 0.1) {
        for (let j = 0; j < 18; j++) {
          const u = (j / 18 + t * 2) % 1
          stage.dot(
            x + sign * 2.91 * u,
            y + 0.96 - 1.22 * u,
            -d + 1.8 * u,
            0.8 + 1.12 * u,
            0xffcba1,
            0.84 * (1 - u),
          )
        }
      } else if (lift < 0.26) {
        for (let j = 0; j < 7; j++) {
          const u = (j / 7 + t * 2.6) % 1
          stage.dot(
            x + 0.38 * sin(beat + j),
            y + u * (0.45 + grade),
            -d + u * 1.74,
            1 + 0.4 * u,
            0xf6fcff,
            (1 - u) * 0.59,
          )
        }
      }
    })
  }
}

function fans(stage: Stage, event: Encounter): Motion {
  const fans = event.sites.map((site, i) => {
    const fan = stage.put('Fan', 0, 0, 0, 1.01 + 0.33 * (i % 3))
    const arms = [-1, 1].map((s) =>
      stage.put('Mitten', s * 0.41, 1.21, 0, 1, fan),
    )
    return { site, fan, arms }
  })
  return (p) => {
    for (const { site, fan, arms } of fans) {
      const ahead = site.d - p.d,
        x = site.x - p.x
      const wave = smooth(51, 13, ahead) * smooth(-4, 10, ahead)
      const jump = wave * Math.abs(sin(event.age * 7 + 0.097 * site.d))
      fan.visible = ahead > -6 && ahead < 134
      fan.position.set(x, site.y - p.y + jump * 0.45, -ahead)
      fan.rotation.y = -Math.atan2(x, Math.max(4, ahead * 0.65))
      fan.rotation.z = wave * 0.13 * sin(event.age * 8)
      arms[0].rotation.z = 1.74 - wave * 1.18 + 0.25 * jump
      arms[1].rotation.z = -1.74 + wave * 1.31 + 0.33 * jump
    }
  }
}

function railway(stage: Stage, event: Encounter): Motion {
  const site = event.sites[0]
  const engine = stage.put('Engine')
  const wheels = [-2.06, -0.61, 0.81, 2.21].map((x) =>
    stage.put('Wheel', x, 0.72, 1.103, 1, engine),
  )
  const coaches = Array.from({ length: 5 }, () => stage.put('Carriage'))
  for (let i = -9; i <= 9; i++) {
    stage.put('Trestle', i * 14, 0, 0).castShadow = false
    if (i % 2 && Math.abs(i) > 1)
      stage.put('Pier', i * 14, 0, 0).castShadow = false
  }
  return (p) => {
    const ahead = site.d - p.d
    stage.root.position.set(site.x - p.x, site.y - p.y + 14.2, -ahead)
    const x = 18.1 - 0.681 * (ahead - 57)
    engine.position.set(x, 0.094, 0)
    for (const wheel of wheels) wheel.rotation.z = -x / 0.644
    coaches.forEach((m, i) => m.position.set(x - 7 * (i + 1), 0.094, 0))
    // Puffs are shed at the whistle, then left behind the moving train.
    for (let i = 0; i < 37; i++) {
      const u = (i / 37 + event.age * 0.53) % 1
      stage.dot(
        x + 2.08 - 25.4 * u,
        4.16 + 6.9 * Math.sqrt(u) + 0.33 * sin(i),
        0.62 * sin(i * 3) * u,
        1.42 + 6.7 * u,
        0xfffbf6,
        0.8 * (1 - u),
      )
    }
  }
}

function clocks(stage: Stage, event: Encounter): Motion {
  const mills = event.sites.map((site) => {
    const mill = stage.put('Mill')
    const hand = stage.put('Hand', 0, 8.11, 3.078, 1, mill)
    const hour = stage.put('Hand', 0, 8.11, 3.211, 0.696, mill)
    const wheel = stage.put('Sails', 0, 4.494, 3.69, 0.91, mill)
    const cuckoo = stage.put('Cuckoo', 0, 9.93, 2.681, 1, mill)
    return { site, mill, hand, hour, wheel, cuckoo }
  })
  return (p) => {
    mills.forEach(({ site, mill, hand, hour, wheel, cuckoo }, i) => {
      const x = site.x - p.x,
        d = site.d - p.d
      const t = event.age + i
      mill.visible = d > -9 && d < 143
      mill.position.set(x, site.y - p.y, -d)
      mill.rotation.y = -Math.sign(x) * 0.48
      hand.rotation.z = -1.3 * t
      hour.rotation.z = -0.1 * t - PI * 0.435
      wheel.rotation.z = t * (0.66 + 0.076 * i)
      const open = smooth(72, 33, d)
      cuckoo.scale.setScalar(0.01 + open)
      cuckoo.position.z = 2.36 + open * (1.52 + 0.31 * sin(t * 14))
      cuckoo.rotation.z = 0.168 * sin(t * 14)
    })
  }
}

function whale(stage: Stage, event: Encounter): Motion {
  const whale = stage.put('Whale')
  const tail = stage.put('Fluke', -6.68, 1.72, 0, 1, whale)
  return (p) => {
    const t = event.age
    const side = event.side * (t < 6.5 ? 1 : -1)
    const u = (t % 6.5) / 6.5
    const d = 32 + 12 * cos(u * PI)
    const x = (u - 0.5) * 65 * side + d * sin(p.heading) * 0.57
    const h = p.mountain.height(p.x + x, p.d + d) - p.y
    const arc = 21 * sin(PI * u) - 8
    const y = h + arc
    whale.position.set(x, y, -d)
    whale.rotation.set(
      0.19,
      side === 1 ? 0.25 : PI - 0.25,
      1.046 * cos(u * PI),
      'YXZ',
    )
    tail.rotation.z = 0.45 * sin(u * PI * 4)
    // Two fountains and a fan of powder where the tail breaks the surface.
    for (let i = 0; i < 94; i++) {
      const a = (i / 94 + t * 1.36) % 1
      const dir = i % 2 ? 1 : -1
      const density = smooth(0.23, 0.39, u) * smooth(0.67, 0.51, u)
      stage.dot(
        x + side * (1.13 + dir * a * a * (2.4 + (i % 5))),
        y + 2.16 + 9.68 * a - 4.13 * a * a,
        -d + sin(i * 4) * a,
        0.3 + 1.31 * a,
        0xf4fdff,
        density * (1 - a),
        i % 3 ? 0.61 : 0,
      )
      const spray = 1 - smooth(0, 11, Math.abs(arc))
      stage.dot(
        x + sin(i * 2.39) * a * 10,
        h + a * (14 + (i % 7)) - a * a * 11,
        -d + cos(i * 2.39) * a * 7,
        1.56 + a * 2.31,
        0xf6ffff,
        spray * (1 - a) * 0.96,
      )
    }
  }
}

// Reuse the silk pattern with different dye lots. Only clone the small
// geometry once per palette, and release it when the show ends.
function dye(stage: Stage, model: T.Mesh, hue: number) {
  const geometry = stage.add(model.geometry.clone())
  const colors = geometry.getAttribute('color')
  const color = new T.Color()
  for (let i = 0; i < colors.count; i++) {
    color.fromBufferAttribute(colors, i).offsetHSL(hue, 0, 0)
    colors.setXYZ(i, color.r, color.g, color.b)
  }
  return geometry
}

function skyShow(stage: Stage, event: Encounter): Motion {
  const balloons = event.id === 'balloons'
  const palette: T.BufferGeometry[] = []
  const guests = Array.from({ length: balloons ? 11 : 15 }, (_, i) => {
    const m = stage.put(balloons ? 'Balloon' : 'Koi')
    const kind = i % 4
    if (kind) m.geometry = palette[kind] ??= dye(stage, m, kind * 0.219)
    const tail = balloons ? null : stage.put('Streamers', -2.51, 0, 0, 1, m)
    if (tail && kind)
      tail.geometry = palette[kind + 4] ??= dye(stage, tail, kind * 0.219)
    return { m, tail }
  })
  return (p) => {
    const t = event.age
    guests.forEach(({ m, tail }, i) => {
      const offset = i * 0.556
      const u = (t - offset) / (event.duration - 7)
      m.visible = u > 0 && u < 1
      if (!m.visible) return
      const side = (i % 2 ? 1 : -1) * event.side
      const d = (balloons ? 17 : 11) + (1 - u) ** 2 * 75 + 5 * (i % 3)
      const x =
        d * 0.48 * sin(p.heading) +
        side *
          (balloons
            ? 9 + 4 * (i % 4) - 7 * sin(i + 3 * u)
            : (0.5 - u) * (47 + i))
      const h = balloons
        ? d * (0.67 * u - 0.54)
        : d * (0.11 * sin(t * 1.54 + i) - 0.13) + 3 * cos(i * 0.32)
      m.position.set(x, h, -d)
      m.scale.setScalar(
        smooth(0, 0.09, u) * smooth(1, 0.9, u) * (1 + 0.21 * (i % 4)),
      )
      if (tail) {
        m.rotation.set(
          sin(t * 3 + i) * 0.14,
          side < 0 ? 0.23 : PI - 0.23,
          cos(i + t * 1.54) * 0.31,
          'YXZ',
        )
        tail.rotation.y = 0.52 * sin(t * 6 + i)
        tail.rotation.z = 0.35 * cos(t * 4 + i)
      } else {
        m.rotation.set(0, 0.26 * t + i, 0.076 * sin(t * 0.955 + i))
      }
    })
  }
}

export function visitor(
  stage: Stage,
  event: Encounter,
  narrow: boolean,
): Motion {
  switch (event.id) {
    case 'train':
      return railway(stage, event)
    case 'mill':
      return clocks(stage, event)
    case 'whale':
      return whale(stage, event)
    case 'balloons':
    case 'kites':
      return skyShow(stage, event)
    case 'crowd':
      return fans(stage, event)
    case 'aurora':
      return () => {}
    default:
      return company(stage, event, narrow)
  }
}
