import * as T from 'three'
import { mix, smooth } from './mountain'
import type { Run } from './physics'

export function athlete(models: T.Group) {
  const root = new T.Group()
  const pivot = new T.Group()
  const skeleton = new T.Group()
  pivot.position.y = 0.82
  skeleton.position.y = -0.82
  pivot.add(skeleton)
  root.add(pivot)
  for (const name of ['Body', 'ShinL', 'ShinR', 'SkiL', 'SkiR']) {
    skeleton.add(models.getObjectByName(name)!)
  }
  skeleton.traverse((part) => {
    part.castShadow = true
    part.receiveShadow = true
  })
  const find = (name: string) => skeleton.getObjectByName(name)!
  const body = find('Body')
  const head = find('Head')
  const sides = [-1, 1].map((s) => {
    const id = s === 1 ? 'R' : 'L'
    return {
      s,
      arm: find('Arm' + id),
      hand: find('Hand' + id),
      pole: find('Pole' + id),
      ski: find('Ski' + id),
      shin: find('Shin' + id),
      thigh: find('Thigh' + id),
    }
  })

  const up = new T.Vector3(0, 1, 0)
  const hip = new T.Vector3(),
    knee = new T.Vector3(),
    bend = new T.Vector3()
  const rotation = new T.Quaternion()
  const poleAngle = new T.Euler()
  const length = 0.427

  function pose(player: Run, t: number, intro: number) {
    const { landingBend, hang, crash, tuck, braking } = player
    const speed = smooth(4, 36, player.speed)
    const stumble = Math.sin((crash * Math.PI) / 0.88)
    const load = player.turnLoad * (1 - hang)
    const turn = player.turn * (1 - 0.68 * hang)
    const edge = turn * (0.76 + 0.19 * speed)
    const glide = (1 - load) * (1 - hang) * (1 - intro) * (1 - 0.6 * tuck)
    const phase = player.distance * 0.119 + t * 0.8
    const stride = Math.sin(phase) * glide
    const pump =
      player.compression * 0.065 * (1 - hang) +
      landingBend * 0.18 +
      0.027 * glide * Math.sin(phase * 2)
    const pelvis =
      0.93 -
      0.05 * speed -
      0.19 * load -
      0.165 * tuck -
      0.13 * braking -
      0.22 * hang -
      pump -
      0.14 * stumble
    const spin = smooth(0, 1, player.spin) * Math.PI * 2 * player.spinDirection
    const flip = smooth(0, 1, player.flip) * Math.PI * 2
    const lead = 0.058 * player.yawRate * (1 - hang)
    root.rotation.set(
      mix(player.pitch, -0.255, intro),
      mix(-player.yaw - lead, 0.6, intro),
      mix(player.roll, -0.17, intro),
      'YXZ',
    )
    pivot.rotation.set(flip, spin, 1.09 * stumble + 0.18 * turn * hang)
    root.position.y = 0.032
    // Weight moves over the working edges. The shoulders counter-rotate
    // toward the fall line while the knees fold underneath the torso.
    body.position.set(
      0.43 * edge + 0.077 * stride,
      Math.max(0.49, pelvis),
      0.05 + 0.082 * load + 0.12 * tuck + 0.1 * braking,
    )
    body.rotation.set(
      -0.43 -
        0.17 * speed -
        0.33 * tuck -
        0.19 * hang -
        0.14 * load +
        0.17 * braking +
        intro * 0.16 -
        0.5 * pump,
      player.yaw * 0.38 + turn * 0.16 - intro * 0.27,
      -edge * 0.19 - player.roll * 0.38 - 0.054 * stride,
      'ZXY',
    )
    head.rotation.set(
      0.29 + 0.29 * tuck - 0.14 * intro + 0.12 * load,
      -turn * 0.34 - intro * 0.85 + 0.05 * Math.sin(t * 1.3),
      edge * 0.23,
    )
    for (const { s, arm, hand, pole, ski, shin, thigh } of sides) {
      const inside = s * turn
      const lift = hang * (0.064 + s * 0.05)
      const stance = player.stance
      ski.position.set(
        s * stance,
        lift + 0.026 * Math.abs(edge),
        -0.106 * inside + 0.045 * s * stride,
      )
      ski.rotation.set(
        hang * (-0.12 + s * 0.13),
        s * (0.022 + 0.12 * hang - 0.24 * braking),
        -0.79 * edge,
      )
      shin.position.copy(ski.position)
      shin.position.y += 0.139

      // Analytic two-link IK. Both boots stay planted while the inside
      // leg shortens and the outside leg extends to carry the turn.
      hip
        .set(0.106 * s, 0, 0)
        .applyQuaternion(body.quaternion)
        .add(body.position)
        .sub(shin.position)
      hip.clampLength(0.08, 2 * length - 0.001)
      bend.set(edge * 0.32 + 0.06 * s, 0, -1)
      bend.addScaledVector(hip, -bend.dot(hip) / hip.lengthSq())
      bend.setLength(Math.sqrt(length ** 2 - hip.lengthSq() * 0.25))
      knee.copy(hip).multiplyScalar(0.5).add(bend)
      thigh.quaternion.setFromUnitVectors(up, hip.sub(knee).normalize())
      shin.quaternion.setFromUnitVectors(up, knee.normalize())
      thigh.quaternion.premultiply(rotation.copy(shin.quaternion).invert())

      const swing = 0.09 * Math.sin(t * 2.2 + s) + 0.17 * stride * s
      arm.rotation.set(
        0.34 +
          0.31 * tuck -
          0.31 * inside +
          0.11 * braking -
          0.22 * intro +
          swing,
        0,
        s *
          (0.52 +
            0.45 * inside +
            0.22 * load +
            0.74 * hang -
            0.32 * tuck +
            0.2 * braking -
            swing),
        'ZXY',
      )
      hand.rotation.set(
        1.08 +
          0.18 * tuck -
          0.32 * inside -
          0.18 * intro +
          0.22 * hang -
          0.082 * stride * s,
        0,
        -s * 0.24,
      )
      const drag = mix(
        1.04 + 0.17 * speed + 0.21 * tuck + 0.17 * inside + 0.16 * hang,
        0.65,
        intro,
      )
      rotation
        .copy(body.quaternion)
        .multiply(arm.quaternion)
        .multiply(hand.quaternion)
      pole.quaternion
        .setFromEuler(
          poleAngle.set(
            -drag,
            0,
            s * (0.31 + 0.15 * load + 0.16 * inside),
            'ZXY',
          ),
        )
        .premultiply(rotation.invert())
    }
  }
  return { root, pose }
}
