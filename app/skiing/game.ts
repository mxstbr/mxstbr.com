import { ChaseCamera } from './camera'
import { sound } from './sound'
import { FrameBudget } from './frame-budget'
import { effects } from './effects'
import * as T from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { mix, smooth, mountain } from './mountain'
import { Run, controls, damp, type DropIn } from './physics'
import { athlete } from './skier'
import { horizon, noiseMap } from './sky'
import { createTerrain } from './terrain'

export type Mode = 'ready' | 'playing' | 'paused'

export async function loadGame(
  canvas: HTMLCanvasElement,
  seed: number,
  hud: (run: Run) => void,
  signal: AbortSignal,
  prepareAudio = false,
  start?: DropIn,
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
  const { sunlight } = slope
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
  const spray = effects(scene, slope, grain)
  const world = createTerrain(
    scene,
    models,
    grain,
    slope,
    !!renderer.getContextAttributes()?.antialias,
  )
  scene.add(sky.vista, skier.root)
  const programs = renderer.compileAsync(scene, camera)
  let run = new Run(slope, start)
  let chase = new ChaseCamera(run)
  let audio: ReturnType<typeof sound> | undefined
  // Opening the output device can take hundreds of milliseconds. Prepare
  // a suspended context while loading. User input starts playback.
  let context: AudioContext | undefined
  function openAudio() {
    if (!context && window.AudioContext) {
      try {
        context = new AudioContext()
      } catch {
        // Sound is optional, even when the browser advertises Web Audio.
      }
    }
    return context
  }
  if (prepareAudio) {
    const output = openAudio()
    if (output) {
      void output.suspend()
      audio = sound(output)
    }
  }
  let mode: Mode = 'ready'
  const input = controls()
  const budget = new FrameBudget()
  let launch = 0,
    time = 0,
    previous = 0,
    frameId = 0,
    detail = 0
  function resize() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    if (!w || !h) return
    camera.aspect = w / h
    const scale = budget.pixelRatio(w * h, devicePixelRatio, compact)
    renderer.setDrawingBufferSize(w, h, scale)
  }
  resize()
  window.addEventListener('resize', resize)
  function draw(dt: number) {
    detail = damp(detail, budget.level, 1.9, dt)
    // The skier takes the first edge while the wider chase view settles.
    const intro = 1 - smooth(0, 0.46, launch)
    skier.pose(run, time, intro)
    spray(run, dt, time, intro, canvas.height)
    const { powder, cliffs, ice, slush, wind } = chase.update(
      camera,
      run,
      dt,
      launch,
    )
    sky.follow(
      camera,
      0.24 * Math.sin(run.d * 0.0015) + 0.2 * Math.sin(run.x * 0.002),
    )
    const squall = smooth(0.04, 0.96, powder + 0.63 * wind + 0.32 * ice)
    sky.climate.value.set(ice, slush, wind)
    sky.squall.value = squall
    fog.color.copy(clear).lerp(storm, squall)
    fog.near = 36 - 17 * squall + 11 * slush
    fog.far =
      mix(
        compact ? 127 : 164,
        compact ? 79 : 96,
        powder + 0.46 * wind + 0.26 * ice,
      ) *
      (1 - 0.064 * detail)
    light.intensity =
      3.15 +
      warmth * 0.22 -
      2.31 * squall -
      0.26 * cliffs +
      0.32 * slush -
      0.3 * ice
    bounce.intensity = 0.85 + 0.17 * squall + 0.12 * slush
    sky.time.value = time
    world.update(
      run.x,
      run.d,
      run.y,
      time,
      camera,
      fog.far,
      (compact ? 29 : 43) - detail * 3.6,
    )
    renderer.render(scene, camera)
    if (mode === 'playing') {
      if (audio?.context.state === 'running') audio.update(run, world.near)
      hud(run)
    }
  }

  function loop(now: number) {
    const dt = previous ? Math.min((now - previous) / 1000, 0.09) : 1 / 60
    previous = now
    frameId = requestAnimationFrame(loop)
    if (mode === 'paused' || document.hidden) return
    time += dt
    if (mode === 'playing') {
      if (!run.fall && !run.airborne && budget.sample(dt)) resize()
      launch += dt
      // Consume the whole display frame to avoid duplicate poses on high
      // refresh displays. Keep individual contact steps below 1/120 s.
      const steps = Math.ceil(dt * 120)
      for (let i = 0; i < steps; i++) run.step(dt / steps, input, world.near)
    }
    draw(dt)
  }
  await programs
  if (!signal.aborted) {
    draw(0)
    frameId = requestAnimationFrame(loop)
  }
  return {
    input,
    get spot() {
      return { x: run.x, d: run.d }
    },
    get airborne() {
      return run.airborne
    },
    audio(enabled: boolean) {
      if (!enabled || mode !== 'playing') {
        void audio?.context.suspend()
        return
      }
      const output = openAudio()
      if (output) {
        audio ??= sound(output)
        void output.resume()
      }
    },
    mode(next: Mode, reset = false) {
      mode = next
      previous = 0
      Object.assign(input, controls())
      if (mode === 'ready' || reset) {
        run = new Run(slope, start)
        chase = new ChaseCamera(run)
        launch = 0
      }
    },

    dispose() {
      cancelAnimationFrame(frameId)
      world.dispose()
      void context?.close()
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
