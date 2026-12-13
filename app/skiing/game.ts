import { sound } from './sound'
import { effects } from './effects'
import * as T from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { mix, smooth, mountain } from './mountain'
import { Run, controls, damp } from './physics'
import { athlete } from './skier'
import { horizon, noiseMap } from './sky'
import { createTerrain } from './terrain'

export type Mode = 'ready' | 'playing' | 'paused'

export async function loadGame(
  canvas: HTMLCanvasElement,
  seed: number,
  hud: (run: Run) => void,
  signal: AbortSignal,
) {
  const { scene: models } = await new GLTFLoader().loadAsync(
    '/skiing/alpine.glb',
  )
  if (signal.aborted) return
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  })
  const compact = matchMedia('(pointer: coarse)').matches
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(50, 1, 0.055, 2000)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFSoftShadowMap
  const slope = mountain(seed)
  const { height, trail, sunlight } = slope
  const { warmth, side } = sunlight
  const tint = (day: number, late: number) =>
    new T.Color(day).lerp(new T.Color(late), warmth)
  const fog = new T.Fog(tint(0xcce1f6, 0xe9cbd3), 36, 164)
  scene.fog = fog
  const clear = fog.color.clone(),
    storm = new T.Color(0xc1d3e5)
  const light = new T.DirectionalLight(tint(0xffe0b1, 0xffab7c), 3.1)
  // One sun direction for the visible disc, warm key and cast shadows.
  const sun = new T.Vector3(
    0.268 * side,
    0.144 - 0.052 * warmth,
    -0.84,
  ).normalize()
  light.position.copy(sun).multiplyScalar(61)
  light.castShadow = true
  light.shadow.mapSize.setScalar(compact ? 1024 : 2048)
  Object.assign(light.shadow.camera, {
    left: -40,
    right: 40,
    bottom: -34,
    top: 34,
    near: 0.1,
    far: 125,
  })
  light.shadow.camera.updateProjectionMatrix()
  light.shadow.normalBias = 0.034
  light.shadow.bias = -0.00016
  scene.add(
    light,
    new T.HemisphereLight(
      tint(0x98c7ff, 0x97a7e6),
      tint(0xd9e2ff, 0xfbdaf0),
      1.81,
    ),
  )
  const bounce = new T.DirectionalLight(0xfff3f2, 0.85)
  bounce.position.set(-2 * side, 2, 4)
  scene.add(bounce)
  const grain = noiseMap(slope)
  const sky = horizon(grain, slope, sun)
  const skier = athlete(models)
  const spray = effects(scene, slope)
  const world = createTerrain(scene, models, grain, slope)
  scene.add(sky.vista, skier.root)
  let run = new Run(slope)
  let audio: ReturnType<typeof sound> | undefined
  let mode: Mode = 'ready'
  const input = controls()
  let intro = 1,
    heading = 0,
    pitch = 0.34,
    time = 0,
    previous = 0,
    frameId = 0,
    cameraY = run.y + 2.15,
    steep = 0,
    bank = 0
  function resize() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    camera.aspect = w / h
    renderer.setPixelRatio(
      Math.min(
        devicePixelRatio,
        1.75,
        Math.sqrt((compact ? 1450000 : 3200000) / (w * h)),
      ),
    )
    renderer.setSize(w, h, false)
  }
  resize()
  window.addEventListener('resize', resize)
  function draw(dt: number) {
    const speed = smooth(5, 41, run.speed)
    const portrait = camera.aspect < 0.85
    skier.pose(run, time, intro)
    spray(run, dt, time, intro, canvas.height)
    // Follow the arc of travel, leaving room for the skier to move across
    // the frame. Orbit follows the edge faster than the horizon follows yaw.
    const follow =
      (portrait ? 0.75 : 0.54) + 0.19 * smooth(0.5, 1.25, Math.abs(run.yaw))
    heading = damp(heading, run.yaw * follow, 7.5, dt)
    bank = damp(bank, run.turn, 8, dt)
    const orbit =
      heading + bank * mix(-0.023, 0.148, smooth(0.36, 0.93, camera.aspect))
    const behind = mix(
      4.76 + 0.29 * speed + (portrait ? 0.31 : 0),
      portrait ? 5.35 : 4.48,
      intro,
    )
    const camX = -Math.sin(orbit) * behind
    const camZ = Math.cos(orbit) * behind
    world.update(run.x, run.d, run.y, time, camX, camZ, compact)
    const base = height(run.x + camX, run.d - camZ) - run.y
    const { powder, cliffs } = trail(run.x, run.d)
    // Look through the next second of terrain. A narrow lip should roll
    // into view progressively, including when traversing it diagonally.
    const dx = Math.sin(run.yaw),
      dd = Math.cos(run.yaw)
    let drop = 0
    for (let distance = 8; distance <= 32; distance += 8) {
      const ahead = height(run.x + dx * distance, run.d + dd * distance)
      drop += smooth(0.37, 1.1, (run.y - ahead) / distance) * 0.25
    }
    steep = damp(steep, drop, 7, dt)
    const rise = mix(
      2.62 +
        camZ * 0.25 -
        speed * 0.23 -
        0.2 * run.tuck +
        steep * (1.1 + 2.55 * cliffs),
      portrait ? 2.31 : 2.15,
      intro,
    )
    const target = Math.max(base + mix(1.1, 0.54, intro), rise)
    // Filter small bumps in world space. The camera floats over a lip,
    // then settles into the landing instead of snapping to the snow.
    const velocity = run.airborne ? run.vy : Math.tan(run.pitch) * run.speed
    const rate = run.airborne ? 6 : 9
    cameraY = damp(
      cameraY,
      run.y + target + (velocity / rate) * (1 - intro),
      rate,
      dt,
    )
    const level = mix(Math.max(base + 0.72, cameraY - run.y, 2.72), rise, intro)
    const targetPitch =
      Math.atan((level - 0.83) / behind) - 0.156 + steep * 0.084
    pitch = damp(pitch, targetPitch, 9, dt)
    camera.fov = mix(
      56 + speed * 16 + run.tuck * 2 + (portrait ? 8 : 0),
      portrait ? 61 : 48,
      intro,
    )
    camera.position.set(camX, level, camZ)
    camera.rotation.set(
      -mix(pitch, portrait ? 0.14 : 0.155, intro),
      -heading + (portrait ? 0.018 : 0.21) * intro,
      -bank * 0.026,
      'YXZ',
    )
    camera.updateProjectionMatrix()
    sky.vista.position.copy(camera.position)
    sky.ridges.rotation.y =
      0.24 * Math.sin(run.d * 0.0015) + 0.2 * Math.sin(run.x * 0.002)
    const squall = smooth(0.04, 0.96, powder)
    sky.squall.value = squall
    fog.color.copy(clear).lerp(storm, squall)
    fog.near = 36 - 17 * squall
    fog.far = mix(compact ? 127 : 164, compact ? 79 : 96, powder)
    light.intensity = 3.15 + warmth * 0.22 - 2.31 * squall - 0.26 * cliffs
    bounce.intensity = 0.85 + 0.17 * squall
    sky.time.value = time
    renderer.render(scene, camera)
    if (mode === 'playing') {
      if (audio?.context.state === 'running') audio.update(run)
      hud(run)
    }
  }

  function loop(now: number) {
    const dt = Math.min((now - previous) / 1000, 0.09)
    previous = now
    frameId = requestAnimationFrame(loop)
    if (mode === 'paused' || document.hidden) return
    time += dt
    if (mode === 'playing') {
      intro = damp(intro, 0, 3.65, dt)
      // Consume the whole display frame to avoid duplicate poses on high
      // refresh displays. Keep individual contact steps below 1/120 s.
      const steps = Math.ceil(dt * 120)
      for (let i = 0; i < steps; i++) run.step(dt / steps, input, world.near)
    }
    draw(dt)
  }
  draw(0)
  frameId = requestAnimationFrame(loop)
  return {
    input,
    audio(enabled: boolean) {
      if (!enabled || mode !== 'playing') {
        void audio?.context.suspend()
        return
      }
      if (window.AudioContext) {
        audio ??= sound()
        void audio.context.resume()
      }
    },
    mode(next: Mode, reset = false) {
      mode = next
      Object.assign(input, controls())
      if (mode === 'ready' || reset) {
        run = new Run(slope)
        cameraY = run.y + 2.15
        steep = 0
        bank = 0
        heading = 0
        pitch = 0.34
        intro = 1
      }
    },

    dispose() {
      cancelAnimationFrame(frameId)
      void audio?.context.close()
      window.removeEventListener('resize', resize)
      const materials = new Set<T.Material>()
      for (const obj of [scene, models]) {
        obj.traverse((o) => {
          if (o instanceof T.Mesh || o instanceof T.Points) {
            o.geometry.dispose()
            materials.add(o.material)
            if (o instanceof T.InstancedMesh) o.dispose()
          }
        })
      }
      materials.forEach((m) => {
        if ('map' in m && m.map instanceof T.Texture) m.map.dispose()
        m.dispose()
      })
      grain.dispose()
      light.shadow.dispose()
      renderer.dispose()
    },
  }
}
