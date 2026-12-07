// HoldHand.ts — visible virtual LEFT hand for the preview (stand-in).
//
// Two poses, blended over GRAB_SECONDS:
//   rest — relaxed and tilted: lower in the view, palm turned inward (thumb on
//          top), fingers in a natural resting curl.
//   grab — palm up with the fingers cupped; a grabbed fruit rests in the palm
//          (reference: devpost/Images/GrabAndPinchRef.png).
// G (grab) blends rest → grab while the fruit flies in; release blends back.
// On Specs the user's real left hand does this. Built by RipenessReader.

import {meshObject, newBuilder} from "./MeshKit"
import {addArm, addFinger, addPalm, FingerSpec, HandFrame, hp, hv, INDEX, MIDDLE, PINKY, RING, THUMB, withCurls} from "./Hand"

const HAND_SCALE = 0.9
const GRAB_SECONDS = 0.3             // matches the fruit's flight time

// Camera-relative placement (cm): left, down, ahead.
const GRAB_OFFSET = new vec3(-9, -10, -50)
const REST_OFFSET = new vec3(-12, -15, -45)
// Grab: palm tilted toward the user, fingers pointing forward-right.
const GRAB_ROT = quat.angleAxis(-0.35, vec3.up()).multiply(quat.angleAxis(0.2, vec3.right()))
// Rest: rolled ~70° about the fingers so the palm faces the body's midline
// (thumb up), fingers drooping slightly forward-down.
// Fingers tipped slightly up so the forearm angles down toward the body.
const REST_ROT = quat.angleAxis(-0.25, vec3.up())
  .multiply(quat.angleAxis(0.5, vec3.right()))
  .multiply(quat.angleAxis(-1.05, vec3.forward()))

// Hand-local layout: palm faces +Y, fingers point -Z, thumb on -X (left hand, palm up).
const PALM_TOP = new vec3(0, 1.2, -0.8)   // surface a held fruit rests on
const F: HandFrame = {o: new vec3(0, 0, 0.3), t: new vec3(-1, 0, 0), d: new vec3(0, -1, 0), f: new vec3(0, 0, -1)}

// [t across the knuckles, spread, spec, rest curls, grab curls]
const FINGERS: [number, number, FingerSpec, number[], number[]][] = [
  [3.0, 0.03, INDEX, [0.45, 0.55, 0.35], [0.32, 0.42, 0.3]],
  [1.0, 0, MIDDLE, [0.55, 0.65, 0.4], [0.36, 0.46, 0.32]],
  [-1.0, -0.03, RING, [0.65, 0.72, 0.42], [0.4, 0.5, 0.34]],
  [-2.8, -0.08, PINKY, [0.75, 0.78, 0.45], [0.48, 0.56, 0.36]],
]
// Extra fan in the grab pose (keyed by t) so the cupped fingers cradle the fruit.
const GRAB_SPREAD: Record<number, number> = {3.0: 0.04, 1.0: 0, [-1.0]: -0.03, [-2.8]: -0.06}
// Thumb: resting alongside the index vs. out and up the fruit's side.
const THUMB_ROOT = hp(F, 2.6, -0.45, -1.5)
const THUMB_REST = {dir: hv(F, 0.45, -0.75, 0.75), up: hv(F, 0.6, 1, 0), curls: [0.05, 0.28, 0.28]}
const THUMB_GRAB = {dir: hv(F, 0.75, -0.55, 0.6), up: hv(F, 0.45, 1, 0), curls: [0, 0.18, 0.22]}

function lerpN(a: number[], b: number[], k: number): number[] {
  return a.map((v, i) => v + (b[i] - v) * k)
}

export class HoldHand {
  readonly root: SceneObject
  private fingersRmv!: RenderMeshVisual
  private grabbing = false
  private g = 0            // 0 = rest pose, 1 = grab pose (eased below)
  private builtG = -1      // pose the finger mesh was last built for

  constructor(parent: SceneObject) {
    this.root = global.scene.createSceneObject("LeftHand (holds fruit, stand-in)")
    this.root.setParent(parent)
    this.root.getTransform().setLocalScale(new vec3(HAND_SCALE, HAND_SCALE, HAND_SCALE))
    meshObject(this.root, "PalmAndArm", (b) => {
      addPalm(b, F)
      // Forearm angling down and back toward the body; denim sleeve.
      addArm(b, F, hp(F, -0.6, 3.4, -16.5), 9.5)
    })
    const fingers = meshObject(this.root, "Fingers", (b) => this.buildFingers(b, 0))
    this.fingersRmv = fingers.getComponent("Component.RenderMeshVisual") as RenderMeshVisual
    this.builtG = 0
  }

  /** Switch to the grab pose (true) or back to rest (false). */
  setGrab(on: boolean): void {
    this.grabbing = on
  }

  /** 0 = rest, 1 = grab. */
  pose(): number {
    return this.g
  }

  /** World position of the palm surface. */
  palmTop(): vec3 {
    return this.root.getTransform().getWorldTransform().multiplyPoint(PALM_TOP)
  }

  /** Where a fruit resting `rest` cm above the palm has its centre. */
  holdPoint(rest: number): vec3 {
    return this.palmTop().add(this.up().uniformScale(rest))
  }

  up(): vec3 {
    return this.root.getTransform().getWorldRotation().multiplyVec3(vec3.up())
  }

  rotation(): quat {
    return this.root.getTransform().getWorldRotation()
  }

  update(dt: number, camera: SceneObject | null): void {
    const target = this.grabbing ? 1 : 0
    if (this.g < target) this.g = Math.min(1, this.g + dt / GRAB_SECONDS)
    else if (this.g > target) this.g = Math.max(0, this.g - dt / GRAB_SECONDS)
    const k = this.g * this.g * (3 - 2 * this.g)
    if (Math.abs(k - this.builtG) > 1e-3) this.rebuildFingers(k)

    if (!camera) return
    const ct = camera.getTransform()
    const cr = ct.getWorldRotation()
    const offset = vec3.lerp(REST_OFFSET, GRAB_OFFSET, k)
    const rt = this.root.getTransform()
    // Rigidly locked to the view (smoothing lagged the camera and shook).
    rt.setWorldPosition(ct.getWorldPosition().add(cr.multiplyVec3(offset)))
    rt.setWorldRotation(cr.multiply(quat.slerp(REST_ROT, GRAB_ROT, k)))
  }

  private rebuildFingers(k: number): void {
    const b = newBuilder()
    this.buildFingers(b, k)
    b.updateMesh()
    this.fingersRmv.mesh = b.getMesh()
    this.builtG = k
  }

  private buildFingers(b: MeshBuilder, k: number): void {
    for (const [t, spread, spec, rest, grab] of FINGERS) {
      const sp = spread + (GRAB_SPREAD[t] ?? 0) * k
      addFinger(b, hp(F, t, 0.05, 3.6), hv(F, sp, 0, 1), hv(F, 0, 1, 0), withCurls(spec, lerpN(rest, grab, k)))
    }
    const dir = vec3.lerp(THUMB_REST.dir, THUMB_GRAB.dir, k)
    const up = vec3.lerp(THUMB_REST.up, THUMB_GRAB.up, k)
    addFinger(b, THUMB_ROOT, dir, up, withCurls(THUMB, lerpN(THUMB_REST.curls, THUMB_GRAB.curls, k)), false)
  }
}
