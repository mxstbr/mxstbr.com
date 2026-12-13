import type { PerspectiveCamera } from 'three'
import { clamp, mix, smooth } from './mountain'
import { damp, MAX_YAW, type Run } from './physics'

export class ChaseCamera {
  private heading = 0
  private pan = 0
  private offset = 0
  private pace = 0
  private straight = 0
  private steep = 0
  private low = 0
  private pitch = 0.34
  private elevation: number
  private lastY: number
  private velocity = 0

  constructor(run: Run) {
    this.lastY = run.y
    this.elevation = run.y + 4
  }

  update(camera: PerspectiveCamera, run: Run, dt: number, elapsed: number) {
    const intro = 1 - smooth(0, 1.22, elapsed)
    const { height, trail } = run.mountain
    const { powder, cliffs, park } = trail(run.x, run.d)
    const narrow = 1 - smooth(0.48, 1.46, camera.aspect)
    const portrait = camera.aspect < 0.85

    // Let the skis change edges under a level horizon. Only a committed
    // traverse calls for a pan. Narrow screens need more of the path in view.
    const opening = (portrait ? 0.018 : 0.21) * intro
    if (intro === 1) this.heading = -opening
    const angle = Math.abs(run.yaw)
    const arc = smooth(mix(0.34, 0.175, narrow), MAX_YAW, angle)
    const aim =
      Math.sign(run.yaw) *
      mix(0.3, 0.55, narrow) *
      mix(arc, angle / MAX_YAW, 0.23 * narrow)
    const limit = mix(0.3, 0.69, narrow)
    // Anticipate a reversal on a phone before the skis cross the frame.
    const lead = 0.46 * narrow * run.yawRate * smooth(0.12, 0.5, angle)
    this.pan = damp(
      this.pan,
      clamp((aim - opening - this.heading) * 4.4 + lead, -limit, limit),
      13,
      dt,
    )
    this.heading += dt * this.pan
    // On a wide view the skier can lead the camera a little. On a phone
    // shift the framing across the slope to see around the turn.
    const orbit = this.heading + opening
    this.offset = damp(
      this.offset,
      Math.sin(run.yaw - orbit) * mix(-0.023 * run.speed, 1.05, narrow),
      7.5,
      dt,
    )

    // Stay close to the snow in a straight run. Filter speed independently
    // of steering so alternating turns don't pump the lens.
    const pace = smooth(7, 42, run.speed)
    this.pace += clamp(
      damp(this.pace, pace, 1.6, dt) - this.pace,
      -dt * 0.32,
      dt * 0.32,
    )
    this.straight = damp(this.straight, run.rush, 2.7, dt)
    this.low = damp(this.low, run.skid, 9, dt)
    const behind = mix(
      5.1 -
        0.72 * this.pace -
        0.95 * this.straight -
        0.25 * this.low +
        0.95 * narrow,
      portrait ? 5.35 : 4.48,
      intro,
    )
    const sin = Math.sin(orbit)
    const cos = Math.cos(orbit)
    const camX = -sin * behind + cos * this.offset
    const camZ = cos * behind + sin * this.offset
    const base = height(run.x + camX, run.d - camZ) - run.y

    // Look through the next section so a drop rolls into view before
    // takeoff. Minor bumps and changes of direction shouldn't nod the view.
    const dx = Math.sin(run.yaw),
      dd = Math.cos(run.yaw)
    let drop = 0
    for (let distance = 10; distance <= 40; distance += 10) {
      const ahead = height(run.x + dx * distance, run.d + dd * distance)
      drop += smooth(0.52, 1.22, (run.y - ahead) / distance) * 0.25
    }
    this.steep = damp(this.steep, drop, 4.6, dt)
    const rise =
      4.02 +
      0.36 * narrow -
      0.7 * this.pace -
      1.1 * this.straight -
      0.58 * this.low +
      this.steep * (1.1 + 2.55 * cliffs)

    // Follow vertical travel in world space. Let the legs absorb the snow
    // texture, and leave enough clearance to float over a lip on landing.
    const target = Math.max(base + 0.83, rise)
    if (dt > 0) {
      // A fast touchdown can remove the whole vertical component in a
      // single step. Let the knees take the hit without diving below the skier.
      const vertical = (run.y - this.lastY) / dt
      this.velocity = clamp(
        damp(this.velocity, vertical, 8, dt),
        vertical - 5,
        vertical + 7,
      )
    }
    this.lastY = run.y
    this.elevation = damp(
      this.elevation + this.velocity * dt,
      run.y + target,
      8,
      dt,
    )
    // A lip can sit between the chase position and a skier cutting off
    // the side of a ramp. Keep the line to the boots above the surface.
    let clearance = base + 0.64
    if (park || cliffs) {
      for (let i = 1; i < 5; i++) {
        const t = i / 5
        const ridge = height(run.x + camX * t, run.d - camZ * t) - run.y
        clearance = Math.max(clearance, (ridge + 0.08 - 0.26 * (1 - t)) / t)
      }
    }
    const level = mix(
      Math.max(clearance, this.elevation - run.y, 1.95),
      portrait ? 3.04 : 2.7,
      intro,
    )
    const look =
      Math.atan(
        (rise - 0.83 + 0.31 * this.straight + 0.49 * this.low) / behind,
      ) -
      0.168 +
      this.steep * 0.06
    this.pitch += clamp(
      damp(this.pitch, look, 5.4, dt) - this.pitch,
      -0.36 * dt,
      0.36 * dt,
    )
    const fov =
      62 +
      this.pace * 14 +
      (15 - this.pace * 4) * narrow +
      clamp(0.51 - camera.aspect, 0, 0.12) * 66
    camera.fov = mix(fov, portrait ? 61 : 48, intro)
    camera.position.set(camX, level, camZ)
    camera.rotation.set(
      -mix(this.pitch, portrait ? 0.239 : 0.257, intro),
      -this.heading,
      0,
      'YXZ',
    )
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    return { powder, cliffs }
  }
}
