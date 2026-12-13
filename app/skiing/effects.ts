import * as T from 'three'
import { clamp, smooth, type Mountain } from './mountain'
import type { Run } from './physics'

// A low, soft contact shadow stays beneath the skier even across a long jump.
function shadow() {
  const shade = new T.Mesh(
    new T.PlaneGeometry(2.15, 2.7),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { fade: { value: 1 } },
      vertexShader: `
      varying vec2 v;
      void main(){
        v=uv;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
      fragmentShader: `
      varying vec2 v;
      uniform float fade;
      void main(){
        gl_FragColor=vec4(.09,.19,.36,fade*.38*(1.-smoothstep(.04,.5,length(v-.5))));
      }`,
    }),
  )
  return shade
}

const tracks = 64
const powder = 520
const flakes = 1120
export function effects(scene: T.Scene, { height, random }: Mountain) {
  const contact = shadow()
  // Twin ribbons trace the actual width and arcs of the skis. Split the
  // strip at each takeoff instead of leaving marks across a gap.
  const ribbon = new T.BufferGeometry()
  const vertices = new T.BufferAttribute(new Float32Array(tracks * 4 * 3), 3)
  const indices = new T.BufferAttribute(new Uint16Array(tracks * 12), 1)
  ribbon.setAttribute('position', vertices)
  const groove = new T.BufferAttribute(new Float32Array(tracks * 4 * 2), 2)
  ribbon.setAttribute('groove', groove)
  ribbon.setIndex(indices)
  const lines = new T.Mesh(
    ribbon,
    new T.ShaderMaterial({
      side: T.DoubleSide,
      transparent: true,
      depthWrite: false,
      vertexShader: `
        attribute vec2 groove;
        varying vec2 v;
        void main(){
          v=groove;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }`,
      fragmentShader: `
        varying vec2 v;
        void main(){
          float x=v.x;
          float depth=v.y;
          float bank=1.-smoothstep(.04,.38,abs(x-.57));
          float trough=1.-smoothstep(.03,.83,abs(x+.16));
          vec3 color=mix(vec3(.225,.395,.587),vec3(.994,.999,1.),bank);
          float val=(.13+.33*depth)*trough+bank*(.13+.34*depth);
          gl_FragColor=vec4(color,val);
        }`,
    }),
  )
  lines.frustumCulled = false
  const history: { points: number[]; start: boolean; depth: number }[] = []
  let mark = false
  const particles = new T.BufferGeometry()
  const pos = new T.BufferAttribute(new Float32Array((powder + flakes) * 3), 3)
  const info = new T.BufferAttribute(new Float32Array((powder + flakes) * 2), 2)
  particles.setAttribute('position', pos)
  particles.setAttribute('info', info)
  const spray = new T.Points(
    particles,
    new T.ShaderMaterial({
      uniforms: { scale: { value: 900 }, rush: { value: 0 } },
      transparent: true,
      depthWrite: false,
      vertexShader: `
      attribute vec2 info;
      uniform float scale;\n      uniform float rush;\n      varying vec2 stretch;
      varying float alpha;
      void main(){
        vec4 eye=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*eye;
        vec2 dir=eye.xy/(.01+length(eye.xy));
        float blur=rush*smoothstep(0.24,.93,length(eye.xy)/-eye.z)*(1.-smoothstep(1.,7.,-eye.z));
        stretch=dir*blur;
        gl_PointSize=clamp(scale*info.x/-eye.z,1.,150.)*(1.+blur);
        alpha=info.y*smoothstep(.65,2.5,-eye.z);
      }`,
      fragmentShader: `
      varying vec2 stretch;
      varying float alpha;
      void main(){
        vec2 delta=gl_PointCoord-.5;
        float proj=dot(delta,vec2(stretch.y,stretch.x));
        float r=length(vec3(delta,proj*5.));
        gl_FragColor=vec4(.975,.992,1.,alpha*(1.-smoothstep(.02,.49,r)));
      }`,
    }),
  )
  spray.frustumCulled = false
  scene.add(lines, spray, contact)
  const cloud = Array.from({ length: powder }, () => ({
    x: 0,
    y: 0,
    d: 0,
    vx: 0,
    vy: 0,
    vd: 0,
    life: 0,
    size: 0,
  }))
  let cursor = 0,
    emission = 0
  let previous: Run | undefined
  let lastX = 0,
    lastD = 0
  function update(
    p: Run,
    dt: number,
    time: number,
    intro: number,
    screen: number,
  ) {
    const { depth, groomed, powder: forest } = p.snow
    const gap = p.y - height(p.x, p.d)
    contact.position.y = 0.055 - gap
    contact.rotation.set(p.pitch - Math.PI / 2, -p.yaw, 0, 'YXZ')
    contact.material.uniforms.fade.value = 1 - clamp(gap / 5)
    const side = Math.sin(p.yaw),
      forward = Math.cos(p.yaw)
    if (previous !== p) {
      history.length = 0
      mark = false
      emission = 0
      cloud.forEach((dot) => (dot.life = 0))
      lastX = p.x
      lastD = p.d
      previous = p
    }
    if (p.airborne || gap > 0.2) mark = false
    else if (!mark || Math.hypot(lastX - p.x, lastD - p.d) > 0.22) {
      const points: number[] = []
      for (const sideOfSki of [-1, 1]) {
        for (const edge of [-1, 1]) {
          const offset =
            sideOfSki * p.stance +
            (0.077 +
              0.084 * depth +
              0.02 * p.turnLoad +
              0.055 * p.braking -
              0.028 * groomed) *
              edge
          const x = p.x + offset * forward,
            d = p.d - offset * side
          points.push(x, height(x, d) + 0.017, d)
        }
      }
      history.push({ points, start: !mark, depth })
      if (history.length > tracks) history.shift()
      mark = true
      lastX = p.x
      lastD = p.d
    }
    let index = 0
    history.forEach(({ points, start, depth }, i) => {
      for (let k = 0; k < 4; k++) {
        const v = i * 4 + k
        groove.setXY(v, k % 2 === 0 ? -1 : 1, depth)
        vertices.setXYZ(
          v,
          points[3 * k] - p.x,
          points[3 * k + 1] - p.y,
          p.d - points[3 * k + 2],
        )
        if (!start && i && k % 2 === 0) {
          indices.setXYZ(index, v - 4, v - 3, v)
          indices.setXYZ(index + 3, v, v - 3, v + 1)
          index += 6
        }
      }
    })
    ribbon.setDrawRange(0, index)
    groove.needsUpdate = vertices.needsUpdate = indices.needsUpdate = true
    const speed = smooth(4, 34, p.speed)
    const force = clamp(
      0.1 + p.turnLoad * 0.82 + p.impact + p.braking * 0.78 + speed * 0.22,
    )
    if (!p.airborne && intro < 0.98) {
      // A hard edge throws a low fan of ice. Loose snow rolls outward in
      // billows, starting up at the shovels when the skis are submerged.
      emission +=
        dt * (22 + force * (282 + depth * 525 - 123 * groomed) + 174 * depth)
      while (emission >= 1) {
        emission--
        const dot = cloud[cursor++ % powder]
        const s = cursor % 2 ? 1 : -1
        const lateral =
          s * (0.65 + Math.random() * force * 2.8) -
          p.turn * (3 + Math.random() * 4)
        const offset = (p.stance + 0.05) * s
        const along = -0.62 + Math.random() * (0.28 + depth * 0.91)
        dot.x = p.x + forward * offset + side * along
        dot.d = p.d - side * offset + forward * along
        dot.y = p.y + 0.077 + Math.sin(p.pitch) * along
        const pace = p.speed * (0.09 + depth * 0.24)
        dot.vx = lateral * forward + side * pace
        dot.vd = -lateral * side + forward * pace
        dot.vy =
          Math.random() *
          (0.79 + force * (4.6 + depth * 4.7 - groomed * 1.41) + 2.1 * depth)
        dot.size =
          Math.random() > 0.22 + 0.32 * depth - 0.13 * groomed
            ? Math.random() * (0.063 + 0.041 * depth) + 0.018
            : 0.18 + force * 0.22 + depth * 0.35
        dot.life = 1
      }
    }
    cloud.forEach((dot, i) => {
      dot.life = clamp(dot.life - 2.15 * dt)
      dot.x += dot.vx * dt
      dot.d += dot.vd * dt
      dot.y += dot.vy * dt
      dot.vy -= 11.5 * dt
      pos.setXYZ(i, dot.x - p.x, dot.y - p.y, p.d - dot.d)
      info.setXY(
        i,
        dot.size * (1.6 - dot.life * 0.6),
        dot.life * (dot.size > 0.15 ? 0.235 + 0.074 * p.turnLoad : 0.84),
      )
    })
    const wrap = (n: number, len: number) => n - Math.floor(n / len) * len
    for (let i = 0; i < flakes; i++) {
      const x =
        wrap(
          random(i, 17) * 36 + time * (0.45 + random(i, 42) * 0.85) - p.x,
          36,
        ) - 18
      const d = wrap(random(i, 13) * 30 - p.d, 30) - 6
      const y =
        wrap(
          random(i, 37) * 17 - (0.56 + random(i, 7) * 0.94) * time - p.y,
          17,
        ) - 7
      pos.setXYZ(i + powder, x, y, -d)
      info.setXY(
        i + powder,
        0.018 + (0.051 + 0.025 * forest) * random(i, 22),
        i < 385 ? 0.27 + 0.57 * intro + 0.47 * forest : 0.89 * forest,
      )
    }
    particles.setDrawRange(0, powder + (forest > 0 ? flakes : 385))
    pos.needsUpdate = info.needsUpdate = true
    spray.material.uniforms.scale.value = screen
    spray.material.uniforms.rush.value = speed * 2
  }
  return update
}
