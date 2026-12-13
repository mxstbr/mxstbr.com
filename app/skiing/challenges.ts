import * as T from 'three'
import { smooth, clamp } from './mountain'
import type { Run } from './physics'
import type { Encounter, Site } from './excursion'
import type { Stage, Motion } from './stage'

const rainbow = [
  0xff4f66, 0xff8a32, 0xffdc32, 0x47eb95, 0x38cfff, 0x7678ff, 0xe579ff,
]
const { cos, sin } = Math

function burst(stage: Stage, site: Site, p: Run, t: number) {
  if (t < 0 || t > 1) return
  for (let i = 0; i < 35; i++) {
    const a = i * 2.36,
      r = t * (5 + (i % 7))
    stage.dot(
      site.x - p.x + r * cos(a),
      site.y - p.y + 1 + sin(a) * r + 6 * t - 6 * t * t,
      p.d - site.d - r * (0.67 + 0.34 * sin(i * 4)),
      0.54 + t * 0.46,
      rainbow[i % 7],
      1 - t,
      i % 2 ? 2 : 1,
    )
  }
}

function hoops(stage: Stage, event: Encounter): Motion {
  const bubbles = event.id === 'bubbles'
  const shape = bubbles ? stage.add(new T.SphereGeometry(2.97, 23, 15)) : null
  // Fresnel edge with a thin-film colour gradient. A clear centre keeps
  // the next target visible through this one.
  const film = shape
    ? stage.add(
        new T.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          vertexShader: `
      varying vec3 v;
      varying vec3 n;
      void main(){
        vec4 p=modelViewMatrix*vec4(position,1.);
        v=-p.xyz;
        n=normalMatrix*normal;
        gl_Position=projectionMatrix*p;
      }`,
          fragmentShader: `
      varying vec3 v;
      varying vec3 n;
      void main(){
        vec3 dir=normalize(n);
        float edge=1.-max(0.,dot(dir,normalize(v)));
        vec3 hue=vec3(.59)+.41*cos(edge*10.+dir.y*4.+vec3(2.,4.,6.));
        float gleam=smoothstep(.974,.991,dot(dir,normalize(vec3(-.59,.64,.53))));
        float thin=smoothstep(.88,.964,dot(dir,normalize(vec3(.16,.79,.5))));
        vec3 c=mix(hue,vec3(1.),gleam+thin*.68);
        gl_FragColor=vec4(c,min(.98,.129+edge*1.31+gleam+.4*thin));
      }`,
        }),
      )
    : null
  const objects = event.sites.map((site) => {
    if (shape && film) {
      const obj = new T.Mesh(shape, film)
      stage.root.add(obj)
      return { site, obj }
    }
    if (event.id === 'caps') {
      const obj = stage.put('Mushroom')
      const sprouts = [-1, 1].map((s) => stage.put('Button'))
      return { site, obj, sprouts }
    }
    const obj = stage.put('ChimeGate')
    return { site, obj, bell: stage.put('Bell', 0, 5.96, 0, 1, obj) }
  })
  return (p) => {
    objects.forEach(({ site, obj, bell, sprouts }, i) => {
      const d = site.d - p.d,
        x = site.x - p.x,
        y = site.y - p.y
      const t = site.hit < 0 ? -1 : event.age - site.hit
      obj.visible = d > -9 && d < (bubbles ? 126 : 164)
      sprouts?.forEach((m, i) => {
        const off = i ? 3.65 : -3.65
        m.visible = obj.visible
        m.position.set(
          x + off,
          p.mountain.height(site.x + off, site.d) - p.y,
          -d,
        )
        m.rotation.z = i ? -0.18 : 0.18
        m.scale.setScalar(1.18 + 0.094 * sin(event.age * 5 + i))
      })
      if (!obj.visible) return
      obj.position.set(x, y, -d)
      if (t >= 0) burst(stage, site, p, t)
      if (bubbles) {
        obj.visible = t < 0
        obj.position.y += 2.33 + 0.34 * sin(event.age * 2 + i)
        obj.scale.set(1, 0.972 + 0.068 * sin(event.age * 2.38 + i), 1)
        if (t < 0)
          for (let j = 0; j < 8; j++) {
            const a = j * 0.785 + event.age
            stage.dot(
              x + 3.67 * cos(a),
              y + 3.37 + 3.31 * sin(a),
              -d,
              0.963,
              0xffffff,
              0.86,
              2,
            )
          }
      } else if (bell) {
        bell.rotation.z =
          0.094 * sin(event.age * 3 + i) +
          (t < 0 ? 0 : 1.41 * sin(15 * t) * Math.exp(-2 * t))
      } else {
        const h = p.mountain.height(site.x, site.d + 1)
        obj.rotation.x = -Math.atan(site.y - h)
        obj.scale.y =
          t < 0 ? 0.64 : 0.64 - 0.45 * cos(t * 28) * Math.exp(-3 * t)
      }
    })
  }
}

function bowl(stage: Stage, event: Encounter): Motion {
  const rows = event.sites.map((site) => {
    const pins: { x: number; d: number; pin: T.Mesh }[] = []
    for (let i = 0; i < 3; i++)
      for (let j = 0; j <= i; j++) {
        const x = 1.59 * (j - 0.5 * i)
        const pin = stage.put('Pin')
        pins.push({ x, d: i * 1.52, pin })
      }
    const flags = [stage.put('BowlingFlag'), stage.put('BowlingFlag')]
    return { site, pins, flags }
  })
  return (p) => {
    for (const { site, pins, flags } of rows) {
      const d = site.d - p.d
      flags.forEach((flag, i) => {
        const off = i ? site.width : -site.width
        flag.visible = d > -5 && d < 126
        flag.position.set(
          site.x + off - p.x,
          p.mountain.height(site.x + off, site.d) - p.y,
          -d,
        )
        flag.rotation.y = (i ? 0 : Math.PI) + 0.41 * sin(4 * event.age)
      })
      for (const { pin, x, d: offset } of pins) {
        pin.visible = d > -12 && d < 148
        if (!pin.visible) continue
        const t =
          site.hit < 0 ? 0 : clamp(event.age - site.hit - offset * 0.019)
        const dx = x + t * (x * 5 + sin(offset + 1.38) * 8)
        const dd = offset + t * (Math.min(p.speed, 37) + 1.74 * offset)
        if (d + dd < -1.3) {
          pin.visible = false
          continue
        }
        const dy =
          p.mountain.height(site.x + dx, site.d + dd) +
          t * (13 + offset) -
          t * t * 13
        pin.position.set(site.x - p.x + dx, dy - p.y, -d - dd)
        pin.rotation.set(-t * (9 + offset), t * x, t * (5 - x * 7))
      }
    }
  }
}

function lunar(stage: Stage, event: Encounter): Motion {
  const site = event.sites[0]
  const lander = stage.put('Lander')
  const moon = stage.put('Moon')
  return (p) => {
    const d = site.d - p.d
    lander.position.set(site.x - p.x, site.y - p.y + 0.24, -d)
    lander.rotation.y = -0.49 * event.side
    lander.visible = d > -10
    const scale =
      smooth(0, 1.63, event.age) * smooth(0, 2, event.duration - event.age)
    moon.position.set(15 * event.side, -1.46 + 3.9 * scale, -53)
    moon.rotation.set(0.28 * event.age, 0.17 * event.age, 0.41)
    moon.scale.setScalar(6.4 * scale)
    if (!p.airborne) return
    for (let i = 0; i < 32; i++) {
      const u = (event.age + i / 32) % 1
      stage.dot(
        1.57 * sin(i * 3.47) * u,
        cos(i * 7) * u * 0.84,
        0.73 + u * 6,
        0.48 * u,
        0xe1faff,
        1 - u,
        2,
      )
    }
  }
}

function spectrum(stage: Stage, event: Encounter): Motion {
  // Keep a world-space sample history, then rebase each strip against the
  // skier like the snow trail. Each edge release fills the whole wake.
  const count = 65
  const path = Array.from({ length: count }, () => ({
    x: 0,
    y: 0,
    d: 0,
    angle: 0,
  }))
  let used = 0,
    head = 0,
    clock = 0
  const vertices = new T.BufferAttribute(
    new Float32Array(count * rainbow.length * 6),
    3,
  ).setUsage(T.DynamicDrawUsage)
  const paint: number[] = [],
    indices: number[] = []
  for (const color of rainbow) {
    const c = new T.Color(color)
    for (let j = 0; j < count; j++) {
      const i = paint.length / 4
      for (let k = 0; k < 2; k++) paint.push(c.r, c.g, c.b, 1 - j / count)
      if (j !== count - 1) indices.push(i, i + 1, i + 2, i + 2, i + 1, i + 3)
    }
  }
  const mesh = stage.add(new T.BufferGeometry())
  mesh.setAttribute('position', vertices)
  mesh.setAttribute('color', new T.Float32BufferAttribute(paint, 4))
  mesh.setIndex(indices)
  const strips = new T.Mesh(
    mesh,
    stage.add(
      new T.MeshBasicMaterial({
        vertexColors: true,
        side: T.DoubleSide,
        depthWrite: false,
        transparent: true,
      }),
    ),
  )
  strips.frustumCulled = false
  stage.root.add(strips)
  return (p, dt) => {
    clock += dt
    if (clock > 0.016 || !used) {
      head = (head + count - 1) % count
      used = Math.min(used + 1, count)
      clock %= 1 / 60
    }
    const here = path[head]
    here.x = p.x
    here.y = p.y
    here.d = p.d
    here.angle = p.heading
    const surge =
      event.lastHit < 0 ? 0 : 1 - smooth(0.32, 1.47, event.age - event.lastHit)
    let n = 0
    for (let i = 0; i < rainbow.length; i++) {
      for (let j = 0; j < count; j++) {
        const q = path[(head + Math.min(used - 1, j)) % count]
        const w = 0.083 + 0.16 * surge + 0.009 * j
        for (let k = 0; k < 2; k++) {
          const x = w * (i + k - 3.5),
            trail = 0.47
          vertices.setXYZ(
            n++,
            q.x - p.x + x * cos(q.angle) - trail * sin(q.angle),
            q.y - p.y + 0.36 + surge * (0.23 + j * 0.066),
            p.d - q.d + x * sin(q.angle) + trail * cos(q.angle),
          )
        }
      }
    }
    vertices.needsUpdate = true
    strips.material.opacity =
      (0.55 + 0.44 * surge) * smooth(0, 0.72, event.duration - event.age)
    for (let i = 0; i < 48; i++) {
      const u = (event.age * 2 + i / 48) % 1
      const hue = rainbow[i % 7]
      stage.dot(
        (i % 2 ? 1 : -1) * (0.19 + u * (1 + surge * 2)),
        u * (1 + surge * 3) * Math.abs(sin(i * 3.04)),
        u * 4.9,
        0.19 + surge * 0.46,
        hue,
        (1 - u) * (0.56 + 0.44 * surge),
        i % 2 ? 1 : 2,
      )
    }
  }
}

export function challenge(stage: Stage, event: Encounter): Motion {
  switch (event.id) {
    case 'prism':
      return spectrum(stage, event)
    case 'moon':
      return lunar(stage, event)
    case 'pins':
      return bowl(stage, event)
    default:
      return hoops(stage, event)
  }
}
