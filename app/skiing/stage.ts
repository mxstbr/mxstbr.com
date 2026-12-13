import * as T from 'three'
import type { Run } from './physics'

export type Motion = (run: Run, dt: number) => void

// Steam, snow and glints share a single transient point buffer. All particle
// positions are analytic in time, so a long frame can't strand a puff.
const capacity = 320
const positions = () =>
  new T.BufferAttribute(new Float32Array(3 * capacity), 3).setUsage(
    T.DynamicDrawUsage,
  )

export class Stage {
  readonly root = new T.Group()
  private readonly position = positions()
  private readonly tint = positions()
  private readonly params = positions()
  private readonly geometry = new T.BufferGeometry()
  private readonly height = { value: 1 }
  private readonly material = new T.ShaderMaterial({
    uniforms: { height: this.height },
    depthWrite: false,
    transparent: true,
    vertexShader: `
      uniform float height;
      attribute vec3 tint;
      attribute vec3 params;
      varying vec4 paint;
      varying float sharp;
      void main() {
        vec4 view=modelViewMatrix*vec4(position,1.);
        paint=vec4(tint,params.y);
        sharp=params.z;
        gl_Position=projectionMatrix*view;
        gl_PointSize=clamp(.5*height*params.x*projectionMatrix[1][1]/max(.01,-view.z),1.,210.);
      }`,
    fragmentShader: `
      varying vec4 paint;
      varying float sharp;
      void main() {
        vec2 uv=abs(gl_PointCoord-.5)*2.;
        float r=dot(uv,uv);
        float feather=1.-smoothstep(.0,1.,r);
        float star=feather*(1.-smoothstep(.03,.14,min(uv.x,uv.y)));
        float a=sharp>1.5 ? star : mix(feather*feather,1.-smoothstep(.55,1.,r),sharp);
        gl_FragColor=vec4(paint.rgb,paint.a*a);
      }`,
  })
  private readonly sprite = new T.Points(this.geometry, this.material)
  private count = 0
  private temporary = new Set<T.BufferGeometry | T.Material>()
  constructor(
    private models: T.Group,
    private alpine: T.Group,
  ) {
    this.geometry.setAttribute('position', this.position)
    this.geometry.setAttribute('params', this.params)
    this.geometry.setAttribute('tint', this.tint)
    this.sprite.frustumCulled = false
    this.sprite.renderOrder = 4
    this.clear()
  }

  add<T extends T.BufferGeometry | T.Material>(resource: T) {
    this.temporary.add(resource)
    return resource
  }

  put(
    name: string,
    x = 0,
    y = 0,
    z = 0,
    size = 1,
    parent: T.Object3D = this.root,
  ) {
    const source =
      this.models.getObjectByName(name) ?? this.alpine.getObjectByName(name)
    if (!(source instanceof T.Mesh))
      throw new Error('Missing skiing model ' + name)
    const obj = new T.Mesh(source.geometry, source.material)
    obj.castShadow = obj.receiveShadow = true
    obj.position.set(x, y, z)
    obj.scale.setScalar(size)
    parent.add(obj)
    return obj
  }

  dot(
    x: number,
    y: number,
    z: number,
    size: number,
    color: number,
    alpha: number,
    shape = 0,
  ) {
    if (this.count >= capacity || alpha <= 0 || size <= 0) return
    const i = this.count++
    this.position.setXYZ(i, x, y, z)
    this.tint.setXYZ(
      i,
      (color >>> 16) / 255,
      ((color >>> 8) & 255) / 255,
      (color & 255) / 255,
    )
    this.params.setXYZ(i, size, alpha, shape)
  }

  steam(
    t: number,
    x: number,
    y: number,
    z: number,
    scale: number,
    wind = 0,
    opacity = 0.49,
  ) {
    for (let i = 0; i < 13; i++) {
      const u = (i / 13 + t * 0.47) % 1
      this.dot(
        x + scale * (wind * u + 0.22 * Math.sin(7 * u + 2 * t + i) * (0.3 + u)),
        y + scale * 1.82 * u,
        z + scale * 0.27 * Math.sin(i * 7 + t),
        scale * (0.26 + u * 0.97),
        0xf5fcff,
        opacity * Math.sin(Math.PI * u) ** 0.81,
      )
    }
  }

  flush(h: number) {
    this.height.value = h
    this.geometry.setDrawRange(0, this.count)
    this.sprite.visible = this.count > 0
    if (this.count)
      this.position.needsUpdate =
        this.tint.needsUpdate =
        this.params.needsUpdate =
          true
    this.count = 0
  }

  clear() {
    this.temporary.forEach((resource) => resource.dispose())
    this.temporary.clear()
    this.root.clear()
    this.root.rotation.set(0, 0, 0)
    this.root.position.set(0, 0, 0)
    this.root.add(this.sprite)
    this.count = 0
    this.flush(1)
  }
  dispose() {
    this.clear()
    this.material.dispose()
    this.geometry.dispose()
    this.root.removeFromParent()
  }
}

export function clearModels(models: T.Group) {
  const materials = new Set<T.Material>()
  models.traverse((o) => {
    if (o instanceof T.Mesh) {
      o.geometry.dispose()
      materials.add(o.material)
    }
  })
  materials.forEach((m) => m.dispose())
}
