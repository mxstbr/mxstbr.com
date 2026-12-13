import * as T from 'three'
import { clamp, mix, smooth } from './mountain'
import type { Run } from './physics'

const down = new T.Vector3(0, -1, 0)
const angle = new T.Euler()

// Targets are expressed in the skier's local snow plane. Keep the authored
// rest axes (including Blender's rotated ankle and elbow bones) in the bind.
class Joint {
  readonly rest = new T.Quaternion()
  readonly rotation = new T.Quaternion()
  readonly point = new T.Vector3()
  private basis = new T.Quaternion()
  private offset = new T.Vector3()

  constructor(
    readonly bone: T.Object3D,
    readonly parent?: Joint,
  ) {
    bone.getWorldQuaternion(this.rest)
    bone.getWorldPosition(this.point)
    this.offset.copy(this.point)
    if (parent) this.offset.sub(parent.point)
  }
  get length() {
    return this.offset.length()
  }
  anchor() {
    if (this.parent) {
      this.point
        .copy(this.offset)
        .applyQuaternion(this.parent.rotation)
        .add(this.parent.point)
    }
    return this.point
  }
  pose() {
    this.basis.multiplyQuaternions(this.rotation, this.rest)
    if (this.parent) {
      this.bone.quaternion.copy(this.parent.basis).invert().multiply(this.basis)
    } else {
      this.bone.quaternion.copy(this.basis)
      this.bone.position.copy(this.point)
    }
    return this
  }
  orient(x: number, y: number, z: number) {
    this.rotation.setFromEuler(angle.set(x, y, z, 'YXZ'))
    this.pose()
  }
}

// Intersect the two spheres about the hip and ankle (or shoulder and
// grip). Choose the point on that circle facing the knee/elbow guide.
function limb(upper: Joint, lower: Joint, end: Joint) {
  const to = new T.Vector3(),
    mid = new T.Vector3(),
    guide = new T.Vector3()
  const a = lower.length,
    b = end.length
  return (target: T.Vector3, x: number, y: number, z: number) => {
    to.subVectors(target, upper.anchor())
    const d = clamp(to.length(), Math.abs(a - b) + 0.005, a + b - 0.0002)
    to.normalize()
    const along = (d * d + a * a - b * b) / (2 * d)
    guide.set(x, y, z)
    guide.addScaledVector(to, -guide.dot(to)).normalize()
    mid
      .copy(to)
      .multiplyScalar(along)
      .addScaledVector(guide, Math.sqrt(Math.max(0, a * a - along * along)))
    lower.rotation.setFromUnitVectors(
      down,
      to.multiplyScalar(d).sub(mid).normalize(),
    )
    upper.rotation.setFromUnitVectors(down, mid.normalize())
    upper.pose()
    lower.anchor()
    lower.pose()
    end.anchor()
  }
}

export function athlete(models: T.Group) {
  const root = new T.Group(),
    pivot = new T.Group()
  const rig = models.getObjectByName('Freerider')!
  const joint = (name: string, parent?: Joint) =>
    new Joint(rig.getObjectByName(name)!, parent)
  const hips = joint('Hips'),
    spine = joint('Spine', hips),
    head = joint('Head', spine)
  const sides = [-1, 1].map((s) => {
    const id = s < 0 ? 'L' : 'R'
    const thigh = joint('Thigh' + id, hips)
    const shin = joint('Shin' + id, thigh)
    const ski = joint('Ski' + id, shin)
    const arm = joint('Arm' + id, spine)
    const elbow = joint('Elbow' + id, arm)
    const grip = joint('Grip' + id, elbow)
    return {
      s,
      arm,
      grip,
      ski,
      reach: limb(arm, elbow, grip),
      extend: limb(thigh, shin, ski),
    }
  })
  root.add(pivot)
  pivot.add(rig)
  rig.traverse((obj) => {
    if (obj instanceof T.SkinnedMesh) {
      obj.castShadow = obj.receiveShadow = true
      obj.frustumCulled = false
    }
  })
  const ankle = new T.Vector3(),
    target = new T.Vector3(),
    base = new T.Vector3()
  const axis = new T.Vector3(0, 1, 0)
  const contact = new T.Vector3(),
    along = new T.Vector3(),
    up = new T.Vector3()
  const inverse = new T.Quaternion()
  function pose(p: Run, time: number, intro: number) {
    const { hang, braking, landingBend } = p
    const speed = smooth(3, 36, p.speed)
    const fall = Math.sin((p.crash * Math.PI) / 0.88)
    const depth = p.snow.depth * (1 - intro) * (1 - hang)
    const sink = depth ** 1.45 * (0.116 - 0.037 * speed)
    const tuck = p.tuck * (1 - hang)
    const edge = p.turn * (1 - hang) * (0.7 + 0.3 * speed)
    const lean = p.lean * (1 - hang) * (0.7 + 0.3 * speed)
    const load = Math.abs(lean)
    const pressure = p.turnLoad * (1 - hang)
    const rebound = p.release * (1 - hang)
    const twist = p.spin || p.flip
    const trick = Math.sin(twist * Math.PI)
    const whip = Math.sin(p.spin * Math.PI) * p.spinDirection
    const lead = Math.sin(p.spin * 2 * Math.PI) * p.spinDirection
    const invert = Math.sin(p.flip * Math.PI)
    const lift = hang * (0.84 + 0.16 * trick)
    const breath = Math.sin(time * 2.6) * intro
    const compress =
      landingBend * 0.132 + p.compression * 0.069 * (1 - hang) + fall * 0.11
    const pitch = mix(p.pitch, -0.253, intro)
    const roll = mix(p.roll, -0.181, intro)
    const relief = 2 * p.mountain.noise(707 + p.x / 11, p.d / 13) - 1
    const balance =
      (1 - intro) *
      (1 - hang) *
      (1 - load) *
      (1 - tuck * 0.76) *
      clamp(relief * 0.63 + Math.sin(time * 1.86) * 0.25 + roll * 0.92, -1, 1)
    root.rotation.set(pitch, mix(-p.yaw - p.slip, 0.63, intro), roll, 'YXZ')
    up.copy(axis).applyQuaternion(inverse.copy(root.quaternion).invert())
    const center = 0.84 - 0.17 * lift
    pivot.position.y = center
    rig.position.y = -center
    const flip = smooth(0, 1, p.flip) * Math.PI * 2
    const spin = smooth(0, 1, p.spin) * Math.PI * 2 * p.spinDirection
    pivot.rotation.set(
      flip,
      spin,
      0.09 * lift + 0.24 * whip + 0.73 * fall,
      'YXZ',
    )
    root.position.y = 0.003
    // The torso stays quieter than the legs. In the transition the hips
    // move through the skis and extend slightly before loading the next arc.
    const height =
      0.919 -
      0.078 * speed -
      0.185 * load ** 1.65 -
      0.142 * tuck -
      0.125 * braking -
      0.197 * lift -
      0.068 * trick -
      compress +
      rebound * 0.048 -
      0.021 * Math.abs(balance)
    const fore =
      0.091 +
      0.063 * speed +
      0.042 * load +
      0.12 * tuck +
      0.086 * braking +
      0.134 * lift +
      0.13 * compress +
      0.023 * depth
    const counter =
      p.yaw * 0.42 + lean * 0.064 + p.slip * 0.73 + 0.109 * balance
    hips.point.set(
      0.575 * lean + 0.018 * breath - 0.049 * intro + 0.078 * balance,
      mix(clamp(height, 0.475, 0.949), 0.949 + 0.006 * breath, intro) - sink,
      mix(fore, 0.082, intro),
    )
    hips.orient(
      -0.18 - 0.14 * tuck - 0.18 * lift,
      counter * 0.56 + 0.14 * lead,
      -0.306 * lean - 0.065 * intro - 0.095 * balance,
    )
    spine.anchor()
    spine.orient(
      -0.395 -
        0.139 * speed -
        0.079 * load -
        0.34 * tuck -
        0.13 * lift -
        0.16 * trick -
        0.12 * invert -
        0.42 * compress +
        0.16 * intro +
        0.014 * breath,
      counter - 0.24 * intro + 0.46 * lead,
      -0.303 * lean -
        0.61 * roll +
        0.046 * intro +
        0.05 * lift -
        0.052 * balance,
    )
    head.anchor()
    head.orient(
      -0.074 -
        0.046 * tuck -
        0.13 * trick +
        0.019 * breath +
        0.32 * Math.sin(p.flip * 2 * Math.PI),
      p.yaw * 0.48 -
        p.turn * 0.19 -
        0.79 * intro +
        0.07 * breath +
        0.085 * balance +
        0.69 * lead +
        0.2 * whip,
      -0.102 * lean - 0.91 * roll,
    )
    for (const { s, arm, grip, ski, reach, extend } of sides) {
      const inside = s * lean
      const cant = -0.94 * edge - 0.045 * s * braking
      const tail = hang * (0.065 + s * 0.034) + 0.062 * trick + 0.038 * s * whip
      const skiAngle =
        0.17 * s * braking +
        0.01 * s -
        0.04 * s * hang +
        0.12 * lift -
        0.27 * whip
      base.set(
        s * p.stance,
        (0.055 * Math.abs(Math.sin(cant)) - 0.014) * (1 - hang) + tail - sink,
        -0.108 * inside -
          0.036 * s * intro -
          0.071 * s * lift -
          0.083 * s * balance -
          0.085 * s * whip,
      )
      // Find each boot's contact and the ski's own longitudinal pitch.
      // Never pull a ski down the far side of a lip just before takeoff.
      let flexPitch = 0
      if (!p.airborne && !fall) {
        contact.copy(base).applyQuaternion(root.quaternion)
        const x = p.x + contact.x,
          d = p.d - contact.z
        const { height } = p.mountain
        const error = height(x, d) - p.y - contact.y + base.y * up.y
        base.addScaledVector(up, clamp(error, -0.115, 0.115) * (1 - hang))
        along
          .set(-Math.sin(skiAngle), 0, -Math.cos(skiAngle))
          .applyQuaternion(root.quaternion)
        const dx = along.x * 0.59,
          dd = -along.z * 0.59
        const rise = height(x + dx, d + dd) - height(x - dx, d - dd)
        flexPitch = clamp(
          Math.atan2(rise, 2 * Math.hypot(dx, dd)) - Math.asin(along.y),
          -0.106,
          0.106,
        )
      }
      ski.rotation.setFromEuler(
        angle.set(
          flexPitch - (0.091 + s * 0.042) * lift + 0.11 * s * whip,
          skiAngle,
          cant,
          'YXZ',
        ),
      )
      ankle
        .copy(axis)
        .multiplyScalar(0.142)
        .applyQuaternion(ski.rotation)
        .add(base)
      extend(ankle, 0.3 * edge + 0.125 * s + 0.15 * balance, 0, -1)
      ski.pose()
      // Project the grips forward from the shoulders. Elbows fold back
      // and away from the ribs as the knees rise into a tuck.
      const plant = s * p.plant
      const flex =
        0.048 *
        Math.sin(time * 1.53 + s * 1.67) *
        (1 - load) *
        (1 - hang) *
        (1 - tuck)
      const out =
        0.215 +
        0.091 * pressure +
        0.051 * inside -
        0.184 * tuck +
        0.15 * lift -
        0.148 * trick +
        0.04 * braking +
        flex * 0.61 +
        s * 0.055 * balance
      const drop =
        0.265 +
        0.098 * inside +
        0.063 * speed -
        0.131 * tuck -
        0.042 * lift +
        0.1 * trick +
        0.137 * s * whip -
        0.089 * plant +
        flex * 0.62 -
        0.065 * s * balance
      const forward =
        0.258 +
        0.054 * speed -
        0.108 * inside +
        0.133 * tuck -
        0.156 * lift +
        0.052 * trick +
        0.13 * s * lead +
        0.121 * plant +
        flex -
        0.055 * s * balance
      target.set(
        s * mix(out, 0.145 + s * 0.047, intro),
        -mix(drop, 0.298 - s * 0.05, intro),
        -mix(forward, 0.277 + s * 0.065, intro),
      )
      target
        .applyAxisAngle(axis, counter * 0.74 - 0.25 * intro + 0.64 * lead)
        .add(arm.anchor())
      reach(target, s * 0.49, -0.92, 0.86)
      // The inside basket skims the snow, the other trails higher.
      const spread =
        s *
        (0.225 +
          0.156 * pressure -
          0.088 * inside -
          0.168 * tuck +
          0.094 * lift +
          0.066 * s * balance)
      const clearance = mix(
        0.098 +
          0.056 * speed -
          0.139 * inside -
          0.23 * Math.max(0, plant) +
          0.28 * tuck +
          0.13 * braking +
          0.095 * s * balance,
        0.005,
        intro,
      )
      const drag = Math.acos(
        clamp(
          (grip.point.y - clearance) / (1.205 * Math.cos(spread)),
          0.06,
          0.995,
        ),
      )
      grip.rotation.setFromEuler(
        angle.set(
          -mix(drag, 1.17 + s * 0.15, lift),
          0.12 * lean,
          spread,
          'XYZ',
        ),
      )
      grip.pose()
    }
  }
  return { root, pose }
}
