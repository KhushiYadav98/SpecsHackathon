// HoldHand.ts — visible virtual LEFT hand for the preview (stand-in).
//
// Palm up, fingers cupped, in the lower-left of the view (reference:
// devpost/Images/GrabAndPinchRef.png). A grabbed fruit rests in the palm.
// On Specs the user's real left hand does this. Built by RipenessReader.

import {meshObject} from "./MeshKit"
import {addArm, addFinger, addPalm, HandFrame, hp, hv, INDEX, MIDDLE, PINKY, RING, THUMB, withCurls} from "./Hand"

// Camera-relative placement (cm): left, down, ahead.
const OFFSET = new vec3(-9, -10, -50)
const HAND_SCALE = 0.9
// Palm tilted toward the user, fingers pointing forward-right.
const YAW = -0.35
const PITCH = 0.2

// Hand-local layout: palm faces +Y, fingers point -Z, thumb on -X (left hand, palm up).
const PALM_TOP = new vec3(0, 1.2, -0.8)   // surface a held fruit rests on

export class HoldHand {
  readonly root: SceneObject
  private readonly localRot = quat.angleAxis(YAW, vec3.up()).multiply(quat.angleAxis(PITCH, vec3.right()))

  constructor(parent: SceneObject) {
    this.root = global.scene.createSceneObject("LeftHand (holds fruit, stand-in)")
    this.root.setParent(parent)
    this.root.getTransform().setLocalScale(new vec3(HAND_SCALE, HAND_SCALE, HAND_SCALE))
    // Left hand, palm up: thumb toward -X, back of the hand down (-Y), fingers -Z.
    const F: HandFrame = {o: new vec3(0, 0, 0.3), t: new vec3(-1, 0, 0), d: new vec3(0, -1, 0), f: new vec3(0, 0, -1)}
    meshObject(this.root, "HandMesh", (b) => {
      addPalm(b, F)
      // Fingers cupped upward around the fruit, fanned slightly.
      const fingers: [number, number, typeof INDEX, number[]][] = [
        [3.0, 0.07, INDEX, [0.32, 0.42, 0.3]],
        [1.0, 0, MIDDLE, [0.36, 0.46, 0.32]],
        [-1.0, -0.06, RING, [0.4, 0.5, 0.34]],
        [-2.8, -0.14, PINKY, [0.48, 0.56, 0.36]],
      ]
      for (const [t, spread, spec, curls] of fingers) {
        addFinger(b, hp(F, t, 0.05, 3.6), hv(F, spread, 0, 1), hv(F, 0, 1, 0), withCurls(spec, curls))
      }
      // Thumb: out from the base of the palm, rising along the fruit's side.
      addFinger(b, hp(F, 2.6, -0.45, -1.5), hv(F, 0.75, -0.55, 0.6), hv(F, 0.45, 1, 0), withCurls(THUMB, [0, 0.18, 0.22]), false)
      // Forearm angling down and back toward the body; denim sleeve.
      addArm(b, F, hp(F, -0.6, 3.4, -16.5), 9.5)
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
    // Rigidly locked to the view (smoothing lagged the camera and shook).
    rt.setWorldPosition(target)
    rt.setWorldRotation(targetRot)
  }
}
