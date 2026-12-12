import * as T from 'three'
import { clamp, height, random, smooth } from './mountain'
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
const powder = 280
const flakes = 470
export function effects(scene: T.Scene) {
  const contact = shadow()
  const groove = new T.PlaneGeometry(0.115, 1)
  const lines = new T.InstancedMesh(
    groove,
    new T.MeshBasicMaterial({
      color: 0x7293b6,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
    }),
    tracks * 2,
  )
  lines.frustumCulled = false
  const history: {
    x: number
    d: number
    y: number
    angle: number
    grade: number
    len: number
  }[] = []
  const pose = new T.Object3D()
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
  let cursor = 0
  let previous: Run | undefined
  let lastX = 0,
    lastD = 0
  function update(
    p: Run,
    dt: number,
    time: number,
    intro: number,
    brake: boolean,
    screen: number,
  ) {
    const gap = p.y - height(p.x, p.d)
    contact.position.y = 0.055 - gap
    contact.rotation.set(p.pitch - Math.PI / 2, -p.yaw, 0, 'YXZ')
    contact.material.uniforms.fade.value = 1 - clamp(gap / 5)
    const side = Math.sin(p.yaw),
      forward = Math.cos(p.yaw)
    if (previous !== p) {
      history.length = 0
      cloud.forEach((dot) => (dot.life = 0))
      lastX = p.x
      lastD = p.d
      previous = p
    }
    const length = Math.hypot(lastX - p.x, lastD - p.d)
    if (length > 0.24) {
      if (!p.airborne && gap < 0.2 && length < 3) {
        const slope = (p.y - height(lastX, lastD)) / length
        const x = (lastX + p.x) / 2,
          d = (lastD + p.d) / 2
        history.push({
          x,
          d,
          y: height(x, d),
          angle: p.yaw,
          grade: Math.atan(slope),
          len: Math.hypot(length, length * slope) + 0.024,
        })
        if (history.length > tracks) history.shift()
      }
      lastX = p.x
      lastD = p.d
    }
    lines.count = 0
    for (const point of history) {
      for (const s of [-0.175, 0.175]) {
        const x = point.x + s * Math.cos(point.angle),
          d = point.d - s * Math.sin(point.angle)
        pose.position.set(x - p.x, point.y - p.y + 0.026, p.d - d)
        pose.rotation.set(point.grade - Math.PI / 2, -point.angle, 0, 'YXZ')
        pose.scale.set(1, point.len, 1)
        pose.updateMatrix()
        lines.setMatrixAt(lines.count++, pose.matrix)
      }
    }
    lines.instanceMatrix.needsUpdate = true
    const speed = smooth(4, 34, p.speed)
    const force = clamp(
      0.17 +
        Math.abs(p.turn) * 0.7 +
        p.impact +
        (brake ? 0.78 : 0) +
        speed * 0.22,
    )
    if (!p.airborne && intro < 0.98) {
      for (let i = 0; i < dt * (60 + force * 390); i++) {
        const dot = cloud[cursor++ % powder]
        const s = cursor % 2 ? 1 : -1
        const lateral = s * (1 + Math.random() * force * 4) - p.turn * 3
        const offset = 0.2 * s
        dot.x = p.x + forward * offset - side * 0.52
        dot.d = p.d - side * offset - forward * 0.52
        dot.y = p.y + 0.15 - 0.52 * Math.sin(p.pitch)
        dot.vx = lateral * forward - side * 1.5
        dot.vd = -lateral * side - forward * 1.5
        dot.vy = Math.random() * (1 + force * 4)
        dot.size =
          Math.random() > 0.4
            ? Math.random() * 0.09 + 0.025
            : 0.24 + force * 0.32
        dot.life = 1
      }
    }
    cloud.forEach((dot, i) => {
      dot.life = clamp(dot.life - 2.15 * dt)
      dot.x += dot.vx * dt
      dot.d += dot.vd * dt
      dot.y += dot.vy * dt
      dot.vy -= 8.1 * dt
      pos.setXYZ(i, dot.x - p.x, dot.y - p.y, p.d - dot.d)
      info.setXY(
        i,
        dot.size * (1.6 - dot.life * 0.6),
        dot.life * (dot.size > 0.15 ? 0.29 : 0.95),
      )
    })
    const wrap = (n: number, len: number) => n - Math.floor(n / len) * len
    for (let i = 0; i < flakes; i++) {
      const x = wrap(random(i, 17) * 36 + time * 0.45 - p.x, 36) - 18
      const d = wrap(random(i, 13) * 30 - p.d, 30) - 6
      const y = wrap(random(i, 37) * 17 - 0.56 * time - p.y, 17) - 7
      pos.setXYZ(i + powder, x, y, -d)
      info.setXY(
        i + powder,
        0.018 + 0.051 * random(i, 22),
        0.28 + 0.58 * intro + (p.area === 1 ? 0.48 : 0),
      )
    }
    pos.needsUpdate = info.needsUpdate = true
    spray.material.uniforms.scale.value = screen
    spray.material.uniforms.rush.value = speed * 2
  }
  return update
}
