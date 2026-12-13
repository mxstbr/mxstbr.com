import * as T from 'three'
import { smooth, clamp, regions } from './mountain'
import type { Entry, Stop } from './discoveries'
import type { Stage, Motion } from './stage'
import type { Site } from './excursion'

type Action = (time: number, choice: number, since: number) => void

function lodge(stage: Stage): Action {
  stage.put('Lodge')
  stage.put('Table', 0, 0, 3.15)
  const coffee = stage.put('Coffee', 0, 0.893, 3.15)
  const meal = stage.put('Rosti', 0, 0.893, 3.15)
  return (t, k, a) => {
    stage.steam(t, -2.96, 5.74, -2.12, 1.6, -0.67)
    coffee.visible = k === 0
    meal.visible = k === 1
    if (k < 0) return
    const plate = k ? meal : coffee
    plate.position.x = 0.62 * (1 - smooth(0, 0.53, a))
    plate.rotation.y = -0.32 * Math.sin(a * 0.68)
    for (let i = -1; i <= 1; i++)
      stage.steam(
        t + i * 0.39,
        plate.position.x + i * 0.029,
        k ? 1.019 : 1.033,
        3.15,
        0.089,
        -0.55,
        0.083,
      )
  }
}

function bath(stage: Stage): Action {
  stage.put('Bath')
  const guests = [
    stage.put('Macaque', -0.92, 0.64, -0.4),
    stage.put('Macaque', 0.52, 0.69, -0.94, 0.74),
  ]
  const fruit = Array.from({ length: 17 }, () => stage.put('Yuzu'))
  const ducks = Array.from({ length: 3 }, () =>
    stage.put('Duck', 0, 0, 0, 0.46),
  )
  return (t, k, a) => {
    for (let i = 0; i < 3; i++)
      stage.steam(t + i * 0.9, (i - 1) * 1.56, 0.71, -0.18, 1.01, -0.66, 0.158)
    guests.forEach((m, i) => {
      m.position.y = 0.623 - 0.045 * i + 0.039 * Math.sin(1.6 * t + 2 * i)
      m.rotation.y = 0.55 - 0.89 * i + Math.sin(t) * 0.15
      m.rotation.z = Math.sin(2 * t + i) * 0.047
    })
    fruit.forEach((m, i) => {
      const fall = a - i * 0.053
      m.visible = i < 3 || (k === 0 && fall > 0)
      if (!m.visible) return
      const angle = i * 2.399 + t * 0.09
      const r = 0.4 + 1.32 * ((i * 0.611) % 1)
      const h =
        i < 3
          ? 0
          : 2.1 * (1 - smooth(0, 0.44, fall)) +
            0.22 *
              Math.max(0, Math.sin((fall - 0.44) * 12)) *
              (1 - smooth(0.48, 0.8, fall))
      m.position.set(
        r * Math.sin(angle),
        0.776 + h + 0.033 * Math.sin(t * 3 + i),
        0.5 + 0.865 * r * Math.cos(angle),
      )
      m.rotation.z = 0.35 * Math.sin(t * 1.8 + i)
    })
    ducks.forEach((m, i) => {
      m.visible = k === 1
      const angle = a * (1.77 + i * 0.289) + Math.sin(3 * a + i) * 0.094
      const r = 1.83 - 0.546 * i
      m.position.set(
        Math.sin(angle) * r,
        0.712 + 0.063 * Math.sin(10 * t + i),
        0.61 + r * 0.58 * Math.cos(angle),
      )
      m.rotation.set(
        0.06 * Math.cos(9 * t + i),
        Math.PI / 2 + angle,
        0.18 * Math.cos(t * 10 + i),
        'YXZ',
      )
    })
  }
}

function patrol(stage: Stage): Action {
  stage.put('Kennel')
  const dog = stage.put('Bernie', 0, 0, 2.45)
  const tail = stage.put('Tail', 0, 0.66, -0.65, 1, dog)
  const ball = stage.put('Tennis')
  const cookie = stage.put('Biscuit')
  return (t, k, a) => {
    const play = k === 0
    const toss = clamp(a / 1.14)
    const run = play ? smooth(0.16, 1.38, a) - smooth(1.42, 2.81, a) : 0
    const hop = play ? 0.29 * Math.abs(Math.sin(run * 9)) : 0
    dog.position.set(
      -2.24 * run,
      hop + 0.012 * Math.sin(t * 7),
      2.45 + 0.174 * run,
    )
    dog.rotation.set(
      0.065 * Math.sin(t * 5) + hop * 0.34,
      -0.25 - 1.064 * run + 2.17 * run * smooth(1.25, 1.63, a),
      0.02 * Math.cos(t * 7),
      'YXZ',
    )
    tail.rotation.y = Math.sin(t * (k < 0 ? 10 : 18)) * 0.96
    ball.visible = play
    cookie.visible = k === 1 && a < 1.58
    if (play && a < 1.22) {
      ball.position.set(
        1.86 - 4.81 * toss,
        0.953 - 0.287 * toss + 1.71 * Math.sin(toss * Math.PI),
        3.45 - 0.563 * toss,
      )
    } else if (k >= 0) {
      const toy = k ? cookie : ball
      const approach = k ? 1 - smooth(0.04, 0.98, a) : 0
      toy.position.set(
        0.967 * approach,
        0.754 + 0.31 * approach,
        1.062 + 0.63 * approach,
      )
      toy.position.applyEuler(dog.rotation).add(dog.position)
      toy.rotation.y = t * 2.78
      toy.scale.setScalar(k ? 1 - smooth(1, 1.58, a) : 1)
    }
  }
}

function observatory(stage: Stage): Action {
  const dome = stage.put('Dome')
  const scope = stage.put('Scope', 0, 3.28, 0, 1, dome)
  const saturn = stage.put('Saturn', 0, 64, 0)
  const moon = stage.put('Moon', 0, 64, 0)
  return (t, k, a) => {
    scope.rotation.x = -0.37 - 0.175 * Math.sin(t * 0.76)
    dome.rotation.y = -0.47 + 0.23 * Math.sin(t * 0.35)
    saturn.visible = k === 0
    moon.visible = k === 1
    saturn.rotation.set(0.38 + 0.05 * Math.sin(t), a * 0.166, -0.39, 'ZXY')
    moon.rotation.set(0.14, 0.23 * a, 0.2)
  }
}

function atelier(stage: Stage): Action {
  stage.put('Turntable')
  const block = stage.put('Block', 0, 0.644, 0)
  const figures = [
    stage.put('Swan', 0, 0.644, 0),
    stage.put('Dragon', 0, 0.644, 0),
  ]
  return (t, k, a) => {
    block.visible = k < 0 || a < 0.72
    block.rotation.y = t * 0.246
    block.scale.setScalar(k < 0 ? 1 : 1 - smooth(0.18, 0.72, a))
    figures.forEach((obj, i) => {
      obj.visible = k === i
      obj.scale.setScalar(smooth(0.26, 0.81, a))
      obj.rotation.y = -0.61 + a * 0.63
    })
    if (k < 0) return
    for (let i = 0; i < 76; i++) {
      const u = a - i * 0.007
      if (u < 0 || u > 1) continue
      const r = 1 + u * 1.88
      stage.dot(
        r * Math.sin(1.63 * i),
        0.75 + (i % 11) * 0.195 + u * 4 - 6.1 * u * u,
        r * Math.cos(1.63 * i),
        0.26 - 0.19 * u,
        i % 3 ? 0xf0ffff : 0x82daff,
        1 - u,
        1,
      )
    }
    for (let i = 0; i < 19; i++) {
      const twinkle = Math.sin(4 * t + i * 77)
      if (twinkle > 0.78)
        stage.dot(
          1.19 * Math.sin(i),
          0.86 + (i % 9) * 0.267,
          1.1 * Math.cos(i),
          0.52,
          0xffffff,
          (twinkle - 0.78) * 4,
          2,
        )
    }
  }
}

function airmail(stage: Stage): Action {
  stage.put('Post')
  const plane = stage.put('Plane')
  return (t, k, a) => {
    plane.visible = k !== 0 || a < 6
    if (k !== 0) {
      plane.position.set(-0.09, 1.42, 1.577)
      plane.scale.setScalar(0.312)
      plane.rotation.set(-0.24, -0.05, 0.065 * Math.sin(t * 2))
      return
    }
    const u = smooth(0, 4.6, a)
    const arc = 5.9 * u
    plane.scale.setScalar(0.32 + 0.54 * smooth(0, 0.75, a))
    plane.position.set(
      -0.09 - 4.32 * Math.sin(arc),
      1.39 + 4.5 * u + 0.86 * Math.sin(arc * 1.5),
      1.58 + 1.32 * Math.sin(arc) - 12 * u * u - 14 * Math.max(0, a - 4.52),
    )
    plane.rotation.set(
      -0.32 + 0.24 * Math.sin(a * 6),
      -1.19 - arc,
      0.6 * Math.cos(arc),
      'YXZ',
    )
  }
}

const make = {
  lodge,
  onsen: bath,
  pup: patrol,
  orbit: observatory,
  ice: atelier,
  mail: airmail,
}

// A roadside stop never blocks the run. If you pass right through the
// footprint, sink the terrace out of the camera's line of sight.
export function roadside(
  stage: Stage,
  id: Stop,
  site: Site,
  age: () => number,
): Motion {
  const act = make[id](stage)
  stage.put('Shelf', 0, -0.034, 0)
  return (p) => {
    const d = site.d - p.d
    const x = site.x - p.x
    const avoid = (1 - smooth(6, 10, Math.abs(x))) * (1 - smooth(2, 21, d))
    stage.root.position.set(x, site.y - p.y + 1.91 - avoid * 12, -d)
    stage.root.rotation.y = -Math.sign(x) * 0.32 * smooth(0, 14, Math.abs(x))
    act(age(), -1, 0)
  }
}

// Centred scene, vertical subject height, distance and horizontal spread.
// The camera backs off on narrow screens. Its aim leaves room for the menu.
type View = [
  y: number,
  z: number,
  distance: number,
  above: number,
  wide: number,
]
const views: Record<Stop, View> = {
  lodge: [3.32, 0, 13.28, 0.11, 1.1],
  onsen: [1.08, 0, 8.22, 0.54, 1.08],
  pup: [1.36, 1.8, 6.7, 0.21, 1.05],
  orbit: [2.76, 0, 10.6, 0.18, 0.83],
  ice: [1.99, 0, 7.03, 0.183, 0.91],
  mail: [1.95, 0.16, 8.21, 0.174, 1.03],
}

export function visit(stage: Stage, id: Stop) {
  const act = make[id](stage)
  const floor = new T.Mesh(
    stage.add(new T.CircleGeometry(53, 64)),
    stage.add(new T.MeshLambertMaterial({ color: 0xdcedff })),
  )
  floor.rotation.x = -Math.PI * 0.5
  floor.receiveShadow = true
  stage.root.add(floor)
  for (let i = 0; i < 23; i++) {
    const angle = i * 2.4
    const r = 10.4 + (i % 5) * 3.79
    const tree = stage.put(
      i % 3 ? 'PineFar' : 'FirFar',
      r * Math.sin(angle),
      -0.19,
      -5.4 - Math.abs(r * Math.cos(angle)),
      0.397 + (i % 6) * 0.11,
    )
    tree.castShadow = false
    tree.rotation.y = angle
  }
  let t = 0,
    choice = -1,
    since = 0,
    close = false
  const aim = new T.Vector3(),
    target = new T.Vector3(),
    eye = new T.Vector3(),
    at = new T.Vector3()
  return {
    order(index: number) {
      choice = index
      since = 0
    },
    frame(camera: T.PerspectiveCamera, dt: number) {
      t += dt
      since += dt
      act(t, choice, since)
      const focus = choice >= 0
      const space = id === 'orbit' && focus
      let frame = views[id]
      if (focus) {
        if (id === 'lodge')
          frame = choice
            ? [0.958, 3.15, 0.827, 0.904, 0.97]
            : [0.978, 3.15, 0.637, 0.811, 0.92]
        if (id === 'pup')
          frame = choice
            ? [0.77, 2.7, 2.89, 0.177, 1.05]
            : [1.12, 2.6, 5.67, 0.246, 1.18]
        if (id === 'onsen') frame = [0.97, 0, 7.07, 0.697, 1.06]
        if (id === 'mail' && !choice) frame = [2.04, 0, 9.82, 0.056, 1.6]
        if (space) frame = [64, 0, choice ? 4.41 : 6.47, -0.296, 0.91]
      }
      const [y, z, range, pitch, wide] = frame
      const d = range * Math.max(1, wide / (camera.aspect + 0.115))
      const angle = 0.14 * Math.sin(t * 0.47 + 0.26)
      at.set(id === 'pup' && choice === 0 ? -1.067 : 0, y, z)
      target.set(
        Math.sin(angle) * Math.cos(pitch),
        Math.sin(pitch),
        Math.cos(angle) * Math.cos(pitch),
      )
      target.multiplyScalar(d).add(at)
      const w = t === dt || space !== close ? 1 : 1 - Math.exp(-dt * 5.55)
      close = space
      eye.lerp(target, w)
      aim.lerp(at, w)
      camera.fov = 48
      camera.position.copy(eye)
      camera.lookAt(aim)
      camera.translateY(
        -eye.distanceTo(aim) * (camera.aspect < 0.9 ? 0.108 : 0.089),
      )
      camera.updateProjectionMatrix()
      camera.updateMatrixWorld()
    },
  }
}

// Render and copy in the same input task. WebGL clears the default
// framebuffer after compositing, and keeping it alive all run is expensive.
export function souvenir(canvas: HTMLCanvasElement, entry: Entry) {
  const card = document.createElement('canvas')
  card.width = canvas.width
  const band = Math.ceil(Math.max(66, card.width * 0.096))
  card.height = canvas.height + band
  const ctx = card.getContext('2d')
  if (!ctx) return
  ctx.drawImage(canvas, 0, 0)
  ctx.fillStyle = '#fff8e8'
  ctx.fillRect(0, canvas.height, card.width, band)
  ctx.fillStyle = '#172e46'
  ctx.font =
    'bold ' + Math.min(band * 0.29, card.width * 0.033) + 'px system-ui'
  ctx.fillText(
    'FALL LINE   /   ' + regions[entry.area].toUpperCase(),
    band * 0.3,
    canvas.height + band * 0.45,
  )
  ctx.font =
    'bold ' + Math.min(band * 0.207, card.width * 0.026) + 'px monospace'
  ctx.fillText(
    'SEED ' + entry.seed + '    ' + (entry.distance / 1000).toFixed(2) + ' KM',
    band * 0.3,
    canvas.height + band * 0.758,
  )
  ctx.textAlign = 'right'
  ctx.fillStyle = '#cd4636'
  ctx.fillText(
    'AIR MAIL',
    card.width - band * 0.3,
    canvas.height + band * 0.574,
  )
  const link = document.createElement('a')
  link.download = 'fall-line-' + entry.seed + '.png'
  link.href = card.toDataURL('image/png')
  link.click()
}
