import * as T from 'three'
import { clamp, mix, smooth } from './mountain'
import type { Run } from './physics'

const down = new T.Vector3(0, -1, 0)
const angle = new T.Euler()
const orientation = new T.Quaternion()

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
  blend(weight: number, x: number, y: number, z: number) {
    this.rotation.slerp(
      orientation.setFromEuler(angle.set(x, y, z, 'YXZ')),
      weight,
    )
    this.pose()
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

// Paint the glint on the authored rocker and sidewall faces of Equipment.
// In the bind pose only the skis extend past the heel and toe pieces.
// Each top face bridges its two edges, so the signed edge coordinate
// interpolates through zero over the ski's varying sidecut.
function steelEdges(rig: T.Object3D) {
  const enamel = rig.getObjectByName('Equipment')
  const glint = { value: new T.Vector2() }
  if (
    enamel instanceof T.SkinnedMesh &&
    enamel.material instanceof T.MeshStandardMaterial
  ) {
    enamel.material.onBeforeCompile = (shader) => {
      shader.uniforms.edgeLight = glint
      shader.vertexShader =
        'varying vec2 steel;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
         steel=vec2(sign(position.x-.096*sign(position.x)),position.z);`,
        )
      shader.fragmentShader =
        'uniform vec2 edgeLight; varying vec2 steel;\n' +
        shader.fragmentShader.replace(
          '#include <opaque_fragment>',
          `float run=abs(steel.y);
         float border=smoothstep(.49,.92,abs(steel.x));
         float tip=smoothstep(.263,.483,run);
         float charge=smoothstep(.26,.79,edgeLight.x);
         float spark=edgeLight.y;
         float polished=tip*(.083+.917*border);
         vec3 gold=vec3(1.32,.568,.055);
         outgoingLight=mix(outgoingLight,gold+.14*outgoingLight,
           .795*polished*charge);
         outgoingLight+=vec3(1.,.743,.285)*spark*polished;
         #include <opaque_fragment>`,
        )
    }
  }
  return glint.value
}

export function athlete(models: T.Group) {
  const root = new T.Group(),
    pivot = new T.Group()
  const rig = models.getObjectByName('Freerider')!
  const glint = steelEdges(rig)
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
  const normal = new T.Vector3()
  const handhold = new T.Vector3()
  const skiFrame = new T.Quaternion()
  const backward = new T.Quaternion().setFromAxisAngle(axis, Math.PI)
  function pose(p: Run, time: number, intro: number) {
    const { hang, braking, landingBend } = p
    const { fromSwitch, look } = p.rotation
    const backwards = fromSwitch ? -1 : 1
    const grab = smooth(0.02, 0.94, Math.abs(p.rotation.grip)) * hang
    const mute = p.rotation.grip < 0
    const held = mute ? -1 : 1
    const speed = smooth(3, 36, p.speed)
    // The feet wash out first. The pelvis hits the snow, followed by the
    // outside shoulder. Plant a hand and tuck the feet back under the body.
    const { fall, skid } = p
    const t = fall ? fall.time / fall.duration : 0
    const side = fall?.side ?? 1
    const force = fall?.strength ?? 0
    // A missed rotation lands on the seat first, with both tips up. Roll
    // onto the downhill hip before planting the hand to stand again.
    const seat =
      (fall?.tumble ?? 0) * smooth(0.008, 0.17, t) * (1 - smooth(0.29, 0.57, t))
    const collapse = smooth(0.022, 0.205, t) * (1 - smooth(0.61, 0.965, t))
    const sprawl = smooth(0.08, 0.29, t) * (1 - smooth(0.46, 0.78, t))
    const reachOut = smooth(0.008, 0.14, t) * (1 - smooth(0.65, 0.92, t))
    const bounce = smooth(0.21, 0.274, t) * (1 - smooth(0.274, 0.39, t))
    const sweep = smooth(0.19, 0.61, t)
    const push = smooth(0.43, 0.65, t) * (1 - smooth(0.68, 0.92, t))
    const depth = p.snow.depth * (1 - intro) * (1 - hang)
    const moguls = p.snow.bumps * (1 - hang) * (1 - intro)
    const skiing = (1 - hang) * (1 - intro) * (1 - collapse)
    const soft = p.float * skiing
    const cut = p.carve * skiing
    const flutter = p.chatter * skiing
    // Unweight both skis at once in powder, then compress through the
    // middle of the arc. On corduroy the outside leg stays long.
    const sink =
      depth ** 1.45 *
      (0.133 - 0.045 * speed + soft * (0.046 * p.turnLoad - 0.05 * p.release))
    const tuck =
      p.crouch *
      (1 - 0.86 * look) *
      (1 - hang) *
      (1 - 0.49 * soft - 0.14 * p.wobble)
    const edge =
      backwards *
        p.turn *
        (1 - hang) *
        (0.7 + 0.3 * speed) *
        (1 + 0.14 * cut - 0.53 * soft - 0.4 * moguls) +
      0.13 * flutter
    const lean =
      backwards *
      p.lean *
      (1 - hang) *
      (0.7 + 0.3 * speed) *
      (1 - 0.61 * moguls)
    const load = Math.abs(lean)
    const pressure = p.turnLoad * (1 - hang)
    const rebound = p.release * (1 - hang)
    const spring = p.rebound * skiing
    const snap = p.snap * skiing
    glint.set(p.flex * skiing, snap)
    const absorb = skiing * clamp(p.snow.relief * 2.34, -0.37, 1)
    const spin = -p.rotation.spin * Math.PI * 2
    const flip = p.rotation.flip * Math.PI * 2
    const whip = Math.abs(Math.sin(spin * 0.5)) * Math.sign(spin) * hang
    const lead = Math.sin(spin)
    const invert = Math.abs(Math.sin(flip * 0.5))
    const trick = Math.max(Math.abs(whip), invert)
    const lift = hang * (0.84 + 0.16 * trick)
    const breath = Math.sin(time * 2.6) * intro
    const compress =
      landingBend * 0.132 +
      p.compression * (0.069 + 0.036 * soft) * (1 - hang) +
      0.022 * Math.abs(flutter)
    const pitch = mix(p.pitch, -0.253, intro)
    const roll = mix(p.roll, -0.181, intro)
    const relief = 2 * p.mountain.noise(707 + p.x / 11, p.d / 13) - 1
    const balance =
      0.51 * flutter +
      (1 - intro) *
        (1 - hang) *
        (1 - load) *
        (1 - tuck * 0.76) *
        clamp(relief * 0.63 + Math.sin(time * 1.86) * 0.25 + roll * 0.92, -1, 1)
    root.rotation.set(
      pitch,
      mix(-p.yaw - p.wallYaw - p.slip, 0.63, intro),
      roll,
      'YXZ',
    )
    skiFrame.copy(root.quaternion)
    if (fromSwitch) skiFrame.multiply(backward)
    up.copy(axis).applyQuaternion(inverse.copy(skiFrame).invert())
    const center = 0.84 - 0.17 * lift
    pivot.position.y = center
    rig.position.y = -center
    pivot.rotation.set(
      flip,
      spin + (fromSwitch ? Math.PI : 0),
      0.09 * lift + 0.24 * whip,
      'YXZ',
    )
    root.position.y = 0.003
    // The torso stays quieter than the legs. In the transition the hips
    // move through the skis and extend slightly before loading the next arc.
    const height =
      0.919 -
      0.078 * speed -
      (0.185 + 0.112 * cut + 0.038 * soft) * load ** 1.65 -
      0.142 * tuck -
      0.125 * braking -
      0.197 * lift -
      0.068 * trick -
      compress +
      rebound * (0.029 + 0.045 * soft) +
      (0.095 * spring + 0.048 * snap) * (1 - 0.65 * load) -
      (0.066 + 0.013 * cut) * p.bend * skiing -
      0.021 * Math.abs(balance) -
      0.065 * moguls -
      0.058 * grab -
      0.07 * look -
      0.201 * absorb
    const fore =
      0.091 +
      0.063 * speed +
      0.042 * load +
      0.12 * tuck +
      0.086 * braking +
      0.134 * lift +
      0.13 * compress -
      0.041 * spring +
      0.033 * snap +
      0.023 * depth +
      0.048 * absorb -
      0.135 * look -
      0.09 * grab
    const counter =
      p.yaw * (0.42 + 0.16 * cut) +
      lean * (0.064 + 0.087 * cut) +
      p.slip * 0.73 +
      0.109 * balance +
      0.36 * moguls * p.yaw
    hips.point.set(
      (0.575 + 0.066 * cut - 0.062 * soft) * lean +
        0.018 * breath -
        0.049 * intro +
        0.078 * balance,
      mix(clamp(height, 0.475, 0.949), 0.949 + 0.006 * breath, intro) - sink,
      mix(fore, 0.082, intro),
    )
    if (fall) {
      hips.point.x = mix(
        hips.point.x,
        side * (0.33 + 0.095 * sprawl - 0.16 * push - 0.27 * seat),
        collapse,
      )
      hips.point.y = mix(
        hips.point.y,
        0.155 - sink * 0.46 + (0.045 + force * 0.075) * bounce + 0.13 * push,
        collapse,
      )
      hips.point.z = mix(
        hips.point.z,
        0.12 + 0.12 * push + 0.19 * seat,
        collapse,
      )
    }
    hips.orient(
      -0.18 - 0.14 * tuck - 0.18 * lift,
      counter * 0.56 + 0.14 * lead + 0.29 * look,
      -(0.306 + 0.075 * cut) * lean - 0.065 * intro - 0.095 * balance,
    )
    if (fall)
      hips.blend(
        collapse,
        -0.32,
        -side * 0.35,
        -side * (0.93 - 0.54 * push - 0.56 * seat),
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
        0.071 * moguls -
        0.23 * grab +
        0.175 * look -
        0.42 * compress +
        0.105 * spring +
        0.16 * intro +
        0.014 * breath,
      counter * (1 - 0.56 * look) -
        0.24 * intro +
        0.46 * lead +
        0.83 * look +
        (mute ? 0.43 : -0.17) * grab,
      -(0.303 - 0.082 * cut) * lean -
        0.61 * roll +
        0.046 * intro +
        0.05 * lift -
        0.052 * balance,
    )
    if (fall)
      spine.blend(
        collapse,
        -0.73 - 0.28 * push + 0.82 * seat,
        side * 0.21,
        -side * (0.73 + 0.55 * sprawl - 0.39 * push - 0.98 * seat),
      )
    head.anchor()
    head.orient(
      -0.074 -
        0.046 * tuck -
        0.13 * trick +
        0.019 * breath +
        0.32 * Math.sin(flip),
      p.yaw * 0.48 -
        p.turn * 0.19 -
        0.79 * intro +
        0.07 * breath +
        0.085 * balance +
        0.69 * lead +
        0.2 * whip +
        1.99 * look +
        (mute ? 0.19 : -0.45) * grab,
      -0.102 * lean - 0.91 * roll,
    )
    if (fall)
      head.blend(
        collapse,
        -0.24 - 0.19 * push,
        side * 0.19,
        -side * (0.44 + 0.45 * sprawl - 0.21 * push - 0.61 * seat),
      )
    for (const { s, arm, grip, ski, reach, extend } of sides) {
      const inside = s * lean
      const low = s === side
      const holding = held === s
      const cant = mix(
        -0.94 * edge - 0.045 * s * braking,
        -side * (low ? 1.12 : 0.78) * (1 - 0.75 * seat),
        skid,
      )
      const tail = hang * (0.065 + s * 0.034) + 0.062 * trick + 0.038 * s * whip
      let skiAngle = mix(
        0.17 * s * braking +
          0.01 * s +
          0.032 * s * flutter -
          0.04 * s * hang +
          0.12 * lift -
          0.27 * whip,
        -side *
          ((low ? 0.79 : 0.62) + sprawl * 0.17 + 0.24 * sweep) *
          (1 - 0.65 * seat),
        skid,
      )
      skiAngle = mix(
        skiAngle,
        holding ? (mute ? -0.46 : -0.17) : mute ? 0.21 : 0.31,
        grab,
      )
      base.set(
        s * (p.stance - 0.056 * moguls),
        (0.055 * Math.abs(Math.sin(cant)) - 0.014) * (1 - hang) + tail - sink,
        -(0.108 + 0.06 * cut - 0.054 * soft) * inside -
          0.036 * s * intro -
          0.071 * s * lift -
          0.083 * s * balance -
          0.085 * s * whip -
          0.129 * s * look,
      )
      // Pull one boot toward the chest and scissor the free ski. The
      // grip target below follows the bound ski, even when it is crossed.
      if (grab) {
        base.x = mix(
          base.x,
          holding ? (mute ? -0.079 : 0.265) : -held * 0.177,
          grab,
        )
        base.y = mix(base.y, holding ? 0.35 : 0.078, grab)
        base.z = mix(base.z, holding ? -0.21 : 0.015, grab)
      }
      const kick = low
        ? 0
        : sprawl * (0.15 + force * 0.19 - sweep * 0.13) + 0.09 * bounce
      if (fall) {
        base.x = mix(base.x, side * (low ? -0.09 + 0.29 * seat : -0.37), skid)
        base.y += kick
        base.z = mix(
          base.z,
          low ? -0.34 - 0.11 * seat : -0.03 - 0.29 * seat,
          skid,
        )
      }
      // Find each boot's contact and the ski's own longitudinal pitch.
      // Never pull a ski down the far side of a lip just before takeoff.
      let flexPitch = 0
      if (!p.airborne) {
        contact.copy(base).applyQuaternion(skiFrame)
        const x = p.x + contact.x,
          d = p.d - contact.z
        const { height } = p.mountain
        const error = height(x, d) - p.y - contact.y + base.y * up.y
        base.addScaledVector(up, clamp(error, -0.115, 0.115) * (1 - hang))
        along
          .set(-Math.sin(skiAngle), 0, -Math.cos(skiAngle))
          .applyQuaternion(skiFrame)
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
          (holding ? 0.36 : -0.24) * grab +
            flexPitch -
            (0.091 + s * 0.042) * lift +
            0.11 * s * whip +
            kick * 0.81 +
            seat * (low ? 0.11 : 0.24),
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
      extend(
        ankle,
        (0.3 + 0.135 * cut) * edge +
          0.125 * s +
          0.15 * balance +
          skid * 0.52 * side,
        (low ? 0.3 : 0.88) * skid,
        -1,
      )
      ski.pose()
      if (holding)
        handhold
          .set(s * 0.072, -0.093, mute ? -0.32 : -0.205)
          .applyQuaternion(ski.rotation)
          .add(ski.point)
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
        (0.091 + 0.09 * cut + 0.055 * soft) * pressure +
        0.084 * p.wobble * skiing +
        0.051 * s * flutter +
        0.051 * inside -
        0.184 * tuck +
        0.054 * snap +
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
        0.069 * s * flutter +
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
      if (grab) {
        if (s > 0) target.lerp(handhold, grab)
        else {
          target.x = mix(target.x, arm.point.x - 0.485, grab)
          target.y = mix(target.y, arm.point.y + 0.164, grab)
          target.z = mix(target.z, arm.point.z + 0.211, grab)
        }
      }
      if (fall) {
        target.x = mix(
          target.x,
          arm.point.x + s * (low ? 0.4 - 0.18 * push : 0.4 - 0.19 * sprawl),
          reachOut,
        )
        target.y = mix(
          target.y,
          low
            ? Math.max(0.065, arm.point.y - 0.49)
            : arm.point.y + 0.27 * sprawl - 0.32 * push,
          reachOut,
        )
        target.z = mix(
          target.z,
          arm.point.z -
            (low
              ? 0.36 - 0.13 * sweep - 0.56 * seat
              : 0.29 - 0.38 * sprawl + sweep * 0.09),
          reachOut,
        )
      }
      if (low && skid && !p.airborne) {
        contact.copy(target).applyQuaternion(skiFrame)
        const surface = p.mountain.height(p.x + contact.x, p.d - contact.z)
        const under = surface - p.y - contact.y + 0.048 - 0.04 * depth
        target.addScaledVector(up, clamp(under, 0, 0.14) * skid)
      }
      reach(target, s * 0.49, mix(-0.92, low ? -0.12 : 0.33, reachOut), 0.86)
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
          0.17 * soft -
          0.08 * cut * inside +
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
          -mix(mix(drag, 1.17 + s * 0.15, lift), 1.51, grab),
          0.12 * lean + 0.54 * s * grab - 0.16 * look,
          spread + s * 0.12 * look,
          'XYZ',
        ),
      )
      if (fall) {
        const basket = low ? 0.085 : 0.38 + 0.35 * sprawl
        const drag = Math.acos(
          clamp((grip.point.y - basket) / 1.15, -0.25, 0.99),
        )
        grip.rotation.slerp(
          orientation.setFromEuler(
            angle.set(-drag, s * (0.24 + 0.24 * sprawl), s * 0.3, 'YXZ'),
          ),
          reachOut,
        )
      }
      grip.pose()
    }
    if (flip) {
      // Blend a rolling arc with the projected contact of the helmet,
      // shoulders and skis. Keep the hip low as the tips dig into the snow.
      const clearance = p.airborne ? p.y - p.mountain.height(p.x, p.d) : 0
      const weight = (1 - smooth(0, 0.72, clearance)) * smooth(0, 0.45, invert)
      normal.copy(axis).applyQuaternion(inverse.copy(pivot.quaternion).invert())
      contact.set(0, 0.15, 0).applyQuaternion(head.rotation).add(head.point)
      let bottom = Math.min(
        contact.dot(normal) - 0.15,
        hips.point.dot(normal) - 0.15,
      )
      for (const { ski, arm } of sides) {
        contact.set(0, -0.095, 0).applyQuaternion(ski.rotation).add(ski.point)
        along.set(0, 0, 0.43).applyQuaternion(ski.rotation)
        bottom = Math.min(
          bottom,
          arm.point.dot(normal) - 0.09,
          contact.dot(normal) - Math.abs(along.dot(normal)),
        )
      }
      const offset = bottom + center * (1 - normal.y)
      const arc =
        0.1 * Math.abs(Math.sin(flip)) -
        0.2 * smooth(-0.25, 0.7, -Math.cos(flip))
      pivot.position.y +=
        mix(arc, clamp(-offset - sink, -0.25, 0.22), 0.32) * weight
    }
  }
  return { root, pose }
}
