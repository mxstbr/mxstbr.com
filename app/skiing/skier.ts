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

  function pose(player: Run, t: number, intro: number) {
    const { turn, impact, airborne, hang, crash, tuck } = player
    const speed = smooth(4, 35, player.speed)
    const stumble = Math.sin(crash * 2.53)
    const flex =
      0.278 +
      0.152 * speed +
      0.14 * tuck +
      0.21 * hang +
      0.17 * impact +
      0.12 * stumble +
      0.017 * Math.sin(t * 3)
    const bend = flex * 1.47
    const lean = turn * 0.45
    const spin = smooth(0, 1, player.spin) * Math.PI * 2 * player.spinDirection
    const flip = smooth(0, 1, player.flip) * Math.PI * 2
    root.rotation.set(
      mix(player.pitch, -0.255, intro),
      -player.yaw + intro * 0.6,
      mix(player.roll, -0.17, intro),
      'YXZ',
    )
    pivot.rotation.set(flip, spin, 0.88 * stumble)
    root.position.y = 0.037
    // A closed two-link chain keeps the hips on the upper legs as the skier flexes.
    body.position.set(
      0.31 * lean,
      0.139 + 0.427 * (Math.cos(flex) + Math.cos(bend)),
      0.427 * (Math.sin(bend) - Math.sin(flex)),
    )
    body.rotation.set(
      -0.47 - 0.14 * speed - tuck * 0.49 - 0.16 * hang + intro * 0.21,
      turn * 0.29 - intro * 0.27,
      -lean * 0.7,
      'ZXY',
    )
    head.rotation.set(
      0.28 + 0.21 * tuck - 0.14 * intro,
      -turn * 0.55 - intro * 0.85 + 0.08 * Math.sin(t * 1.3),
      lean * 0.36,
    )
    for (const { s, arm, hand, pole, ski, shin, thigh } of sides) {
      const outside = turn * s
      shin.rotation.set(-flex, 0, -lean * 0.56, 'ZXY')
      thigh.rotation.set(flex + bend, 0, lean * 0.25)
      const spread = hang * (airborne ? 1 : 0.7)
      ski.rotation.set(
        -0.13 * spread + s * 0.12 * spread,
        s * (0.033 + 0.11 * spread),
        -lean * 0.57,
      )
      const lift = 0.05 * spread * (1 + s)
      shin.position.y = 0.139 + lift
      ski.position.y = lift
      ski.position.z = shin.position.z = 0.123 * outside
      arm.rotation.set(
        0.37 + 0.23 * tuck + 0.19 * outside - 0.26 * intro,
        0,
        s *
          (0.48 +
            0.29 * outside +
            0.79 * spread -
            0.21 * tuck +
            0.1 * Math.sin(t * 2 + s)),
        'ZXY',
      )
      hand.rotation.set(1.16 - 0.16 * intro + 0.12 * outside, 0, -s * 0.19)
      // Solve pole direction in the skier's frame, independent of the wrist.
      const trail = mix(
        1.04 + 0.21 * speed + 0.19 * tuck - 0.12 * outside,
        0.65,
        intro,
      )
      const q = body.quaternion
        .clone()
        .multiply(arm.quaternion)
        .multiply(hand.quaternion)
      pole.quaternion
        .setFromEuler(new T.Euler(-trail, 0, s * 0.24, 'ZXY'))
        .premultiply(q.invert())
    }
  }
  return { root, pose }
}
