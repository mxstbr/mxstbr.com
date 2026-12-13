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
import { sights } from './sights'
import type { Stamp, Entry } from './discoveries'
import type { Encounter } from './excursion'

export type Mode = 'ready' | 'playing' | 'paused' | 'visiting'

export async function loadGame(
  canvas: HTMLCanvasElement,
  seed: number,
  hud: (run: Run, encounter?: Encounter) => void,
  signal: AbortSignal,
  prepareAudio = false,
  start?: DropIn,
  first?: Stamp,
  stamp?: (entry: Entry) => void,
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
  const fill = new T.HemisphereLight(
    tint(0x98c7ff, 0x97a7e6),
    tint(0xd9e2ff, 0xfbdaf0),
    1.81,
  )
  scene.add(light, fill)
  const daylight = fill.color.clone(),
    moonlight = new T.Color(0x668eea)
  const dusk = new T.Color(0x455d89)
  const bounce = new T.DirectionalLight(0xfff3f2, 0.85)
  bounce.position.set(-2 * side, 2, 4)
  scene.add(bounce)
  const grain = noiseMap(slope)
  const sky = horizon(grain, slope, sun)
  const skier = athlete(models)
  const field = new T.Group()
  const spray = effects(field, slope, grain)
  const world = createTerrain(
    field,
    models,
    grain,
    slope,
    !!renderer.getContextAttributes()?.antialias,
  )
  field.add(skier.root)
  scene.add(sky.vista, field)
  const tour = sights(scene, camera, models, slope, signal, first, stamp)
  let cue = false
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
  function twilight() {
    const night = tour.night
    sky.night.value = night
    sky.curtains.value = tour.current?.id === 'aurora' ? 1 : 0
    fog.color.lerp(dusk, night)
    fill.color.copy(daylight).lerp(moonlight, night)
    fill.intensity = 1.81 - night * 1.08
    light.intensity *= 1 - 0.87 * night
    bounce.intensity *= 1 - 0.42 * night
  }
  function draw(dt: number) {
    if (field.visible === (mode === 'visiting')) {
      field.visible = mode !== 'visiting'
      const bounds = field.visible ? 40 : 8
      if (field.visible) light.position.copy(sun).multiplyScalar(61)
      else light.position.set(-0.61, 0.83, 0.58).normalize().multiplyScalar(61)
      Object.assign(light.shadow.camera, {
        left: -bounds,
        right: bounds,
        bottom: -0.85 * bounds,
        top: 0.85 * bounds,
      })
      light.shadow.camera.updateProjectionMatrix()
      light.shadow.normalBias = field.visible ? 0.034 : 0.007
    }
    if (!field.visible) {
      tour.frame(run, dt, canvas.height)
      sky.follow(camera, 0)
      sky.squall.value = 0
      sky.climate.value.set(0, 0, 0)
      fog.near = 14
      fog.far = 49
      fog.color.copy(clear)
      light.intensity = 2.38
      bounce.intensity = 1.04
      twilight()
      if (tour.current?.id === 'orbit') {
        light.intensity = 2.24
        bounce.intensity = 1.17
      }
      sky.time.value = time
      renderer.render(scene, camera)
      return
    }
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
    twilight()
    tour.frame(run, dt, canvas.height)
    sky.time.value = time
    world.update(
      run.x,
      run.d,
      run.y,
      time,
      camera,
      fog.far,
      (compact ? 29 : 43) - detail * 3.6,
      tour.current,
    )
    renderer.render(scene, camera)
    if (mode === 'playing') {
      if (audio?.context.state === 'running') audio.update(run, world.near, cue)
      hud(run, tour.current)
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
      cue = tour.step(dt, run, audio?.context)
    }
    draw(dt)
  }
  await programs
  if (!signal.aborted) {
    draw(0)
    void tour.load()
    frameId = requestAnimationFrame(loop)
  }
  return {
    input,
    get spot() {
      return { x: run.x, d: run.d }
    },
    get stop() {
      return tour.current?.stop
    },
    get airborne() {
      return run.airborne
    },
    audio(enabled: boolean) {
      if (!enabled || (mode !== 'playing' && mode !== 'visiting')) {
        void audio?.context.suspend()
        return
      }
      const output = openAudio()
      if (output) {
        audio ??= sound(output)
        audio.rest(mode === 'visiting')
        void output.resume()
      }
    },
    order(index: number) {
      tour.order(index, renderer, audio?.context)
    },
    mode(next: Mode, reset = false) {
      if (next === 'visiting') {
        if (mode !== 'playing' || !tour.enter(run)) return false
      } else if (mode === 'visiting') tour.leave()
      mode = next
      previous = 0
      Object.assign(input, controls())
      if (mode === 'ready' || reset) {
        run = new Run(slope, start)
        chase = new ChaseCamera(run)
        launch = 0
        tour.reset()
      }
      return true
    },

    dispose() {
      cancelAnimationFrame(frameId)
      tour.dispose()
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
