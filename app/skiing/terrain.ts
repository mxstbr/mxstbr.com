import * as T from 'three'
import {
  type Mountain,
  isTree,
  smooth,
  SLOPE,
  TILE,
  type Prop,
} from './mountain'
import type { Encounter } from './excursion'
import { snowMaterial } from './sky'

import { buildSurface, type TileJob, type Surface } from './surface'

function tile(data: Surface, material: T.Material) {
  const { pos, norm, color, uv, snowpack, indices, min, max } = data
  const geometry = new T.BufferGeometry()
  geometry.boundingSphere = new T.Sphere(
    new T.Vector3(TILE / 2, (min + max) / 2, -TILE / 2),
    Math.hypot(TILE / Math.SQRT2, (max - min) / 2),
  )
  geometry.setAttribute('position', new T.BufferAttribute(pos, 3))
  geometry.setAttribute('normal', new T.BufferAttribute(norm, 3))
  geometry.setAttribute('color', new T.BufferAttribute(color, 3))
  geometry.setAttribute('snowpack', new T.BufferAttribute(snowpack, 4))
  geometry.setAttribute('uv', new T.BufferAttribute(uv, 2))
  geometry.setAttribute(
    'conditions',
    new T.BufferAttribute(data.conditions, 4, true),
  )
  geometry.setAttribute(
    'raceLine',
    new T.BufferAttribute(data.race ?? new Uint8Array(pos.length), 3),
  )
  geometry.setIndex(new T.BufferAttribute(indices, 1))
  const mesh = new T.Mesh(geometry, material)
  mesh.receiveShadow = true
  return mesh
}

export function createTerrain(
  scene: T.Object3D,
  models: T.Group,
  grain: T.Texture,
  mountain: Mountain,
  antialias: boolean,
) {
  const { height, lift, seed } = mountain
  const view = new T.Frustum()
  const projection = new T.Matrix4()
  const chaseDepth = { value: 5.7 }
  const bounds = new T.Sphere()
  const snow = snowMaterial(grain)
  const tiles = new Map<
    string,
    { mesh: T.Mesh; props: Prop[]; x: number; d: number }
  >()
  const instances = new Map<string, T.InstancedMesh>()
  const near: Prop[] = []
  const matrix = new T.Object3D()
  const wires = new T.Mesh(
    new T.CylinderGeometry(0.035, 0.035, 480, 5),
    new T.MeshBasicMaterial({ color: 0x243349 }),
  )
  wires.rotation.z = Math.PI / 2
  const pylon = new T.Mesh(
    new T.CylinderGeometry(0.34, 0.49, 1, 10).translate(0, 0.48, 0),
    new T.MeshLambertMaterial({ color: 0x40516a }),
  )
  // Use the same two-sided shadow program as the rest of the lift.
  pylon.material.shadowSide = T.DoubleSide
  const second = wires.clone()
  scene.add(wires, second)

  // Cross-fade silhouettes with complementary screen-space masks, keeping
  // opaque depth testing and continuous shadows as the camera passes a tree.
  function scenery(name: string) {
    const source = (models.getObjectByName(name) as T.Mesh)
      .material as T.MeshStandardMaterial
    const material = source.clone()
    material.alphaToCoverage = antialias
    if (material.map) {
      material.transparent = false
      material.depthWrite = true
      material.alphaTest = 0.37
    }
    material.customProgramCacheKey = () => name
    material.onBeforeCompile = (shader) => {
      shader.uniforms.chaseDepth = chaseDepth
      shader.vertexShader =
        'attribute float coverage; varying float vCoverage;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvCoverage=coverage;',
        )
      shader.fragmentShader =
        'uniform float chaseDepth; varying float vCoverage;\n' +
        shader.fragmentShader.replace(
          '#include <alphatest_fragment>',
          `
        #include <alphatest_fragment>
        float cover=vCoverage;
        // Low branches can cross the sight line well before the trunk.
        // Soften obstructions in a small cone around the chase target.
        if(vViewPosition.z<chaseDepth){
          vec2 ray=vViewPosition.xy/max(.01,vViewPosition.z)-vec2(0.,.15);
          float clear=smoothstep(.14,.38,length(ray));
          cover=min(cover,mix(clear,1.,smoothstep(chaseDepth-.55,chaseDepth,vViewPosition.z)));
        }
        if(abs(cover)<1.){
          #ifdef ALPHA_TO_COVERAGE
            if(vViewPosition.z<13.){
              diffuseColor.a*=cover;
            }else
          #endif
          {
            float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
            if(cover<0.?grain<1.+cover:grain>=cover)discard;
          }
        }
      `,
        )
      if (name === 'Granite') {
        // Keep the cracks fixed in object space as the world scrolls past.
        shader.uniforms.grain = { value: grain }
        shader.vertexShader =
          'varying vec3 rockPos;\n' +
          shader.vertexShader.replace(
            '#include <begin_vertex>',
            '#include <begin_vertex>\n rockPos=position+instanceMatrix[0].xyz*2.9;',
          )
        shader.fragmentShader =
          'uniform sampler2D grain; varying vec3 rockPos;\n' +
          shader.fragmentShader.replace(
            '#include <color_fragment>',
            `
          #include <color_fragment>
          vec2 coord=vec2(rockPos.x+.78*rockPos.z,rockPos.y+.24*rockPos.x-.14*rockPos.z);
          float grainRock=texture2D(grain,coord*vec2(.025,.092)).r;
          float bedding=texture2D(grain,coord*vec2(.086,.443)+.015*grainRock).r;
          float shale=texture2D(grain,coord*.79).r;
          float fracture=1.-smoothstep(.012,.09,abs(.54-grainRock+.18*(shale-.5)));
          float bare=1.-smoothstep(.29,.63,diffuseColor.g);
          vec3 granite=diffuseColor.rgb*(.41+.61*bedding+.54*shale+.38*grainRock-.38*fracture);
          float frost=smoothstep(.63,.87,.49*grainRock+.35*bedding+.22*shale);
          diffuseColor.rgb=mix(diffuseColor.rgb*(.96+.08*shale),mix(granite,vec3(.61,.73,.81),.46*frost),bare);
          `,
          )
      }
    }
    return material
  }
  const foliage = scenery('Pine'),
    birch = scenery('Birch'),
    granite = scenery('Granite'),
    serac = scenery('Serac')

  function batchFor(name: string, masked: boolean) {
    let batch = instances.get(name)
    if (!batch) {
      const model =
        name === 'Pylon' ? pylon : (models.getObjectByName(name) as T.Mesh)
      batch = new T.InstancedMesh(
        model.geometry,
        !masked
          ? model.material
          : name === 'Serac'
            ? serac
            : name === 'Granite' || name === 'Buttress'
              ? granite
              : model.material instanceof T.MeshStandardMaterial &&
                  model.material.map
                ? foliage
                : birch,
        name.endsWith('Far') ? 768 : 240,
      )
      if (masked) {
        batch.geometry.setAttribute(
          'coverage',
          new T.InstancedBufferAttribute(
            new Float32Array(batch.instanceMatrix.count),
            1,
          ).setUsage(T.DynamicDrawUsage),
        )
      }
      batch.count = 0
      batch.visible = false
      batch.castShadow = !name.endsWith('Far')
      batch.receiveShadow = batch.castShadow
      batch.frustumCulled = false
      batch.instanceMatrix.setUsage(T.DynamicDrawUsage)
      instances.set(name, batch)
      scene.add(batch)
    }
    return batch
  }

  // Include each distinct material in the initial shader compilation.
  // A new biome can then reuse the programs for its trees, lift and flags.
  for (const name of ['Pine', 'Birch', 'Granite', 'Serac']) batchFor(name, true)
  for (const name of ['Start', 'Pylon', 'Gondola', 'Tower'])
    batchFor(name, false)

  function put(
    name: string,
    x: number,
    y: number,
    z: number,
    yaw = 0,
    s = 1,
    h = s,
    coverage?: number,
  ) {
    const batch = batchFor(name, coverage !== undefined)
    if (batch.count >= batch.instanceMatrix.count) return
    matrix.position.set(x, y, z)
    matrix.scale.set(s, h, s)
    if (isTree(name) || name.endsWith('Far')) {
      matrix.rotation.set(
        0.035 * Math.sin(yaw * 5),
        yaw,
        0.048 * Math.sin(yaw * 7.2),
        'YXZ',
      )
      matrix.scale.z *= 0.92 + 0.18 * Math.cos(yaw * 4.1)
    } else matrix.rotation.set(0, yaw, 0)
    matrix.updateMatrix()
    if (coverage !== undefined)
      batch.geometry.getAttribute('coverage').setX(batch.count, coverage)
    batch.setMatrixAt(batch.count++, matrix.matrix)
  }

  let lastEvent: Encounter | undefined
  let oldX = Infinity,
    oldD = Infinity
  const pending: (TileJob & { priority: number })[] = []
  const wanted = new Set<string>()
  const busy = new Set<string>()
  let worker: Worker | undefined

  function install(key: string, data: Surface) {
    const { tx, td, props } = data
    const mesh = tile(data, snow)
    scene.add(mesh)
    tiles.set(key, { mesh, props, x: tx * TILE, d: td * TILE })
  }

  // Bound the queue so a restart or a sharp traverse can reprioritize
  // the next batch. Never use a stale result to replace a live tile.
  function dispatch() {
    while (worker && pending.length && busy.size < 3) {
      const job = pending.pop()!
      busy.add(job.tx + ',' + job.td)
      worker.postMessage(job)
    }
  }
  function dispose() {
    worker?.terminate()
    worker = undefined
    busy.clear()
  }
  if (typeof Worker !== 'undefined') {
    try {
      worker = new Worker(new URL('./terrain-worker.ts', import.meta.url))
      worker.onmessage = ({ data }: MessageEvent<Surface>) => {
        const key = data.tx + ',' + data.td
        busy.delete(key)
        if (wanted.has(key) && !tiles.has(key)) install(key, data)
        dispatch()
      }
      worker.onerror = (event) => {
        event.preventDefault()
        dispose()
        oldX = Infinity
      }
    } catch {
      // Restrictive browser policies may block workers. Stream locally.
      dispose()
    }
  }
  function update(
    x: number,
    d: number,
    y: number,
    time: number,
    camera: T.PerspectiveCamera,
    far: number,
    detail: number,
    event?: Encounter,
  ) {
    const tx = Math.floor(x / TILE),
      td = Math.floor(d / TILE)
    const { x: camX, z: camZ } = camera.position
    const eye = camera.matrixWorldInverse.elements
    // View-space depth at the far side of the skier's torso.
    chaseDepth.value = -eye[14] - 0.85 * eye[6] + 0.29
    view.setFromProjectionMatrix(
      projection.multiplyMatrices(
        camera.projectionMatrix,
        camera.matrixWorldInverse,
      ),
    )
    const radius = far + 8
    if (tx !== oldX || td !== oldD || event !== lastEvent) {
      lastEvent = event
      oldX = tx
      oldD = td
      near.length = 0
      pending.length = 0
      wanted.clear()
      const cold = !tiles.has(tx + ',' + td)
      for (let j = -4; j <= 6; j++)
        for (let i = -6; i <= 6; i++) {
          const distance = i * i + j * j
          if (distance > 43) continue
          const a = tx + i,
            b = td + j,
            key = a + ',' + b
          wanted.add(key)
          const close = Math.abs(i) <= 2 && Math.abs(j) <= 2
          if (!tiles.has(key)) {
            // Build only the collision neighborhood and the visible first
            // frame on this thread. Further rings have a long head start.
            const dx = (a + 0.5) * TILE - x,
              dd = (b + 0.5) * TILE - d
            bounds.center.set(dx, -dd * SLOPE, -dd)
            bounds.radius = 39
            if (
              close ||
              (cold &&
                dx * dx + dd * dd < (radius + 35) ** 2 &&
                view.intersectsSphere(bounds))
            ) {
              install(key, buildSurface(mountain, a, b))
            } else if (!busy.has(key)) {
              pending.push({ tx: a, td: b, seed, priority: distance - j * 1.8 })
            }
          }
          if (close)
            for (const p of tiles.get(key)!.props) {
              if (!event?.clears(p)) near.push(p)
            }
        }
      tiles.forEach((item, key) => {
        if (!wanted.has(key)) {
          item.mesh.geometry.dispose()
          scene.remove(item.mesh)
          tiles.delete(key)
        }
      })
      pending.sort((a, b) => b.priority - a.priority)
      dispatch()
    }
    if (!worker && pending.length) {
      const { tx, td } = pending.pop()!
      install(tx + ',' + td, buildSurface(mountain, tx, td))
    }
    instances.forEach((batch) => (batch.count = 0))
    tiles.forEach((item) => {
      const X = item.x - x,
        D = item.d - d
      item.mesh.visible = (X + 16) ** 2 + (D + 16) ** 2 < (radius + 36) ** 2
      if (!item.mesh.visible) return
      item.mesh.position.set(X, -item.d * SLOPE - y, -D)
      for (const p of item.props) {
        const dx = p.x - x,
          dd = p.d - d
        const distance = dx * dx + dd * dd
        if (
          distance > radius * radius ||
          p.model === 'Tower' ||
          event?.clears(p)
        )
          continue
        const tree = isTree(p.model)
        const rock =
          p.model === 'Granite' || p.model === 'Buttress' || p.model === 'Serac'
        const h = p.scale * (p.stretch ?? 1)
        // An InstancedMesh otherwise draws its entire forest, even behind
        // the camera. Include the canopy and leave room for shadows cast
        // onto the foreground by trunks just outside the frame.
        bounds.center.set(dx, p.y - y + (tree ? 5 * h : 0), -dd)
        bounds.radius = tree
          ? 6.85 * Math.max(p.scale, h)
          : rock
            ? (p.model === 'Buttress' ? 3.25 : 2) * Math.max(p.scale, h)
            : p.model === 'Start' || p.model === 'Finish'
              ? 11
              : 4
        if (distance > 19 ** 2 && !view.intersectsSphere(bounds)) continue
        let alpha = 1
        const board = p.model === 'CliffWarning' || p.model.endsWith('Gate')
        if ((tree || rock || board) && distance < 140) {
          const along = (dx * camX - dd * camZ) / (camX * camX + camZ * camZ)
          const lateral = Math.hypot(dx - camX * along, dd + camZ * along)
          const width = p.scale * (tree || board ? 1.95 : 1.24)
          alpha =
            1 -
            smooth(tree ? -0.26 : -0.08 - 0.16 * p.radius, 0.125, along) *
              (1 - smooth(width * 0.76, width * 1.19, lateral))
        }
        if (tree) {
          const lod = smooth(detail - 8, detail + 5, Math.sqrt(distance))
          if (lod > 0)
            put(p.model + 'Far', dx, p.y - y, -dd, p.yaw, p.scale, h, -lod)
          alpha *= 1 - lod
          if (lod === 1) continue
        }
        put(
          p.model,
          dx,
          p.y - y,
          -dd,
          p.yaw,
          p.scale,
          h,
          tree || rock || board ? alpha : undefined,
        )
      }
    })
    const line = lift(x, d)
    wires.visible = second.visible = !!line && Math.abs(line.d - d) < 180
    if (line && wires.visible) {
      const z = d - line.d
      const liftY = line.y - y
      wires.position.set(line.x - x, liftY, z + 3.25)
      second.position.set(line.x - x, liftY, z - 3.25)
      for (let i = -240; i <= 240; i += 96) {
        const postX = line.x + i
        const foot = height(postX, line.d)
        put('Tower', postX - x, liftY, z)
        const span = line.y - foot - 2
        if (span > 0) put('Pylon', postX - x, foot - y, z, 0, 1, span)
      }
      for (let i = 0; i < 16; i++) {
        const phase = (time * 4.1 + i * 60) % 960
        const sign = phase < 480 ? 1 : -1
        put(
          'Gondola',
          line.x - x + 240 - Math.abs(phase - 480),
          liftY,
          z + sign * 3.25,
        )
      }
    }
    instances.forEach((batch) => {
      // The renderer builds shadow programs on the first visible pass.
      // Submit empty batches just on that frame to warm them without
      // drawing any lift towers or race flags at the summit.
      batch.visible = batch.count > 0 || time === 0
      if (batch.count > 0) {
        batch.instanceMatrix.clearUpdateRanges()
        batch.instanceMatrix.addUpdateRange(0, batch.count * 16)
        batch.instanceMatrix.needsUpdate = true
        const coverage = batch.geometry.getAttribute('coverage')
        if (coverage instanceof T.InstancedBufferAttribute) {
          coverage.clearUpdateRanges()
          coverage.addUpdateRange(0, batch.count)
          coverage.needsUpdate = true
        }
      }
    })
  }
  return { update, near, dispose }
}
