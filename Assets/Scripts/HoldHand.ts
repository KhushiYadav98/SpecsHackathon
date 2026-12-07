// HoldHand.ts — visible virtual LEFT hand for the preview (stand-in).
//
// Palm up, fingers cupped, in the lower-left of the view (reference:
// devpost/Images/GrabAndPinchRef.png). A grabbed fruit rests in the palm.
// On Specs the user's real left hand does this. Built by RipenessReader.

import {addCapsule, meshObject, rgb} from "./MeshKit"

const SKIN = rgb(0.93, 0.76, 0.63)
const SLEEVE = rgb(0.17, 0.21, 0.30)

// Camera-relative placement (cm): left, down, ahead.
const OFFSET = new vec3(-9, -10, -50)
const HAND_SCALE = 0.9
const FOLLOW_RATE = 10
// Palm tilted toward the user, fingers pointing forward-right.
const YAW = -0.35
const PITCH = 0.2

// Hand-local layout: palm faces +Y, fingers point -Z, thumb on -X (left hand, palm up).
const PALM_TOP = new vec3(0, 1.2, -0.8)   // surface a held fruit rests on

export class HoldHand {
  readonly root: SceneObject
  private placed = false
  private readonly localRot = quat.angleAxis(YAW, vec3.up()).multiply(quat.angleAxis(PITCH, vec3.right()))

  constructor(parent: SceneObject) {
    this.root = global.scene.createSceneObject("LeftHand (holds fruit, stand-in)")
    this.root.setParent(parent)
    this.root.getTransform().setLocalScale(new vec3(HAND_SCALE, HAND_SCALE, HAND_SCALE))
    meshObject(this.root, "HandMesh", (b) => {
      // Metacarpals: index (-X, next to the thumb) .. pinky (+X).
      const xs = [-2.5, -0.8, 0.9, 2.5]
      const len = [1.0, 1.08, 1.0, 0.8]
      const rad = [0.9, 0.95, 0.9, 0.75]
      xs.forEach((x, i) => {
        addCapsule(b, new vec3(x * 0.6, 0, 3.5), new vec3(x, 0.3, -3.4), 1.35, SKIN)
        const k = new vec3(x, 0.3, -3.4)
        const m = k.add(new vec3(x * 0.05, 1.9, -3.0).uniformScale(len[i]))
        const t = m.add(new vec3(0, 2.6, -0.5).uniformScale(len[i]))
        addCapsule(b, k, m, rad[i], SKIN)
        addCapsule(b, m, t, rad[i] * 0.9, SKIN)
      })
      // Thumb wraps up the left side.
      const tr = new vec3(-3.2, 0, 2.0)
      const tm = new vec3(-5.3, 1.8, -0.8)
      const tt = new vec3(-5.5, 4.0, -3.0)
      addCapsule(b, tr, tm, 1.1, SKIN)
      addCapsule(b, tm, tt, 0.95, SKIN)
      // Wrist, forearm, denim sleeve.
      addCapsule(b, new vec3(0, -0.3, 3.5), new vec3(0.6, -3.6, 17), 2.5, SKIN)
      addCapsule(b, new vec3(0.5, -3.0, 13), new vec3(1.4, -7.0, 32), 3.5, SLEEVE)
    })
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
    if (!camera) return
    const ct = camera.getTransform()
    const cr = ct.getWorldRotation()
    const target = ct.getWorldPosition().add(cr.multiplyVec3(OFFSET))
    const targetRot = cr.multiply(this.localRot)
    const rt = this.root.getTransform()
    if (!this.placed) {
      rt.setWorldPosition(target)
      rt.setWorldRotation(targetRot)
      this.placed = true
    } else {
      const k = 1 - Math.exp(-dt * FOLLOW_RATE)
      rt.setWorldPosition(vec3.lerp(rt.getWorldPosition(), target, k))
      rt.setWorldRotation(quat.slerp(rt.getWorldRotation(), targetRot, k))
    }
  }
}
