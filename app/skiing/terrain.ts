import * as T from 'three'
import {
  height,
  scatter,
  trail,
  smooth,
  SLOPE,
  TILE,
  type Prop,
} from './mountain'
import { snowMaterial } from './sky'

const indices: number[] = []
const side = TILE + 1
for (let j = 0; j < TILE; j++)
  for (let i = 0; i < TILE; i++) {
    const a = i + j * side,
      b = a + side
    indices.push(a, a + 1, b, b, a + 1, b + 1)
  }

function tile(x: number, d: number, material: T.Material) {
  const geometry = new T.BufferGeometry()
  const pos: number[] = [],
    norm: number[] = [],
    uv: number[] = [],
    colors: number[] = []
  const values: number[] = []
  for (let j = -1; j <= side; j++)
    for (let i = -1; i <= side; i++) values.push(height(x + i, d + j))
  for (let j = 0; j < side; j++)
    for (let i = 0; i < side; i++) {
      const k = (j + 1) * (side + 2) + i + 1
      // Shared one-cell borders give exactly matching normals on adjacent tiles.
      const dx = (values[k + 1] - values[k - 1]) / 2,
        dz = (values[k + side + 2] - values[k - side - 2]) / 2
      const l = Math.hypot(dx, 1, dz)
      pos.push(i, values[k] + d * SLOPE, -j)
      norm.push(-dx / l, 1 / l, dz / l)
      uv.push((x % 4096) + i, (d % 4096) + j)
      colors.push(smooth(0.83, 1.44, l - 1 / l), trail(x + i, d + j).groomed, 0)
    }
  geometry.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  geometry.setAttribute('normal', new T.Float32BufferAttribute(norm, 3))
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geometry.setIndex(indices)
  const mesh = new T.Mesh(geometry, material)
  mesh.receiveShadow = true
  return mesh
}

export function createTerrain(
  scene: T.Scene,
  models: T.Group,
  grain: T.Texture,
) {
  const snow = snowMaterial(grain)
  const tiles = new Map<
    string,
    { mesh: T.Mesh; props: Prop[]; x: number; d: number }
  >()
  const instances = new Map<string, T.InstancedMesh>()
  const near: Prop[] = []
  const matrix = new T.Object3D()
  const wires = new T.Mesh(
    new T.CylinderGeometry(0.035, 0.035, 650, 5),
    new T.MeshBasicMaterial({ color: 0x243349 }),
  )
  wires.rotation.z = Math.PI / 2
  const pylon = new T.Mesh(
    new T.CylinderGeometry(0.34, 0.49, 1, 10).translate(0, 0.48, 0),
    new T.MeshLambertMaterial({ color: 0x40516a }),
  )
  const second = wires.clone()
  scene.add(wires, second)

  function put(
    name: string,
    x: number,
    y: number,
    z: number,
    yaw = 0,
    s = 1,
    h = s,
  ) {
    let batch = instances.get(name)
    if (!batch) {
      const model =
        name === 'Pylon' ? pylon : (models.getObjectByName(name) as T.Mesh)
      batch = new T.InstancedMesh(
        model.geometry,
        model.material,
        name.endsWith('Far') ? 2100 : 400,
      )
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
    matrix.rotation.set(0, yaw, 0)
    matrix.scale.set(s, h, s)
    matrix.updateMatrix()
    batch.setMatrixAt(batch.count++, matrix.matrix)
  }

  let oldX = Infinity,
    oldD = Infinity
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
      const visible = new Set<string>()
      for (let j = -4; j <= 6; j++)
        for (let i = -6; i <= 6; i++) {
          if (i * i + j * j > 43) continue
          const key = tx + i + ',' + (td + j)
          const X = (tx + i) * TILE,
            D = (td + j) * TILE
          visible.add(key)
          let item = tiles.get(key)
          if (!item) {
            const mesh = tile(X, D, snow)
            scene.add(mesh)
            item = { x: X, d: D, mesh, props: scatter(tx + i, td + j) }
            tiles.set(key, item)
          }
          if (Math.abs(i) <= 2 && Math.abs(j) <= 2) near.push(...item.props)
        }
      tiles.forEach((item, key) => {
        if (!visible.has(key)) {
          item.mesh.geometry.dispose()
          scene.remove(item.mesh)
          tiles.delete(key)
        }
      })
    }
    const radius = (compact ? 129 : 166) - 41 * trail(x, d).powder
    const detail = compact ? 26 : 41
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
        const tree = p.model === 'Fir' || p.model === 'Pine'
        // Don't let the canopy or a boulder occlude the follow camera.
        if ((tree || p.model === 'Granite') && distance < 75) {
          const along = (dx * camX - dd * camZ) / (camX * camX + camZ * camZ)
          if (
            along > 0 &&
            Math.hypot(dx - camX * along, dd + camZ * along) < p.scale * 1.8
          )
            continue
        }
        const model =
          tree && distance > detail * detail ? p.model + 'Far' : p.model
        put(model, dx, p.y - y, -dd, p.yaw, p.scale)
      }
    })
    // Opposing cabins move independently of the player's traversal.
    const line = 48 + Math.round((d - 48) / 1920) * 1920
    const liftY = 18 - line * SLOPE
    const z = d - line
    wires.visible = second.visible = Math.abs(z) < 205
    if (wires.visible) {
      wires.position.set(0, liftY - y, z + 3.25)
      second.position.set(0, liftY - y, z - 3.25)
      for (let i = -3; i <= 3; i++) {
        const postX = (Math.round((x - 32) / 96) + i) * 96 + 32
        const foot = height(postX, line)
        put('Tower', postX - x, liftY - y, z)
        const span = liftY - foot - 2
        if (span > 0) put('Pylon', postX - x, foot - y, z, 0, 1, span)
        for (const s of [-1, 1]) {
          const offset = (time * 4.1 * s + s * 9 - x) % 62
          put('Gondola', i * 62 + offset, liftY - y, z + s * 3.25)
        }
      }
    }
    instances.forEach((batch) => {
      batch.visible = batch.count > 0
      batch.instanceMatrix.needsUpdate = true
    })
  }
  return { update, near }
}
