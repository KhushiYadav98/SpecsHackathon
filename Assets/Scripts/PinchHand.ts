// PinchHand.ts — visible virtual RIGHT hand for the preview (stand-in).
//
// On Specs the user's real right hand pinches. In the Lens Studio preview the
// right hand is only the mouse cursor, so this draws a translucent right hand in
// the lower-right of the view (reference: devpost/Images/handRef.png). While
// the mouse button (or real pinch) is held the thumb and index stay closed and
// open on release. While a fruit is being scanned, soft yellow glow ripples
// spread out from the pinch point.
//
// Built by RipenessReader; not a component. Sits lower-right so the result
// label (12 cm right of the held fruit) stays clear of it.

const MAT = requireAsset("../Materials/PropMat.mat") as Material

const SKIN = new vec4(0.93, 0.76, 0.63, 1)
const SLEEVE = new vec4(0.17, 0.21, 0.30, 1)
const LIGHT = new vec3(0.3, 0.8, 0.5).normalize()

// Placement relative to the camera (cm): lower-right, at arm's length.
const OFFSET_RIGHT = 12
const OFFSET_DOWN = 9.5
const OFFSET_AHEAD = 46
const HAND_SCALE = 0.85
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
const CLOSED_GAP = 0.45                         // tips touch without sinking into each other

// Glow ripples (hand-local cm, before HAND_SCALE).
const RIPPLE_COUNT = 5
const RIPPLE_LIFE = 1.7          // seconds a ripple takes to spread and fade
const RIPPLE_EVERY = 0.5         // spawn interval while active
const RIPPLE_R0 = 0.8
const RIPPLE_R1 = 5.0
const RIPPLE_W = 0.55            // glow band half-width at unit radius
const GLOW = new vec4(1.0, 0.82, 0.25, 1)
const GLOW_STRENGTH = 0.5        // peak brightness (additive)
const RIPPLE_SEGS = 48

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

function meshChild(parent: SceneObject, name: string, build: (b: MeshBuilder) => void, mat: Material = MAT): SceneObject {
  const so = global.scene.createSceneObject(name)
  so.setParent(parent)
  const b = builder()
  build(b)
  const rmv = so.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
  rmv.mesh = b.getMesh()
  rmv.mainMaterial = mat
  b.updateMesh()
  return so
}

// Additive, always-on-top material: black = invisible, so fading a ripple is
// just scaling its vertex colours toward black.
function glowMaterial(): Material {
  const m = MAT.clone()
  m.mainPass.blendMode = BlendMode.Add
  m.mainPass.depthTest = false
  m.mainPass.depthWrite = false
  return m
}

// Unit-radius soft ring in the XY plane: three vertex rows (inner dark, mid
// bright, outer dark) so additive blending reads as a glow. Double-sided.
class GlowRing {
  readonly obj: SceneObject
  private readonly b: MeshBuilder
  private readonly base: number[] = []   // per-vertex brightness 0..1
  age = RIPPLE_LIFE                      // >= LIFE = idle
  private shown = -1

  constructor(parent: SceneObject, name: string, mat: Material) {
    this.obj = global.scene.createSceneObject(name)
    this.obj.setParent(parent)
    this.b = builder()
    const data: number[] = []
    const idx: number[] = []
    const rows: [number, number][] = [[1 - RIPPLE_W, 0], [1, 1], [1 + RIPPLE_W * 0.6, 0]]
    for (let i = 0; i <= RIPPLE_SEGS; i++) {
      const t = (i / RIPPLE_SEGS) * Math.PI * 2
      for (const [r, k] of rows) {
        data.push(Math.cos(t) * r, Math.sin(t) * r, 0, 0, 0, 1, 0, 0, 0, 1)
        this.base.push(k)
      }
    }
    for (let i = 0; i < RIPPLE_SEGS; i++) {
      for (let j = 0; j < 2; j++) {
        const a = i * 3 + j
        const c = a + 3
        idx.push(a, a + 1, c, a + 1, c + 1, c)      // front
        idx.push(a, c, a + 1, a + 1, c, c + 1)      // back
      }
    }
    this.b.appendVerticesInterleaved(data)
    this.b.appendIndices(idx)
    const rmv = this.obj.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    rmv.mesh = this.b.getMesh()
    rmv.mainMaterial = mat
    rmv.setRenderOrder(210)
    this.b.updateMesh()
    this.obj.enabled = false
  }

  /** Brightness 0..1 applied to every vertex colour. */
  setAlpha(a: number): void {
    const q = Math.round(a * 50) / 50
    if (q === this.shown) return
    this.shown = q
    for (let v = 0; v < this.base.length; v++) {
      const k = this.base[v] * q
      const ring = Math.floor(v / 3)
      const t = (ring / RIPPLE_SEGS) * Math.PI * 2
      const r = [1 - RIPPLE_W, 1, 1 + RIPPLE_W * 0.6][v % 3]
      this.b.setVertexInterleaved(v, [Math.cos(t) * r, Math.sin(t) * r, 0, 0, 0, 1, GLOW.x * k, GLOW.y * k, GLOW.z * k, 1])
    }
    this.b.updateMesh()
  }
}

export class PinchHand {
  readonly root: SceneObject
  private index: SceneObject
  private thumb: SceneObject
  private ripples: GlowRing[] = []
  private rippleRoot: SceneObject
  private spawnTimer = 0
  private active = false   // a fruit is scanning → emit ripples
  private animT = 10     // seconds since the last pulse (large = idle)
  private held = false   // mouse button / real pinch currently down
  private closed = 0     // smoothed closure: 0 = open, 1 = pinched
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
      // Denim sleeve (as in the reference images).
      addCapsule(b, new vec3(0.9, -11, -1.1), new vec3(1.8, -26, -2.4), 3.5, SLEEVE)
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

    // Glow ripples spread from the pinch point.
    this.rippleRoot = global.scene.createSceneObject("PinchRipples")
    this.rippleRoot.setParent(this.root)
    this.rippleRoot.getTransform().setLocalPosition(PINCH_POINT)
    const gm = glowMaterial()
    for (let i = 0; i < RIPPLE_COUNT; i++) this.ripples.push(new GlowRing(this.rippleRoot, `Ripple${i}`, gm))

    this.pose(0)
  }

  /** Play one short pinch (close, hold, open) — for events with no release. */
  pulse(): void {
    this.animT = 0
  }

  /** Keep the fingers pinched while `down` (mouse button held / real pinch). */
  setHeld(down: boolean): void {
    this.held = down
  }

  /** Emit glow ripples while true (a fruit is being scanned). */
  setActive(on: boolean): void {
    if (on && !this.active) this.spawnTimer = RIPPLE_EVERY   // first ripple at once
    this.active = on
  }

  /** Number of ripples currently visible (for tests). */
  visibleRipples(): number {
    return this.ripples.filter((r) => r.obj.enabled).length
  }

  /** 0 = open, 1 = closed. */
  closure(): number {
    return this.closed
  }

  update(dt: number, camera: SceneObject | null): void {
    this.animT += dt
    // Close in ~0.12 s, open in ~0.25 s; stay closed while held.
    // (Close while wanted, else open. Comparing against `closed` made a fully
    // closed hand fall back open every other frame — the jitter.)
    const closing = this.held || this.animT < 0.25
    this.closed = closing
      ? Math.min(1, this.closed + dt / 0.12)
      : Math.max(0, this.closed - dt / 0.25)
    const c = this.closed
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
      // Rigidly locked to the view (smoothing lagged the camera and shook).
      rt.setWorldPosition(target)
      rt.setWorldRotation(targetRot)
      // Ripples face the user.
      this.rippleRoot.getTransform().setWorldRotation(ct.getWorldRotation())
    }
    this.updateRipples(dt)
  }

  private updateRipples(dt: number): void {
    if (this.active) {
      this.spawnTimer += dt
      if (this.spawnTimer >= RIPPLE_EVERY) {
        const free = this.ripples.find((r) => r.age >= RIPPLE_LIFE)
          ?? this.ripples.reduce((a, b) => (a.age > b.age ? a : b))
        free.age = 0
        this.spawnTimer = 0
      }
    }
    for (const r of this.ripples) {
      if (r.age >= RIPPLE_LIFE) {
        r.obj.enabled = false
        continue
      }
      r.age += dt
      const t = Math.min(1, r.age / RIPPLE_LIFE)
      const ease = 1 - Math.pow(1 - t, 2)          // fast start, slow end
      const rad = RIPPLE_R0 + (RIPPLE_R1 - RIPPLE_R0) * ease
      r.obj.getTransform().setLocalScale(new vec3(rad, rad, 1))
      const fadeIn = Math.min(1, t / 0.15)
      r.setAlpha(GLOW_STRENGTH * fadeIn * Math.pow(1 - t, 1.6))
      r.obj.enabled = t < 1
    }
  }

  // Aim and stretch the index and thumb so their tips sit on the targets.
  private pose(c: number): void {
    const gap = CLOSED_GAP + (OPEN_GAP - CLOSED_GAP) * (1 - c)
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
