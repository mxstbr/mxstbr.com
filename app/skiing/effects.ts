import * as T from 'three'
import { clamp, mix, smooth, type Mountain } from './mountain'
import type { Run } from './physics'
import { powderWake } from './powder'

// A low, soft contact shadow stays beneath the skier even across a long jump.
function shadow() {
  const shade = new T.Mesh(
    new T.PlaneGeometry(2.15, 2.7),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { fade: { value: 1 }, slide: { value: 0 } },
      vertexShader: `
      varying vec2 v;
      void main(){
        v=uv;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
      fragmentShader: `
      varying vec2 v;
      uniform float fade;
      uniform float slide;
      void main(){
        vec2 ground=v-vec2(.5+.085*slide,.5-.035*abs(slide));
        float soft=1.-smoothstep(.04,.5,length(ground));
        float hip=1.-smoothstep(.035,.25,length(ground*vec2(1.,1.8)));
        gl_FragColor=vec4(.09,.19,.36,fade*(.38*soft+.23*abs(slide)*hip));
      }`,
    }),
  )
  return shade
}

// Two camera-facing edge marks travel with the skier, just outside
// the boots. Keep the real-time release cue off the throttled HUD.
function edgeCue() {
  const load = { value: 0 },
    spring = { value: 0 }
  const cue = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.ShaderMaterial({
      uniforms: { load, spring },
      transparent: true,
      depthTest: false,
      depthWrite: false,
      vertexShader: `
      varying vec2 mark;
      uniform float spring;
      void main(){
        mark=position.xy;
        vec4 center=modelViewMatrix*vec4(0.,0.,0.,1.);
        center.xy+=mark*(.68+.15*spring);
        gl_Position=projectionMatrix*center;
      }
    `,
      fragmentShader: `
      varying vec2 mark;
      uniform float load;
      uniform float spring;
      void main(){
        float r=length(mark);
        float reach=abs(mark.y);
        float on=smoothstep(.52,.62,load);
        float edge=abs(r-.85);
        float aa=max(.011,fwidth(r)*.6);
        float ends=1.-smoothstep(.13+.23*load,.21+.23*load,reach);
        float width=.022+.012*on;
        float glow=.36*exp(-18.*edge)*(on+spring);
        float ring=1.-smoothstep(width-aa,width+aa,edge);
        float outline=1.-smoothstep(width+.019-aa,width+.019+aa,edge);
        vec3 center=mix(vec3(.88,.94,1.),vec3(1.,.715,.04),on);
        center=mix(center,vec3(1.,.99,.84),spring);
        vec3 color=mix(vec3(.19,.117,.038),center,ring);
        gl_FragColor=vec4(color,ends*min(1.,outline+glow)*min(1.,load*.58+on+spring));
      }
    `,
    }),
  )
  cue.renderOrder = 20
  cue.frustumCulled = false
  return {
    cue,
    update(p: Run) {
      load.value = p.flex
      spring.value = p.rebound
      cue.visible =
        !p.airborne && !p.fall && (p.flex > 0.025 || p.rebound > 0.04)
      cue.position.set(0.29 * p.lean, 0.42, 0.025)
    },
  }
}

const tracks = 64
const powder = 520
const flakes = 1120
const crystals = 384
export function effects(scene: T.Scene, mountain: Mountain, grain: T.Texture) {
  const { height, random } = mountain
  const wake = powderWake(scene, grain, mountain)
  const contact = shadow()
  const edges = edgeCue()
  // Twin ribbons trace the actual width and arcs of the skis. Split the
  // strip at each takeoff instead of leaving marks across a gap.
  const ribbon = new T.BufferGeometry()
  const vertices = new T.BufferAttribute(new Float32Array(tracks * 4 * 3), 3)
  const indices = new T.BufferAttribute(new Uint16Array(tracks * 12), 1)
  ribbon.setAttribute('position', vertices)
  const origin = new T.Vector2()
  const groove = new T.BufferAttribute(new Float32Array(tracks * 4 * 4), 4)
  ribbon.setAttribute('groove', groove)
  ribbon.setIndex(indices)
  const lines = new T.Mesh(
    ribbon,
    new T.ShaderMaterial({
      uniforms: { grain: { value: grain }, origin: { value: origin } },
      side: T.DoubleSide,
      transparent: true,
      depthWrite: false,
      vertexShader: `
        attribute vec4 groove;
        uniform vec2 origin;
        varying vec4 v;
        varying vec2 snow;
        void main(){
          v=groove;
          snow=position.xz+origin;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }`,
      fragmentShader: `
        varying vec4 v;
        varying vec2 snow;
        uniform sampler2D grain;
        void main(){
          float x=v.x;
          float depth=v.y;
          float bank=1.-smoothstep(.04,.38,abs(x-.57));
          float trough=1.-smoothstep(.03,.83,abs(x+.16));
          vec3 color=mix(vec3(.225,.395,.587),vec3(.994,.999,1.),bank);
          float val=(.13+.33*depth)*trough+bank*(.13+.34*depth);
          // The two furrows merge in deep snow. Break up the piled
          // edges on the snow's world grid so they stay put in a turn.
          float deep=smoothstep(.32,.81,depth);
          if(deep>0.){
            float chunk=texture2D(grain,snow*vec2(.078,.041)).r;
            float edge=abs(v.w)+.32*(chunk-.5);
            float pile=1.-smoothstep(.03,.235,abs(edge-.76));
            float trench=1.-smoothstep(.18,.75,edge);
            vec3 powder=mix(vec3(.28,.45,.69),vec3(.99,.997,1.),pile);
            color=mix(color,powder,deep*.83);
            val=mix(val,(.23+.18*chunk)*trench+(.36+.45*chunk)*pile,deep);
          }
          if(v.z>0.){
            float churn=texture2D(grain,snow*.03125).r;
            float rim=abs(v.w)+.23*(churn-.5);
            float clumps=(1.-smoothstep(.04,.19,abs(rim-.78)))*(.5+.5*churn);
            vec3 snowColor=mix(vec3(.27,.43,.65),vec3(1.),clumps);
            float scuff=(.09+.19*churn)*(1.-smoothstep(.47,.87,rim))+.38*clumps;
            color=mix(color,snowColor,v.z);
            val=mix(val,scuff,v.z);
          }
          gl_FragColor=vec4(color,val);
        }`,
    }),
  )
  lines.frustumCulled = false
  const history = Array.from({ length: tracks }, () => ({
    points: new Float64Array(12),
    start: true,
    depth: 0,
    slide: 0,
  }))
  let mark = false,
    written = 0
  const particles = new T.BufferGeometry()
  const capacity = powder + flakes + crystals
  const pos = new T.BufferAttribute(new Float32Array(capacity * 3), 3)
  const info = new T.BufferAttribute(new Float32Array(capacity * 2), 2)
  particles.setAttribute('position', pos)
  particles.setAttribute('info', info)
  const spray = new T.Points(
    particles,
    new T.ShaderMaterial({
      uniforms: {
        scale: { value: 900 },
        rush: { value: 0 },
        motion: { value: new T.Vector3() },
      },
      transparent: true,
      depthWrite: false,
      vertexShader: `
      attribute vec2 info;
      uniform float scale;
      uniform float rush;
      uniform vec3 motion;
      varying vec2 stretch;
      varying float alpha;
      void main(){
        vec4 eye=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*eye;
        // Streak away from the actual direction of travel. Leave big
        // clumps of powder soft, even when passing very close to the lens.
        vec3 flow=mat3(modelViewMatrix)*motion;
        vec2 ray=eye.xy-eye.z*flow.xy/min(-.35,flow.z);
        float z=max(.1,-eye.z);
        float blur=rush*smoothstep(.2,.95,length(ray)/z)
          *(1.-smoothstep(1.,7.,z))*(1.-smoothstep(.065,.17,info.x));
        stretch=ray*(blur/(.01+length(ray)));
        gl_PointSize=clamp(scale*info.x/z*(1.+blur),1.,150.);
        alpha=info.y*smoothstep(.55,2.2,-eye.z);
      }`,
      fragmentShader: `
      varying vec2 stretch;
      varying float alpha;
      void main(){
        vec2 delta=gl_PointCoord-.5;
        float proj=dot(delta,vec2(stretch.y,stretch.x));
        float r=length(vec3(delta,proj*3.1));
        gl_FragColor=vec4(.975,.992,1.,alpha*(1.-smoothstep(.02,.49,r)));
      }`,
    }),
  )
  spray.frustumCulled = false
  scene.add(lines, spray, contact, edges.cue)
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
  // Wind and starting positions are constant for the life of a world.
  const snowfall = Array.from({ length: flakes }, (_, i) => ({
    x: random(i, 17) * 36,
    d: random(i, 13) * 30,
    y: random(i, 37) * 17,
    vx: 0.45 + random(i, 42) * 0.85,
    vy: 0.56 + random(i, 7) * 0.94,
    size: random(i, 22),
  }))
  let cursor = 0,
    emission = 0,
    blown = 0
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
    const { depth, groomed, powder: forest, ice, slush, wind } = p.snow
    blown += dt * wind * 11 * p.mountain.sunlight.side
    const { skid, snowImpact } = p
    wake(p, dt)
    edges.update(p)
    const slide = (p.fall?.side ?? 0) * skid
    const gap = p.airborne ? p.y - height(p.x, p.d) : 0
    contact.position.y = 0.055 - gap
    contact.scale.x = 1 + 0.47 * skid
    contact.rotation.set(p.pitch, -p.yaw, p.roll, 'YXZ')
    contact.rotateX(-Math.PI / 2)
    contact.material.uniforms.slide.value = slide
    contact.material.uniforms.fade.value = 1 - clamp(gap / 5)
    const side = Math.sin(p.yaw),
      forward = Math.cos(p.yaw)
    if (previous !== p) {
      written = 0
      mark = false
      emission = 0
      cloud.forEach((dot) => (dot.life = 0))
      lastX = p.x
      lastD = p.d
      previous = p
    }
    if (p.airborne || gap > 0.2) mark = false
    else if (!mark || (lastX - p.x) ** 2 + (lastD - p.d) ** 2 > 0.22 ** 2) {
      // During a slide the two grooves widen into a broad scuff under
      // the skis and hip, then separate again as the edges take hold.
      const row = history[written++ % tracks]
      row.start = !mark
      row.depth = depth
      row.slide = skid
      const width = mix(
        0.077 +
          0.084 * depth +
          (0.02 + 0.073 * p.float) * p.turnLoad +
          0.055 * p.braking -
          0.028 * groomed,
        0.45,
        skid,
      )
      let n = 0
      for (const sideOfSki of [-1, 1]) {
        for (const edge of [-1, 1]) {
          const offset =
            sideOfSki * mix(p.stance, 0.45, skid) +
            0.17 * slide +
            width * edge * (1 - 0.56 * sideOfSki * p.turn * p.float)
          const x = p.x + offset * forward,
            d = p.d - offset * side
          row.points[n++] = x
          row.points[n++] = height(x, d) + 0.017
          row.points[n++] = d
        }
      }
      mark = true
      lastX = p.x
      lastD = p.d
    }
    let index = 0
    origin.set(p.x % 4096, -p.d % 4096)
    const count = Math.min(written, tracks)
    for (let i = 0; i < count; i++) {
      const { points, start, depth, slide } =
        history[(written - count + i) % tracks]
      for (let k = 0; k < 4; k++) {
        const v = i * 4 + k
        groove.setXYZW(
          v,
          k % 2 === 0 ? -1 : 1,
          depth,
          slide,
          k === 0 ? -1 : k === 3 ? 1 : 0,
        )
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
    }
    ribbon.setDrawRange(0, index)
    groove.needsUpdate = vertices.needsUpdate = indices.needsUpdate = true
    const speed = smooth(4, 34, p.speed)
    const force = clamp(
      0.1 +
        p.turnLoad * 0.82 +
        p.impact +
        0.62 * skid +
        snowImpact +
        p.braking * 0.78 +
        speed * 0.22,
    )
    if (!p.airborne && intro < 0.98) {
      // A hard edge throws a low fan of ice. Loose snow rolls outward in
      // billows, starting up at the shovels when the skis are submerged.
      emission +=
        dt *
        (1 - 0.58 * ice) *
        (22 +
          force * (282 + depth * 525 - 123 * groomed) +
          174 * depth +
          750 * snowImpact)
      while (emission >= 1) {
        emission--
        const dot = cloud[cursor++ % powder]
        const s = cursor % 2 ? 1 : -1
        const lateral =
          s * (0.65 + Math.random() * force * 2.8) -
          p.turn * (3.8 + Math.random() * (4 + 7 * p.float)) +
          s * (skid + 3.1 * snowImpact)
        const offset = (p.stance + 0.05 + 0.31 * skid) * s + slide * 0.17
        const along =
          -0.62 + 0.35 * skid + Math.random() * (0.28 + depth * 0.91)
        dot.x = p.x + forward * offset + side * along
        dot.d = p.d - side * offset + forward * along
        dot.y = p.y + 0.077 + Math.sin(p.pitch) * along
        const pace = p.speed * (0.09 + depth * 0.24)
        dot.vx =
          lateral * forward + side * pace + 4 * wind * p.mountain.sunlight.side
        dot.vd = -lateral * side + forward * pace
        dot.vy =
          Math.random() *
          (0.79 + force * (4.6 + depth * 7.8 - groomed * 1.75) + 2.1 * depth) *
          (1 - 0.59 * skid + 0.22 * snowImpact - 0.33 * slush - 0.28 * ice)
        dot.size =
          Math.random() > 0.17 + 0.13 * depth - 0.11 * groomed
            ? Math.random() * (0.063 + 0.041 * depth) + 0.018
            : 0.17 + force * 0.18 + depth * 0.23
        dot.size *= 1 - 0.39 * ice + 0.24 * slush
        dot.life = 1
      }
    }
    let active = 0
    for (const dot of cloud) {
      if (dot.life <= 0) continue
      dot.life -= 2.15 * dt
      if (dot.life <= 0) continue
      const i = active++
      dot.x += dot.vx * dt
      dot.d += dot.vd * dt
      dot.y += dot.vy * dt
      dot.vy -= 11.5 * dt
      pos.setXYZ(i, dot.x - p.x, dot.y - p.y, p.d - dot.d)
      info.setXY(
        i,
        dot.size * (1.6 - dot.life * 0.6),
        dot.life *
          (dot.size > 0.15
            ? 0.224 + 0.067 * p.turnLoad - 0.069 * skid - 0.046 * depth
            : 0.84),
      )
    }
    const wrap = (n: number, len: number) => n - Math.floor(n / len) * len
    const flurry = forest + 0.66 * wind
    const falling = flurry > 0 ? flakes : 385
    for (let i = 0; i < falling; i++) {
      const dot = snowfall[i]
      pos.setXYZ(
        active,
        wrap(dot.x + (time + blown) * dot.vx - p.x, 36) - 18,
        wrap(dot.y - time * dot.vy - p.y, 17) - 7,
        6 - wrap(dot.d - p.d, 30),
      )
      info.setXY(
        active++,
        0.018 + (0.051 + 0.025 * forest) * dot.size,
        i < 385
          ? (0.22 + 0.62 * intro + 0.47 * flurry + 0.14 * p.rush) *
              (1 - smooth(0.01, 0.38, slush))
          : 0.89 * flurry,
      )
    }
    // Sparse, windblown ice close to the lens gives open snowfields a
    // speed reference. Leave a clear corridor around the skier and line.
    if (p.rush > 0.02) {
      for (let i = 0; i < crystals; i++) {
        const dot = snowfall[i]
        const x = wrap(dot.x + time * dot.vx - p.x, 14) - 7
        const y = wrap(dot.y - time * dot.vy - p.y, 8) - 1.5
        const z = 5 - wrap(dot.d - p.d, 10)
        const side = smooth(0.55, 2, Math.abs(x))
        const fade = smooth(-5, -1, z) * smooth(0, 1, 4 - Math.abs(y - 2.5))
        pos.setXYZ(active, x, y, z)
        info.setXY(
          active++,
          0.018 + 0.024 * dot.size,
          0.86 * side * fade * p.rush ** 2,
        )
      }
    }
    particles.setDrawRange(0, active)
    pos.addUpdateRange(0, active * 3)
    info.addUpdateRange(0, active * 2)
    pos.needsUpdate = info.needsUpdate = true
    spray.material.uniforms.scale.value = screen
    spray.material.uniforms.motion.value.set(side, Math.tan(p.pitch), -forward)
    spray.material.uniforms.rush.value = 0.38 * speed + 3.55 * p.rush
  }
  return update
}
