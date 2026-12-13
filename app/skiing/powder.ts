import * as T from 'three'
import { clamp, smooth, type Mountain } from './mountain'
import type { Run } from './physics'

const capacity = 96

// Larger clouds stay attached to the snow they came from as the skis
// cross underneath the skier. The separate ice grains travel further.
export function powderWake(
  scene: T.Object3D,
  grain: T.Texture,
  { random, sunlight }: Mountain,
) {
  const geometry = new T.InstancedBufferGeometry()
  geometry.setAttribute(
    'position',
    new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3),
  )
  geometry.setIndex([0, 1, 2, 0, 2, 3])
  const center = new T.InstancedBufferAttribute(
    new Float32Array(capacity * 4),
    4,
  ).setUsage(T.DynamicDrawUsage)
  const puff = new T.InstancedBufferAttribute(
    new Float32Array(capacity * 4),
    4,
  ).setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('centerRadius', center)
  geometry.setAttribute('puff', puff)
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { grain: { value: grain }, sun: { value: sunlight.side } },
    vertexShader: `
      attribute vec4 centerRadius;
      attribute vec4 puff;
      varying vec2 local;
      varying vec4 cloud;
      void main(){
        vec4 eye=modelViewMatrix*vec4(centerRadius.xyz,1.);
        local=position.xy;
        cloud=puff;
        cloud.x*=smoothstep(.95,2.65,-eye.z);
        eye.xy+=local*centerRadius.w;
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader: `
      uniform sampler2D grain;
      uniform float sun;
      varying vec2 local;
      varying vec4 cloud;
      float n(vec2 uv){return texture2D(grain,uv/256.).r-.5;}
      void main(){
        // A rolling edge with small detached eddies and a lit upper rim.
        vec2 uv=local*3.9+cloud.zw;
        uv.y-=cloud.y*2.8;
        float roll=n(uv);
        float curls=n(2.7*uv+roll*1.2);
        float dust=n(8.3*uv+curls);
        float ridge=.43*roll+.29*curls+.21*dust;
        float r=length(local);
        float mass=.74-r+ridge;
        float density=smoothstep(-.07,.33,mass)*(1.-smoothstep(.73,.99,r));
        float light=clamp(.61+.53*local.y+.14*sun*local.x+.94*ridge+.14*r,0.,1.);
        vec3 color=mix(vec3(.51,.665,.85),vec3(1.),light);
        gl_FragColor=vec4(color,cloud.x*density*(.83+.34*dust));
      }`,
  })
  const mesh = new T.Mesh(geometry, material)
  mesh.frustumCulled = false
  scene.add(mesh)
  const puffs = Array.from({ length: capacity }, () => ({
    x: 0,
    d: 0,
    y: 0,
    vx: 0,
    vd: 0,
    vy: 0,
    age: 1,
    radius: 0,
    density: 0,
    u: 0,
    v: 0,
  }))
  let emitted = 0,
    carry = 0,
    last: Run | undefined
  return (p: Run, dt: number) => {
    if (p !== last) {
      emitted = carry = 0
      for (const dot of puffs) dot.age = 1
      last = p
    }
    const depth = smooth(0.21, 0.87, p.snow.depth)
    const load = clamp(
      p.turnLoad +
        0.33 * p.release +
        0.25 * p.rebound +
        0.9 * p.braking +
        p.impact,
    )
    // An unweighting sends one last sheet of snow out over the old edge,
    // even on corduroy. The main powder wake follows the new turn.
    const kick = p.snap * (0.61 - 0.22 * p.snow.ice - 0.088 * p.snow.bumps)
    const spray =
      Math.max(depth * load, kick) * smooth(3, 24, p.speed) * (1 - p.skid)
    if (!p.airborne && spray > 0.025) {
      carry += dt * (20 + 146 * spray)
      const side = Math.sin(p.yaw),
        forward = Math.cos(p.yaw)
      const pitch = Math.tan(p.pitch),
        bank = Math.tan(p.roll)
      while (carry >= 1) {
        carry--
        const k = emitted++,
          dot = puffs[k % capacity]
        const outside =
          kick > 0.26
            ? -p.releaseSide
            : Math.abs(p.turn) > 0.11
              ? -Math.sign(p.turn)
              : k % 2
                ? 1
                : -1
        const along = -0.68 + 1.35 * random(k, 32)
        const offset = outside * (p.stance + 0.06 + 0.15 * random(k, 33))
        const low = k % 3 === 0 || (kick > depth && k % 2 === 0)
        const fan =
          outside *
          (low
            ? 2.9 + 6 * spray * random(k, 29)
            : 3.4 + spray * (3.9 + 9.2 * random(k, 29)))
        const pace = p.speed * (0.32 + 0.34 * random(k, 30))
        dot.x = p.x + side * along + forward * offset
        dot.d = p.d + forward * along - side * offset
        dot.y = p.y + 0.075 + pitch * along + bank * offset
        dot.vx = side * pace + forward * fan
        dot.vd = forward * pace - side * fan
        dot.vy =
          pitch * pace +
          bank * fan +
          (low
            ? 0.68 + 3.2 * spray
            : 1.8 + spray * (2.7 + 10.2 * random(k, 31)))
        dot.density = 0.19 + 0.54 * spray
        dot.radius = (0.11 + 0.25 * spray) * (0.77 + 0.69 * random(k, 35))
        dot.u = random(k, 36) * 240
        dot.v = random(k, 37) * 240
        dot.age = 0
      }
    }
    let n = 0
    for (const dot of puffs) {
      if (dot.age >= 0.52) continue
      dot.age += dt
      const t = dot.age
      center.setXYZW(
        n,
        dot.x + dot.vx * t - p.x,
        dot.y + t * (dot.vy - 10 * t) - p.y,
        p.d - dot.d - dot.vd * t,
        dot.radius * (1 + 11 * t),
      )
      puff.setXYZW(
        n++,
        dot.density * (1 - smooth(0.11, 0.49, t)),
        t,
        dot.u,
        dot.v,
      )
    }
    geometry.instanceCount = n
    mesh.visible = n > 0
    if (n) center.needsUpdate = puff.needsUpdate = true
  }
}
