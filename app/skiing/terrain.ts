import * as T from 'three'
import {
  type Mountain,
  isTree,
  smooth,
  SLOPE,
  TILE,
  type Prop,
} from './mountain'
import { snowMaterial } from './sky'

const side = TILE + 1
function tile(
  x: number,
  d: number,
  material: T.Material,
  props: Prop[],
  mountain: Mountain,
) {
  const { height, snow, trail, steepRow } = mountain
  const geometry = new T.BufferGeometry()
  // Resolve the near-vertical faces more finely in the downhill direction.
  const resolution = steepRow(d) && d % 160 >= 32 && d % 160 < 128 ? 3 : 1
  const rows = TILE * resolution + 1
  const count = rows * side
  const pos = new Float32Array(count * 3),
    norm = new Float32Array(count * 3)
  const snowpack = new Float32Array(count * 3),
    uv = new Float32Array(count * 2),
    color = new Float32Array(count * 3)
  const indices = new Uint16Array((rows - 1) * TILE * 6)
  const values = new Float64Array((rows + 2) * (side + 2))
  let offset = 0
  for (let j = -1; j <= rows; j++)
    for (let i = -1; i <= side; i++) {
      const X = x + i,
        D = d + j / resolution
      const surface = trail(X, D)
      values[offset++] = height(X, D, surface)
      if (i < 0 || i >= side || j < 0 || j >= rows) continue
      const pack = snow(X, D, surface)
      const k = (i + j * side) * 3
      color[k + 1] = pack.groomed
      snowpack[k] = pack.depth
      snowpack[k + 1] = pack.tracked
      snowpack[k + 2] = pack.across
    }
  offset = 0
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < side; i++) {
      const k = (j + 1) * (side + 2) + i + 1
      const a = i + j * side,
        b = a + side
      const dx = (values[k + 1] - values[k - 1]) / 2
      const dz =
        (values[k + side + 2] - values[k - side - 2]) * 0.5 * resolution
      const l = Math.hypot(dx, 1, dz)
      const v = j / resolution
      pos.set([i, values[k] + d * SLOPE, -v], a * 3)
      norm.set([-dx / l, 1 / l, dz / l], a * 3)
      uv.set([(x % 4096) + i, (d % 4096) + v], a * 2)
      color[3 * a] = smooth(1.22, 2.26, l - 1 / l)
      if (j < rows - 1 && i < TILE) {
        indices.set([a, a + 1, b, b, a + 1, b + 1], offset)
        offset += 6
      }
    }
  // Soft blue contact occlusion under the canopy and at rock bases.
  for (const p of props) {
    if (!p.radius) continue
    const ix = p.x - x,
      jx = p.d - d
    const r = Math.min(2.5, 0.9 + p.scale * 1.46)
    for (
      let j = Math.max(0, Math.ceil((jx - r) * resolution));
      j < rows && j <= (jx + r) * resolution;
      j++
    )
      for (
        let i = Math.max(0, Math.ceil(ix - r));
        i < side && i <= ix + r;
        i++
      ) {
        const k = (i + j * side) * 3 + 2
        color[k] = Math.max(
          color[k],
          1 - smooth(0, r, Math.hypot(i - ix, j / resolution - jx)),
        )
      }
  }
  geometry.setAttribute('position', new T.BufferAttribute(pos, 3))
  geometry.setAttribute('normal', new T.BufferAttribute(norm, 3))
  geometry.setAttribute('color', new T.BufferAttribute(color, 3))
  geometry.setAttribute('snowpack', new T.BufferAttribute(snowpack, 3))
  geometry.setAttribute('uv', new T.BufferAttribute(uv, 2))
  geometry.setIndex(new T.BufferAttribute(indices, 1))
  const mesh = new T.Mesh(geometry, material)
  mesh.receiveShadow = true
  return mesh
}

export function createTerrain(
  scene: T.Scene,
  models: T.Group,
  grain: T.Texture,
  mountain: Mountain,
) {
  const { height, lift, trail, scatter } = mountain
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
  const second = wires.clone()
  scene.add(wires, second)

  // Cross-fade silhouettes with complementary screen-space masks, keeping
  // opaque depth testing and continuous shadows as the camera passes a tree.
  function scenery(name: string) {
    const source = (models.getObjectByName(name) as T.Mesh)
      .material as T.MeshStandardMaterial
    const material = source.clone()
    if (material.map) {
      material.transparent = false
      material.depthWrite = true
      material.alphaTest = 0.37
      material.alphaToCoverage = true
    }
    material.customProgramCacheKey = () => name
    material.onBeforeCompile = (shader) => {
      shader.vertexShader =
        'attribute float coverage; varying float vCoverage;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvCoverage=coverage;',
        )
      shader.fragmentShader =
        'varying float vCoverage;\n' +
        shader.fragmentShader.replace(
          '#include <clipping_planes_fragment>',
          `
        #include <clipping_planes_fragment>
        if(abs(vCoverage)<1.){
          float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
          if(vCoverage<0.?grain<1.+vCoverage:grain>=vCoverage)discard;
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
    granite = scenery('Granite')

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
    let batch = instances.get(name)
    if (!batch) {
      const model =
        name === 'Pylon' ? pylon : (models.getObjectByName(name) as T.Mesh)
      batch = new T.InstancedMesh(
        model.geometry,
        coverage === undefined
          ? model.material
          : name === 'Granite' || name === 'Buttress'
            ? granite
            : model.material instanceof T.MeshStandardMaterial &&
                model.material.map
              ? foliage
              : birch,
        name.endsWith('Far') ? 2100 : 400,
      )
      if (coverage !== undefined) {
        batch.geometry.setAttribute(
          'coverage',
          new T.InstancedBufferAttribute(
            new Float32Array(batch.instanceMatrix.count),
            1,
          ),
        )
      }
      batch.count = 0
      batch.castShadow = !name.endsWith('Far')
      batch.receiveShadow = batch.castShadow
      batch.frustumCulled = false
      batch.instanceMatrix.setUsage(T.DynamicDrawUsage)
      instances.set(name, batch)
      scene.add(batch)
    }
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

  let oldX = Infinity,
    oldD = Infinity
  const pending: { x: number; d: number; key: string }[] = []
  function build(tx: number, td: number, key: string) {
    const x = tx * TILE,
      d = td * TILE
    const props = scatter(tx, td)
    const mesh = tile(x, d, snow, props, mountain)
    scene.add(mesh)
    tiles.set(key, { mesh, x, d, props })
  }
  function update(
    x: number,
    d: number,
    y: number,
    time: number,
    camX: number,
    camZ: number,
    compact: boolean,
  ) {
    const tx = Math.floor(x / TILE),
      td = Math.floor(d / TILE)
    if (tx !== oldX || td !== oldD) {
      oldX = tx
      oldD = td
      near.length = 0
      pending.length = 0
      const visible = new Set<string>()
      const cold = !tiles.has(tx + ',' + td)
      for (let j = -4; j <= 6; j++)
        for (let i = -6; i <= 6; i++) {
          if (i * i + j * j > 43) continue
          const a = tx + i,
            b = td + j,
            key = a + ',' + b
          visible.add(key)
          const close = Math.abs(i) <= 2 && Math.abs(j) <= 2
          if (!tiles.has(key)) {
            if (cold || close) build(a, b, key)
            else pending.push({ x: a, d: b, key })
          }
          if (close) near.push(...tiles.get(key)!.props)
        }
      tiles.forEach((item, key) => {
        if (!visible.has(key)) {
          item.mesh.geometry.dispose()
          scene.remove(item.mesh)
          tiles.delete(key)
        }
      })
    }
    // Avoid building an entire row of new terrain on one display frame.
    const job = pending.pop()
    if (job) build(job.x, job.d, job.key)
    const radius = (compact ? 129 : 166) - 41 * trail(x, d).powder
    const detail = compact ? 39 : 65
    instances.forEach((batch) => (batch.count = 0))
    tiles.forEach((item) => {
      const X = item.x - x,
        D = item.d - d
      item.mesh.visible = Math.hypot(X + 16, D + 16) < radius + 36
      if (!item.mesh.visible) return
      item.mesh.position.set(X, -item.d * SLOPE - y, -D)
      for (const p of item.props) {
        const dx = p.x - x,
          dd = p.d - d
        const distance = dx * dx + dd * dd
        if (distance > radius * radius || p.model === 'Tower') continue
        if (distance > detail * detail && dx * camX - dd * camZ > 120) continue
        const tree = isTree(p.model)
        const rock = p.model === 'Granite' || p.model === 'Buttress'
        const h = p.scale * (p.stretch ?? 1)
        let alpha = 1
        const board = p.model === 'CliffWarning' || p.model.endsWith('Gate')
        if ((tree || rock || board) && distance < 140) {
          const along = (dx * camX - dd * camZ) / (camX * camX + camZ * camZ)
          const lateral = Math.hypot(dx - camX * along, dd + camZ * along)
          const width = p.scale * (tree || board ? 1.63 : 1.04)
          alpha =
            1 -
            smooth(-0.08, 0.22, along) *
              (1 - smooth(width * 0.76, width * 1.19, lateral))
        }
        if (tree) {
          const lod = smooth(detail - 12, detail + 6, Math.sqrt(distance))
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
      batch.visible = batch.count > 0
      if (batch.visible) {
        batch.instanceMatrix.needsUpdate = true
        const coverage = batch.geometry.getAttribute('coverage')
        if (coverage) coverage.needsUpdate = true
      }
    })
  }
  return { update, near }
}
