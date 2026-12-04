// PinchHand.ts — visible virtual RIGHT hand for the preview (stand-in).
//
// On Specs the user's real right hand pinches. In the Lens Studio preview the
// right hand is only the mouse cursor, so this draws a translucent right hand in
// the lower-right of the view (reference: devpost/Images/handRef.png) with a
// gold ring at the thumb–index pinch point. pulse() plays a pinch: the thumb and
// index close, the ring pulses, then they open again.
//
// Built by RipenessReader; not a component.

const MAT = requireAsset("../Materials/PropMat.mat") as Material

const SKIN = new vec4(0.93, 0.76, 0.63, 1)
const GOLD = new vec4(1.0, 0.76, 0.28, 1)
const WHITE = new vec4(1, 1, 1, 1)
const LIGHT = new vec3(0.3, 0.8, 0.5).normalize()

// Placement relative to the camera (cm): lower-right, at arm's length.
const OFFSET_RIGHT = 7
const OFFSET_DOWN = 9
const OFFSET_AHEAD = 40
const HAND_SCALE = 0.85
const FOLLOW_RATE = 10            // higher = snappier follow
// Pose (as in handRef.png): forearm rising from the lower left, thumb pointing
// up, index curling over the top, pinch facing the user.
// Applied in order: YAW (back of hand turned 45° toward the user, thumb side
// nearest), then TILT (fingertips lean away), then ROLL (fingers point up-left).
const YAW_Y = -0.785
const TILT_X = -0.3
const ROLL_Z = 0.85

// Hand-local layout of a RIGHT hand: palm faces -X, fingers extend +Y, so the
// thumb/index side is +Z (a right hand held fingers-up with the palm facing
// left has its thumb toward the viewer).
const INDEX_ROOT = new vec3(-0.2, 3.8, 3.0)
const INDEX_TIP = new vec3(-1.2, 7.2, 0)        // relative to INDEX_ROOT, at rest
const THUMB_ROOT = new vec3(-1.8, 0, 3.4)
const THUMB_TIP = new vec3(-3.9, 5.2, 1.0)      // relative to THUMB_ROOT, at rest
const PINCH_POINT = new vec3(-7.0, 4.6, 4.2)    // where the tips meet
const OPEN_GAP = 2.2                            // each tip's distance from the pinch point when open

const RING_R = 2.0

function shade(c: vec4, n: vec3): vec4 {
  const k = 0.6 + 0.4 * Math.max(0, n.dot(LIGHT))
  return new vec4(c.x * k, c.y * k, c.z * k, c.w)
}

function builder(): MeshBuilder {
  const b = new MeshBuilder([
    {name: "position", components: 3},
    {name: "normal", components: 3, normalized: true},
    {name: "color", components: 4},
  ])
  b.topology = MeshTopology.Triangles
  b.indexType = MeshIndexType.UInt16
  return b
}

// Capsule with sphere centres at `from` and `to`.
function addCapsule(b: MeshBuilder, from: vec3, to: vec3, r: number, color: vec4): void {
  const R = 10
  const S = 14
  const axisV = to.sub(from)
  const a = axisV.length > 1e-4 ? axisV.normalize() : vec3.up()
  const ref = Math.abs(a.y) < 0.9 ? vec3.up() : vec3.right()
  const u = ref.cross(a).normalize()
  const v = u.cross(a)    // u × v = -a, matching the winding below
  const rings: [number, vec3][] = []
  for (let i = 0; i <= R / 2; i++) rings.push([(i / R) * Math.PI, to])
  for (let i = R / 2; i <= R; i++) rings.push([(i / R) * Math.PI, from])
  const base = b.getVerticesCount()
  const data: number[] = []
  const idx: number[] = []
  for (const [th, c] of rings) {
    for (let j = 0; j <= S; j++) {
      const ph = (j / S) * Math.PI * 2
      const n = a.uniformScale(Math.cos(th))
        .add(u.uniformScale(Math.sin(th) * Math.cos(ph)))
        .add(v.uniformScale(Math.sin(th) * Math.sin(ph)))
      const p = c.add(n.uniformScale(r))
      const col = shade(color, n)
      data.push(p.x, p.y, p.z, n.x, n.y, n.z, col.x, col.y, col.z, col.w)
    }
  }
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < S; j++) {
      const p0 = base + i * (S + 1) + j
      const p1 = p0 + S + 1
      idx.push(p0, p0 + 1, p1, p0 + 1, p1 + 1, p1)
    }
  }
  b.appendVerticesInterleaved(data)
  b.appendIndices(idx)
}

// Flat annulus in the XY plane facing +Z (and -Z).
function addFlatRing(b: MeshBuilder, r: number, w: number, color: vec4, segs = 40): void {
  const base = b.getVerticesCount()
  const data: number[] = []
  const idx: number[] = []
  for (const nz of [1, -1]) {
    const off = base + data.length / 10
    for (let i = 0; i <= segs; i++) {
      const t = (i / segs) * Math.PI * 2
      for (const rr of [r - w / 2, r + w / 2]) {
        data.push(Math.cos(t) * rr, Math.sin(t) * rr, 0, 0, 0, nz, color.x, color.y, color.z, color.w)
      }
    }
    for (let i = 0; i < segs; i++) {
      const p = off + i * 2
      if (nz > 0) idx.push(p, p + 1, p + 2, p + 1, p + 3, p + 2)
      else idx.push(p, p + 2, p + 1, p + 1, p + 2, p + 3)
    }
  }
  b.appendVerticesInterleaved(data)
  b.appendIndices(idx)
}

// Flat rectangle in the XY plane, both sides.
function addFlatRect(b: MeshBuilder, cx: number, cy: number, w: number, h: number, color: vec4): void {
  const base = b.getVerticesCount()
  const data: number[] = []
  for (const nz of [1, -1]) {
    for (const [x, y] of [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]) {
      data.push(cx + x, cy + y, 0.01 * nz, 0, 0, nz, color.x, color.y, color.z, color.w)
    }
  }
  b.appendVerticesInterleaved(data)
  b.appendIndices([base, base + 1, base + 2, base, base + 2, base + 3,
    base + 4, base + 6, base + 5, base + 4, base + 7, base + 6])
}

function meshChild(parent: SceneObject, name: string, build: (b: MeshBuilder) => void): SceneObject {
  const so = global.scene.createSceneObject(name)
  so.setParent(parent)
  const b = builder()
  build(b)
  const rmv = so.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
  rmv.mesh = b.getMesh()
  rmv.mainMaterial = MAT
  b.updateMesh()
  return so
}

export class PinchHand {
  readonly root: SceneObject
  private index: SceneObject
  private thumb: SceneObject
  private ring: SceneObject
  private animT = 10     // seconds since the last pulse (large = idle)
  private placed = false
  private readonly localRot = quat.angleAxis(ROLL_Z, vec3.forward())
    .multiply(quat.angleAxis(TILT_X, vec3.right()))
    .multiply(quat.angleAxis(YAW_Y, vec3.up()))
  private readonly sep = INDEX_ROOT.sub(THUMB_ROOT).normalize()

  constructor(parent: SceneObject) {
    this.root = global.scene.createSceneObject("RightHand (mouse pinch, stand-in)")
    this.root.setParent(parent)
    this.root.getTransform().setLocalScale(new vec3(HAND_SCALE, HAND_SCALE, HAND_SCALE))

    meshChild(this.root, "PalmAndFingers", (b) => {
      // Palm: four metacarpals blend into one shape.
      for (const z of [3.0, 1.0, -1.0, -2.8]) addCapsule(b, new vec3(0.2, -2.6, z * 0.8), new vec3(0, 3.8, z), 1.25, SKIN)
      // Forearm, running down and back out of view.
      addCapsule(b, new vec3(0.4, -2.8, 0), new vec3(1.2, -16, -1.5), 2.6, SKIN)
      // Middle, ring, pinky: curled toward the palm.
      const fingers: [number, number][] = [[1.0, 0.85], [-1.0, 0.8], [-2.8, 0.7]]
      for (const [z, r] of fingers) {
        const k = new vec3(0, 3.8, z)
        const mid = new vec3(-1.3, 6.4, z)
        const tip = new vec3(-3.0, 5.3, z)
        addCapsule(b, k, mid, r, SKIN)
        addCapsule(b, mid, tip, r * 0.92, SKIN)
      }
    })

    this.index = global.scene.createSceneObject("Index")
    this.index.setParent(this.root)
    this.index.getTransform().setLocalPosition(INDEX_ROOT)
    meshChild(this.index, "IndexMesh", (b) => {
      const k = new vec3(0, 4.0, 0)
      addCapsule(b, vec3.zero(), k, 0.88, SKIN)
      addCapsule(b, k, INDEX_TIP, 0.78, SKIN)
    })

    this.thumb = global.scene.createSceneObject("Thumb")
    this.thumb.setParent(this.root)
    this.thumb.getTransform().setLocalPosition(THUMB_ROOT)
    meshChild(this.thumb, "ThumbMesh", (b) => {
      const k = new vec3(-2.1, 2.6, 0.6)
      addCapsule(b, vec3.zero(), k, 1.05, SKIN)
      addCapsule(b, k, THUMB_TIP, 0.92, SKIN)
    })

    // Gold ring at the pinch point with a white "scan" viewfinder inside.
    this.ring = meshChild(this.root, "PinchRing", (b) => {
      addFlatRing(b, RING_R, 0.45, GOLD)
      addFlatRing(b, RING_R + 0.55, 0.12, new vec4(1, 0.9, 0.6, 1))
      const s = 0.75    // half-size of the viewfinder square
      const L = 0.55    // corner arm length
      const T = 0.14    // line thickness
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
        addFlatRect(b, sx * (s - L / 2), sy * s, L, T, WHITE)
        addFlatRect(b, sx * s, sy * (s - L / 2), T, L, WHITE)
      }
    })
    this.ring.getTransform().setLocalPosition(PINCH_POINT)

    this.pose(0)
  }

  /** Play one pinch (close, hold, open). */
  pulse(): void {
    this.animT = 0
  }

  /** 0 = open, 1 = closed. */
  closure(): number {
    const t = this.animT
    if (t < 0.12) return t / 0.12
    if (t < 0.25) return 1
    if (t < 0.5) return 1 - (t - 0.25) / 0.25
    return 0
  }

  update(dt: number, camera: SceneObject | null): void {
    this.animT += dt
    const c = this.closure()
    this.pose(c)

    if (camera) {
      const ct = camera.getTransform()
      const look = ct.forward.uniformScale(-1)   // camera looks along -forward
      const target = ct.getWorldPosition()
        .add(ct.right.uniformScale(OFFSET_RIGHT))
        .add(ct.up.uniformScale(-OFFSET_DOWN))
        .add(look.uniformScale(OFFSET_AHEAD))
      const targetRot = ct.getWorldRotation().multiply(this.localRot)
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
      // Ring faces the user and pulses with the pinch.
      this.ring.getTransform().setWorldRotation(ct.getWorldRotation())
    }
    const s = 1 + 0.35 * c
    this.ring.getTransform().setLocalScale(new vec3(s, s, s))
  }

  // Aim and stretch the index and thumb so their tips sit on the targets.
  private pose(c: number): void {
    const gap = OPEN_GAP * (1 - c)
    this.aim(this.index, INDEX_ROOT, INDEX_TIP, PINCH_POINT.add(this.sep.uniformScale(gap)))
    this.aim(this.thumb, THUMB_ROOT, THUMB_TIP, PINCH_POINT.sub(this.sep.uniformScale(gap)))
  }

  private aim(finger: SceneObject, root: vec3, restTip: vec3, target: vec3): void {
    const want = target.sub(root)
    const rot = quat.rotationFromTo(restTip.normalize(), want.normalize())
    const sc = want.length / restTip.length
    const t = finger.getTransform()
    t.setLocalRotation(rot)
    t.setLocalScale(new vec3(sc, sc, sc))
  }
}
