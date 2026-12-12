import { sound } from './sound'
import { effects } from './effects'
import * as T from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { mix, smooth, height, trail } from './mountain'
import { Run, controls, damp } from './physics'
import { athlete } from './skier'
import { horizon, noiseMap } from './sky'
import { createTerrain } from './terrain'

export type Mode = 'ready' | 'playing' | 'paused'

export async function loadGame(
  canvas: HTMLCanvasElement,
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
  const fog = new T.Fog(0xcce1f6, 36, 164)
  scene.fog = fog
  const light = new T.DirectionalLight(0xffe0b1, 3.1)
  light.position.set(46, 24, -16)
  light.castShadow = true
  light.shadow.mapSize.setScalar(compact ? 1024 : 2048)
  Object.assign(light.shadow.camera, {
    left: -28,
    right: 28,
    bottom: -25,
    top: 25,
    near: 0.1,
    far: 125,
  })
  light.shadow.camera.updateProjectionMatrix()
  light.shadow.normalBias = 0.025
  light.shadow.bias = -0.00016
  scene.add(light, new T.HemisphereLight(0x98c7ff, 0xd9e2ff, 1.81))
  const bounce = new T.DirectionalLight(0xfff3f2, 0.69)
  bounce.position.set(-2, 2, 4)
  scene.add(bounce)
  const grain = noiseMap()
  const sky = horizon(grain)
  const skier = athlete(models)
  const spray = effects(scene)
  const world = createTerrain(scene, models, grain)
  scene.add(sky.vista, skier.root)
  let run = new Run()
  let audio: ReturnType<typeof sound> | undefined
  let mode: Mode = 'ready'
  const input = controls()
  let intro = 1,
    heading = 0,
    pitch = 0.34,
    time = 0,
    previous = 0,
    frameId = 0,
    elapsed = 0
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
    spray(run, dt, time, intro, input.brake, canvas.height)
    heading = damp(heading, run.yaw * 0.77, 5.3, dt)
    const behind = mix(5.2 + 0.38 * speed, portrait ? 5.35 : 4.48, intro)
    const camX = -Math.sin(heading) * behind
    const camZ = Math.cos(heading) * behind
    world.update(run.x, run.d, run.y, time, camX, camZ, compact)
    const base = height(run.x + camX, run.d - camZ) - run.y
    const rise = mix(
      2.63 + camZ * 0.29 - speed * 0.34 - 0.22 * run.tuck,
      portrait ? 2.31 : 2.15,
      intro,
    )
    const level = Math.max(base + mix(1.26, 0.54, intro), rise)
    const targetPitch = Math.atan((level - 0.88) / behind) - 0.15
    pitch = damp(pitch, targetPitch, 6.8, dt)
    camera.fov = mix(
      57 + speed * 17 + (portrait ? 8 : 0),
      portrait ? 61 : 48,
      intro,
    )
    camera.position.set(camX, level, camZ)
    camera.rotation.set(
      -mix(pitch, portrait ? 0.14 : 0.155, intro),
      -heading + (portrait ? 0.018 : 0.21) * intro,
      -run.turn * 0.045,
      'YXZ',
    )
    camera.updateProjectionMatrix()
    sky.vista.position.copy(camera.position)
    const { powder, cliffs } = trail(run.x, run.d)
    sky.vista.rotation.y =
      0.24 * Math.sin(run.d * 0.0015) + 0.2 * Math.sin(run.x * 0.002)
    fog.far = (compact ? 127 : 164) - 42 * powder
    light.intensity = 3.1 - 0.84 * powder + 0.25 * cliffs
    bounce.intensity = 0.69 + 0.19 * powder
    sky.time.value = time
    renderer.render(scene, camera)
    if (mode === 'playing') {
      if (audio?.context.state === 'running') audio.update(run, input.brake)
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
      elapsed += dt
      while (elapsed >= 1 / 120) {
        run.step(1 / 120, input, world.near)
        elapsed -= 1 / 120
      }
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
        run = new Run()
        elapsed = 0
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
