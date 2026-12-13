import * as T from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { smooth, type Mountain } from './mountain'
import type { Run } from './physics'
import type { Stamp, Entry } from './discoveries'
import { Excursion } from './excursion'
import { challenge } from './challenges'
import { visitor } from './visitors'
import { Stage, clearModels, type Motion } from './stage'
import { roadside, visit, souvenir } from './stops'
import { chime } from './chimes'

export function sights(
  scene: T.Scene,
  camera: T.PerspectiveCamera,
  alpine: T.Group,
  slope: Mountain,
  signal: AbortSignal,
  first?: Stamp,
  stamp?: (e: Entry) => void,
) {
  let trip = new Excursion(slope, first)
  let stage: Stage | undefined,
    models: T.Group | undefined,
    action: Motion | undefined
  let inside: ReturnType<typeof visit> | undefined
  let closed = false
  let retry = 0
  let hits = 0

  async function load() {
    try {
      const data = await new GLTFLoader().loadAsync('/skiing/discoveries.glb')
      if (signal.aborted || closed) {
        clearModels(data.scene)
        return
      }
      models = data.scene
      stage = new Stage(models, alpine)
      scene.add(stage.root)
    } catch (error) {
      // A failed optional download must never end the descent.
      if (!closed && !signal.aborted) {
        console.warn('Could not load skiing discoveries', error)
        retry = window.setTimeout(load, 16000)
      }
    }
  }

  function mount() {
    action = undefined
    if (!stage) return
    stage.clear()
    const e = trip.current
    if (!e) return
    action = e.stop
      ? roadside(stage, e.stop, e.sites[0], () => e.age)
      : e.playing
        ? challenge(stage, e)
        : visitor(stage, e, camera.aspect < 0.9)
  }
  return {
    load,
    get current() {
      return trip.current
    },
    get night() {
      const e = trip.current
      if (!e) return 0
      if (inside) return e.id === 'orbit' ? 1 : 0
      if (e.id !== 'moon' && e.id !== 'aurora') return 0
      return smooth(0, 1.92, e.age) * smooth(0, 2.36, e.duration - e.age)
    },
    step(dt: number, p: Run, audio?: AudioContext) {
      const before = trip.current
      const entry = trip.step(dt, p, !!stage)
      const e = trip.current
      if (before !== e) {
        hits = 0
        mount()
      }
      if (entry) {
        stamp?.(entry)
        chime(audio, entry.id)
      }
      if (e && e.hits > hits) {
        hits = e.hits
        chime(audio, e.id, hits)
        return true
      }
      return false
    },
    frame(p: Run, dt: number, height: number) {
      if (inside) inside.frame(camera, dt)
      else if (action) action(p, dt)
      else return
      stage?.flush(height)
    },
    enter(p: Run) {
      const e = trip.current
      if (!e?.stop || e.visited || !stage || p.fall || p.race) return false
      stage.clear()
      inside = visit(stage, e.stop)
      e.visited = true
      return true
    },
    leave() {
      if (!inside) return
      inside = undefined
      mount()
    },
    order(index: number, renderer: T.WebGLRenderer, audio?: AudioContext) {
      const e = trip.current
      if (!inside || !e?.stop) return
      inside.order(index)
      chime(audio, e.stop, index + 1)
      if (e.stop === 'mail' && index === 1) {
        renderer.render(scene, camera)
        souvenir(renderer.domElement, e.entry)
      }
    },
    reset() {
      inside = undefined
      trip = new Excursion(slope, first)
      mount()
    },
    dispose() {
      closed = true
      window.clearTimeout(retry)
      stage?.dispose()
      if (models) clearModels(models)
    },
  }
}
