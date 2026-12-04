// RipenessReader.ts — Ripeness Reader prototype (devpost/design-brief.md).
//
// PREVIEW STAND-IN: real Specs would detect the fruit held in the user's real
// left hand. Object detection cannot run in the Lens Studio preview, so this
// script builds a virtual table with three hard-coded tomatoes and a
// keyboard-driven virtual LEFT hand. "Scanning" looks up the held tomato's
// predefined result. The RIGHT hand is the standard Interaction Kit hand /
// mouse: any free pinch (mouse left-click in Interactive Preview) triggers it.
//
// Keys (preview only): Arrows = left hand left/right/up/down, I/K = forward/back,
// G = grab nearest tomato / release it back to its home spot.
// The Specs preview keeps the arrow keys for its own camera, so they never reach
// the Lens there. J/L (left/right) and U/O (up/down) do the same job next to I/K.
//
// Test hooks for LEAF: RipenessReader.instance exposes moveHand(), pressG(),
// pinch(), getState(). Every state change also prints a "[RR]" log line.

import {HandInputData} from "InteractionKit.lspkg/Providers/HandInputData/HandInputData"
import {InteractionManager} from "InteractionKit.lspkg/Core/InteractionManager/InteractionManager"
import {InteractorInputType, InteractorTriggerType} from "InteractionKit.lspkg/Core/Interactor/Interactor"
import {PinchHand} from "./PinchHand"

// Unlit material with Vertex Color = Base Color: every mesh below carries its
// own colours (with baked shading), so one material serves the whole scene.
const PROP_MAT = requireAsset("../Materials/PropMat.mat") as Material

// ─── World layout (cm). Camera = tracking origin at eye height, facing -Z. ───
const EYE_HEIGHT = 150               // floor sits this far below the eyes
const FLOOR_Y = -EYE_HEIGHT
const TABLE_DIST = 110               // table centre, in front of the user
const TABLE_H = 75
const TABLE_W = 100
const TABLE_D = 60
const TABLE_TOP_T = 3                // tabletop thickness
const TOP_Y = FLOOR_Y + TABLE_H      // upper surface of the tabletop
const TOMATO_D = 7
const TOMATO_R = TOMATO_D / 2
const TOMATO_GAP = 20
const HAND_START = new vec3(-35, TOP_Y + 20, -TABLE_DIST)

// ─── Behaviour tuning (brief defaults) ───────────────────────────────────────
const MOVE_KEYS = [Keys.Left, Keys.Right, Keys.Up, Keys.Down, Keys.J, Keys.L, Keys.U, Keys.O, Keys.I, Keys.K]
const HAND_SPEED = 30                // cm / s while a key is held
const STEP_FALLBACK = 2              // cm per key-press if KeyboardManager is missing
// Grab reach: within GRAB_RADIUS sideways (over the table plane) and up to
// GRAB_REACH_V above/below. Hovering over a tomato is enough; the keyboard hand
// gives poor depth cues, so a pure 3D radius felt unreachable in testing.
const GRAB_RADIUS = 15
const GRAB_REACH_V = 30
const GRIP_OFFSET = new vec3(5.5, 0, 0)   // hand-local: tomato sits against the palm (+X side)
const HAND_YAW = -Math.PI / 4          // palm turned 45° toward the user so the hand reads from the front
const LABEL_OFFSET = new vec3(12, 0, 8)   // right of tomato, nearer the user
const SCAN_SECONDS = 1.0
const HINT_SECONDS = 2.0
const PINCH_DEBOUNCE = 0.15          // one click can arrive via hand AND interactor

// ─── Type ───────────────────────────────────────────────────────────────────
// Text size is em-height-ish; ~48 ≈ 3 cm line at this distance. Line 1 ~2.5 cm.
const TITLE_SIZE = 44
const BODY_SIZE = 40
const LABEL_W = 30
const WHITE = new vec4(1, 1, 1, 1)

type Ripeness = "ripe" | "unripe" | "rotten"
interface TomatoData {
  id: string
  ripeness: Ripeness
  color: vec4
  result: string
}

// Predefined "detection" results — the stand-in for real recognition.
const TOMATOES: TomatoData[] = [
  {id: "green", ripeness: "unripe", color: new vec4(0.40, 0.80, 0.22, 1), result: "Unripe! Not good enough to buy"},
  {id: "red", ripeness: "ripe", color: new vec4(0.95, 0.16, 0.10, 1), result: "Ripe! Good to eat!"},
  {id: "brown", ripeness: "rotten", color: new vec4(0.58, 0.36, 0.16, 1), result: "Rotten!"},
]

// Fixed light for baked shading (unlit material): from upper-front-right.
const LIGHT = new vec3(0.4, 0.8, 0.45).normalize()
function shade(c: vec4, n: vec3): vec4 {
  const k = 0.55 + 0.45 * Math.max(0, n.dot(LIGHT))
  return new vec4(c.x * k, c.y * k, c.z * k, c.w)
}

function newBuilder(): MeshBuilder {
  const b = new MeshBuilder([
    {name: "position", components: 3},
    {name: "normal", components: 3, normalized: true},
    {name: "color", components: 4},
  ])
  b.topology = MeshTopology.Triangles
  b.indexType = MeshIndexType.UInt16
  return b
}

// Axis-aligned box centred at `c`, flat-shaded per face.
function addBox(b: MeshBuilder, c: vec3, size: vec3, color: vec4): void {
  const h = size.uniformScale(0.5)
  const faces: [vec3, vec3, vec3][] = [
    // normal, u axis, v axis   (u x v = normal → CCW seen from outside)
    [new vec3(1, 0, 0), new vec3(0, 0, -1), new vec3(0, 1, 0)],
    [new vec3(-1, 0, 0), new vec3(0, 0, 1), new vec3(0, 1, 0)],
    [new vec3(0, 1, 0), new vec3(1, 0, 0), new vec3(0, 0, -1)],
    [new vec3(0, -1, 0), new vec3(1, 0, 0), new vec3(0, 0, 1)],
    [new vec3(0, 0, 1), new vec3(1, 0, 0), new vec3(0, 1, 0)],
    [new vec3(0, 0, -1), new vec3(-1, 0, 0), new vec3(0, 1, 0)],
  ]
  const data: number[] = []
  const idx: number[] = []
  for (const [n, u, v] of faces) {
    const base = b.getVerticesCount() + data.length / 10
    const center = c.add(new vec3(n.x * h.x, n.y * h.y, n.z * h.z))
    const ue = new vec3(u.x * h.x, u.y * h.y, u.z * h.z)
    const ve = new vec3(v.x * h.x, v.y * h.y, v.z * h.z)
    const col = shade(color, n)
    const corners = [
      center.sub(ue).sub(ve), center.add(ue).sub(ve),
      center.add(ue).add(ve), center.sub(ue).add(ve),
    ]
    for (const p of corners) data.push(p.x, p.y, p.z, n.x, n.y, n.z, col.x, col.y, col.z, col.w)
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }
  b.appendVerticesInterleaved(data)
  b.appendIndices(idx)
}

// Smooth UV-sphere, squashed in Y (tomatoes are a bit flat). `spots` darkens
// patches (rotten tomato).
function addSphere(b: MeshBuilder, c: vec3, r: vec3, color: vec4, spots = false): void {
  const rings = 14
  const segs = 20
  const base = b.getVerticesCount()
  const data: number[] = []
  const idx: number[] = []
  for (let i = 0; i <= rings; i++) {
    const th = (i / rings) * Math.PI
    for (let j = 0; j <= segs; j++) {
      const ph = (j / segs) * Math.PI * 2
      const n = new vec3(Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph))
      const p = c.add(new vec3(n.x * r.x, n.y * r.y, n.z * r.z))
      let col = color
      if (spots) {
        const s = Math.sin(ph * 3 + 1.3) * Math.sin(th * 4)
        if (s > 0.55) col = new vec4(color.x * 0.55, color.y * 0.5, color.z * 0.45, 1)
      }
      col = shade(col, n)
      data.push(p.x, p.y, p.z, n.x, n.y, n.z, col.x, col.y, col.z, col.w)
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < segs; j++) {
      const a = base + i * (segs + 1) + j
      const d = a + segs + 1
      idx.push(a, a + 1, d, a + 1, d + 1, d)
    }
  }
  b.appendVerticesInterleaved(data)
  b.appendIndices(idx)
}

// Flat annulus in the XZ plane (y = 0), visible from above and below.
function addRing(b: MeshBuilder, radius: number, width: number, color: vec4, segs = 32): void {
  const base = b.getVerticesCount()
  const data: number[] = []
  const idx: number[] = []
  for (const ny of [1, -1]) {
    const off = base + data.length / 10
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2
      for (const r of [radius - width / 2, radius + width / 2]) {
        data.push(Math.cos(a) * r, 0, Math.sin(a) * r, 0, ny, 0, color.x, color.y, color.z, color.w)
      }
    }
    for (let i = 0; i < segs; i++) {
      const v = off + i * 2
      if (ny > 0) idx.push(v, v + 2, v + 1, v + 1, v + 2, v + 3)
      else idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2)
    }
  }
  b.appendVerticesInterleaved(data)
  b.appendIndices(idx)
}

function meshObject(parent: SceneObject, name: string, build: (b: MeshBuilder) => void): SceneObject {
  const so = global.scene.createSceneObject(name)
  so.setParent(parent)
  const b = newBuilder()
  build(b)
  const rmv = so.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
  rmv.mesh = b.getMesh()
  rmv.mainMaterial = PROP_MAT
  b.updateMesh()
  return so
}

function textLine(parent: SceneObject, name: string, size: number, y: number): Text {
  const so = global.scene.createSceneObject(name)
  so.setParent(parent)
  so.getTransform().setLocalPosition(new vec3(0, y, 0))
  const t = so.createComponent("Component.Text") as Text
  t.text = ""
  t.depthTest = false     // always readable, even when the hand/tomato is near
  t.size = size
  t.weight = 700
  const h = size * (3.0 / 48)
  t.layoutRect = Rect.create(-LABEL_W / 2, LABEL_W / 2, -h / 2, h / 2)
  t.horizontalOverflow = HorizontalOverflow.Overflow
  t.horizontalAlignment = HorizontalAlignment.Left
  t.verticalAlignment = VerticalAlignment.Center
  t.textFill.mode = TextFillMode.Solid
  t.textFill.color = WHITE   // bright white: ripeness is carried by words, not colour
  return t
}

interface Tomato {
  data: TomatoData
  obj: SceneObject
  home: vec3
}

@component
export class RipenessReader extends BaseScriptComponent {
  static instance: RipenessReader | null = null

  private root!: SceneObject
  private hand!: SceneObject
  private tomatoes: Tomato[] = []
  private held: Tomato | null = null

  private labelRoot!: SceneObject
  private line1!: Text
  private line2!: Text
  private camera: SceneObject | null = null

  // label: "hidden" | "scanning" | "result" | "hint"
  private labelMode: "hidden" | "scanning" | "result" | "hint" = "hidden"
  private labelTimer = 0
  private clock = 0
  private lastPinchAt = -10
  private triggerWas = new Map<object, boolean>()
  private keyboardOk = false
  private guideLine!: SceneObject      // vertical line from the grip down to the tabletop
  private guideRing!: SceneObject      // ring on the tabletop under the grip
  private highlightRing!: SceneObject  // ring around the tomato G would grab
  private wasMoving = false
  private seenKeys = new Set<Keys>()
  private rightHand!: PinchHand        // visible stand-in for the mouse-driven right hand

  onAwake(): void {
    RipenessReader.instance = this
    this.root = this.getSceneObject()
    this.buildTable()
    this.buildTomatoes()
    this.buildHand()
    this.buildGuides()
    this.buildLabel()
    this.rightHand = new PinchHand(this.root)
    this.camera = this.findCamera()

    this.keyboardOk = typeof KeyboardManager !== "undefined" &&
      typeof KeyboardManager.isKeyPressed === "function"
    this.log(`ready keyboardManager=${this.keyboardOk}`)

    this.createEvent("KeyPressEvent").bind((e: KeyPressEvent) => this.onKey(e.key))
    this.createEvent("UpdateEvent").bind(() => this.onUpdate())

    // IK subscriptions bind at OnStart (IK init order rule).
    this.createEvent("OnStartEvent").bind(() => {
      try {
        const right = HandInputData.getInstance().getHand("right")
        right.onPinchDown.add(() => this.pinch("hand"))
      } catch (err) {
        this.log(`right-hand pinch unavailable: ${err}`)
      }
    })
  }

  // ─── Public test hooks ─────────────────────────────────────────────────────

  /** Move the virtual left hand by a world-space delta (cm). */
  moveHand(dx: number, dy: number, dz: number): void {
    const t = this.hand.getTransform()
    t.setWorldPosition(t.getWorldPosition().add(new vec3(dx, dy, dz)))
    this.followHeld()
  }

  /** Teleport the virtual left hand (cm, world). */
  setHandPosition(x: number, y: number, z: number): void {
    this.hand.getTransform().setWorldPosition(new vec3(x, y, z))
    this.followHeld()
  }

  /** Same as pressing G. */
  pressG(): void {
    if (this.held) this.release()
    else this.grab()
  }

  /** Same as a right-hand pinch. */
  pinch(source = "test"): void {
    if (this.clock - this.lastPinchAt < PINCH_DEBOUNCE) return
    this.lastPinchAt = this.clock
    this.rightHand.pulse()
    this.log(`pinch source=${source}`)
    if (this.labelMode === "result" || this.labelMode === "scanning") {
      this.setLabel("hidden")
      return
    }
    if (this.held) this.setLabel("scanning")
    else this.setLabel("hint")
  }

  getState(): any {
    const hp = this.hand.getTransform().getWorldPosition()
    const gp = this.gripPoint()
    const lp = this.labelRoot.getTransform().getWorldPosition()
    return {
      hand: [hp.x, hp.y, hp.z],
      grip: [gp.x, gp.y, gp.z],
      label: [lp.x, lp.y, lp.z],
      held: this.held ? this.held.data.id : null,
      labelMode: this.labelMode,
      labelVisible: this.labelRoot.enabled,
      line1: this.line1.text,
      line2: this.line2.text,
      tableTopY: TOP_Y,
      tomatoes: this.tomatoes.map((t) => {
        const p = t.obj.getTransform().getWorldPosition()
        return {id: t.data.id, pos: [p.x, p.y, p.z], home: [t.home.x, t.home.y, t.home.z],
          atHome: p.distance(t.home) < 0.01, visible: t.obj.isEnabledInHierarchy}
      }),
    }
  }

  // ─── Input ─────────────────────────────────────────────────────────────────

  private onKey(key: Keys): void {
    if (key === Keys.G) {
      this.pressG()
      return
    }
    const d = this.keyDir(key)
    if (!d) return
    if (!this.seenKeys.has(key)) {
      this.seenKeys.add(key)
      this.log(`key received: ${Keys[key] ?? key}`)
    }
    // Step per press when the held-key poll can't see this key (no
    // KeyboardManager, or the key only arrives as an event). OS key-repeat
    // makes holding it move continuously.
    if (!this.keyboardOk || !KeyboardManager.isKeyPressed(key)) {
      this.moveHand(d.x * STEP_FALLBACK, d.y * STEP_FALLBACK, d.z * STEP_FALLBACK)
    }
  }

  private keyDir(key: Keys): vec3 | null {
    switch (key) {
      case Keys.Left: case Keys.J: return new vec3(-1, 0, 0)
      case Keys.Right: case Keys.L: return new vec3(1, 0, 0)
      case Keys.Up: case Keys.U: return new vec3(0, 1, 0)
      case Keys.Down: case Keys.O: return new vec3(0, -1, 0)
      case Keys.I: return new vec3(0, 0, -1)   // forward = away from the user
      case Keys.K: return new vec3(0, 0, 1)
      default: return null
    }
  }

  private pollKeys(dt: number): void {
    if (!this.keyboardOk) return
    let d = vec3.zero()
    for (const k of MOVE_KEYS) {
      if (KeyboardManager.isKeyPressed(k)) d = d.add(this.keyDir(k)!)
    }
    const moving = d.length > 0
    if (moving) {
      const s = HAND_SPEED * dt
      this.moveHand(d.x * s, d.y * s, d.z * s)
    } else if (this.wasMoving) {
      const n = this.nearest()
      this.log(`hand stopped: nearest=${n.t.data.id} ${n.d.toFixed(1)} cm sideways, ${n.v.toFixed(1)} cm above${n.ok ? " (G will grab)" : ""}`)
    }
    this.wasMoving = moving
  }

  // Free pinch from any right-hand or mouse interactor (Interactive Preview
  // click). Rising edge of the trigger only. No interactables exist in this
  // scene, so nothing can swallow the pinch.
  private pollInteractors(): void {
    let list: any[] = []
    try {
      list = InteractionManager.getInstance().getInteractorsByType(
        InteractorInputType.RightHand | InteractorInputType.Mouse) as any[]
    } catch (e) {
      return
    }
    for (const it of list) {
      const on = it.currentTrigger !== undefined && it.currentTrigger !== InteractorTriggerType.None
      const was = this.triggerWas.get(it) ?? false
      if (on && !was) this.pinch("interactor")
      this.triggerWas.set(it, on)
    }
  }

  // ─── Grab / release ────────────────────────────────────────────────────────

  private gripPoint(): vec3 {
    const t = this.hand.getTransform()
    return t.getWorldPosition().add(t.getWorldRotation().multiplyVec3(GRIP_OFFSET))
  }

  /** Nearest tomato to the grip by sideways distance; d = sideways cm, v = vertical cm. */
  private nearest(): {t: Tomato; d: number; v: number; ok: boolean} {
    const g = this.gripPoint()
    let best = this.tomatoes[0]
    let bestD = Number.MAX_VALUE
    let bestV = 0
    for (const t of this.tomatoes) {
      const p = t.obj.getTransform().getWorldPosition()
      const d = new vec2(p.x - g.x, p.z - g.z).length
      if (d < bestD) {
        best = t
        bestD = d
        bestV = g.y - p.y
      }
    }
    return {t: best, d: bestD, v: bestV, ok: bestD <= GRAB_RADIUS && Math.abs(bestV) <= GRAB_REACH_V}
  }

  private grab(): void {
    const n = this.nearest()
    const best = n.t
    const bestD = n.d
    if (!n.ok) {
      const g = this.gripPoint()
      this.log(`grab none: nearest=${best.data.id} is ${bestD.toFixed(1)} cm sideways (needs <= ${GRAB_RADIUS}), ${n.v.toFixed(1)} cm above (needs <= ${GRAB_REACH_V}) grip=(${g.x.toFixed(0)}, ${g.y.toFixed(0)}, ${g.z.toFixed(0)})`)
      return
    }
    this.held = best
    this.followHeld()
    this.log(`grab ${best.data.id} dist=${bestD.toFixed(1)}`)
  }

  private release(): void {
    if (!this.held) return
    const t = this.held
    this.held = null
    t.obj.getTransform().setWorldPosition(t.home)
    if (this.labelMode !== "hidden") this.setLabel("hidden")
    this.log(`release ${t.data.id} -> home`)
  }

  private followHeld(): void {
    if (this.held) this.held.obj.getTransform().setWorldPosition(this.gripPoint())
    if (this.labelMode !== "hidden") this.placeLabel()   // label moves with the tomato in the same frame
  }

  // ─── Label ─────────────────────────────────────────────────────────────────

  private setLabel(mode: "hidden" | "scanning" | "result" | "hint"): void {
    this.labelMode = mode
    this.labelTimer = 0
    if (mode === "hidden") {
      this.line1.text = ""
      this.line2.text = ""
    } else if (mode === "scanning") {
      this.line1.text = "Scanning…"
      this.line2.text = ""
    } else if (mode === "result" && this.held) {
      this.line1.text = "Tomato"
      this.line2.text = this.held.data.result
    } else if (mode === "hint") {
      this.line1.text = "Hold a tomato to scan"
      this.line2.text = ""
    }
    this.labelRoot.enabled = mode !== "hidden"
    this.placeLabel()
    this.log(`label ${mode}${mode === "result" ? ` "${this.line1.text} | ${this.line2.text}"` : ""}`)
  }

  private placeLabel(): void {
    const anchor = this.held
      ? this.held.obj.getTransform().getWorldPosition()
      : this.gripPoint()
    const pos = anchor.add(LABEL_OFFSET)
    const t = this.labelRoot.getTransform()
    t.setWorldPosition(pos)
    if (this.camera) {
      const toCam = this.camera.getTransform().getWorldPosition().sub(pos)
      if (toCam.length > 0.001) {
        // Face the user (text front is +Z); keep it upright.
        const flat = new vec3(toCam.x, 0, toCam.z)
        if (flat.length > 0.001) t.setWorldRotation(quat.lookAt(flat.normalize(), vec3.up()))
      }
    }
  }

  // ─── Frame ─────────────────────────────────────────────────────────────────

  private onUpdate(): void {
    const dt = getDeltaTime()
    const before = this.clock
    this.clock += dt
    if (before < 1 && this.clock >= 1 && this.camera) {
      const c = this.camera.getTransform()
      this.log(`camera pos=${c.getWorldPosition()} fwd=${c.forward}`)
    }
    this.pollKeys(dt)
    this.pollInteractors()
    this.updateGuides()
    this.rightHand.update(dt, this.camera)

    if (this.labelMode !== "hidden") {
      this.labelTimer += dt
      if (this.labelMode === "scanning" && this.labelTimer >= SCAN_SECONDS) {
        if (this.held) this.setLabel("result")
        else this.setLabel("hidden")
      } else if (this.labelMode === "hint" && this.labelTimer >= HINT_SECONDS) {
        this.setLabel("hidden")
      }
      this.placeLabel()   // follows the tomato while held
    }
  }

  // ─── Builders ──────────────────────────────────────────────────────────────

  private buildTable(): void {
    const table = global.scene.createSceneObject("Table (stand-in)")
    table.setParent(this.root)
    table.getTransform().setWorldPosition(new vec3(0, 0, -TABLE_DIST))
    const wood = new vec4(0.82, 0.62, 0.40, 1)
    const leg = new vec4(0.62, 0.45, 0.28, 1)
    meshObject(table, "TableMesh", (b) => {
      addBox(b, new vec3(0, TOP_Y - TABLE_TOP_T / 2, 0), new vec3(TABLE_W, TABLE_TOP_T, TABLE_D), wood)
      const legH = TABLE_H - TABLE_TOP_T
      const lx = TABLE_W / 2 - 4
      const lz = TABLE_D / 2 - 4
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        addBox(b, new vec3(sx * lx, FLOOR_Y + legH / 2, sz * lz), new vec3(4, legH, 4), leg)
      }
    })
    // Keep the stand-in obvious: a caption on the table's front edge.
    const cap = global.scene.createSceneObject("StandInCaption")
    cap.setParent(table)
    cap.getTransform().setLocalPosition(new vec3(0, TOP_Y + 1.5, TABLE_D / 2 - 6))
    cap.getTransform().setLocalRotation(quat.fromEulerAngles(-Math.PI / 2 * 0.6, 0, 0))
    const t = cap.createComponent("Component.Text") as Text
    t.text = "Preview stand-in: simulated tomatoes"
    t.size = 24
    t.depthTest = true
    t.horizontalAlignment = HorizontalAlignment.Center
    t.textFill.mode = TextFillMode.Solid
    t.textFill.color = new vec4(0.85, 0.85, 0.85, 1)
  }

  private buildTomatoes(): void {
    TOMATOES.forEach((d, i) => {
      const home = new vec3((i - 1) * TOMATO_GAP, TOP_Y + TOMATO_R * 0.85, -TABLE_DIST)
      const so = meshObject(this.root, `Tomato_${d.id}`, (b) => {
        addSphere(b, vec3.zero(), new vec3(TOMATO_R, TOMATO_R * 0.85, TOMATO_R), d.color, d.ripeness === "rotten")
        // Calyx + stem on top.
        const stemCol = d.ripeness === "rotten" ? new vec4(0.35, 0.30, 0.12, 1) : new vec4(0.20, 0.55, 0.15, 1)
        addBox(b, new vec3(0, TOMATO_R * 0.85, 0), new vec3(2.4, 0.4, 0.6), stemCol)
        addBox(b, new vec3(0, TOMATO_R * 0.85, 0), new vec3(0.6, 0.4, 2.4), stemCol)
        addBox(b, new vec3(0, TOMATO_R * 0.85 + 0.6, 0), new vec3(0.35, 1.2, 0.35), stemCol)
      })
      so.getTransform().setWorldPosition(home)
      this.tomatoes.push({data: d, obj: so, home})
    })
  }

  // A simple left hand: vertical palm facing +X (toward the tomato), four
  // fingers up and slightly curled, thumb toward the user.
  private buildHand(): void {
    const skin = new vec4(0.96, 0.80, 0.66, 1)
    this.hand = meshObject(this.root, "LeftHand (keyboard)", (b) => {
      addBox(b, new vec3(0, 0, 0), new vec3(2.2, 9, 8.5), skin)               // palm
      const fz = [-3.2, -1.1, 1.0, 3.0]
      const fl = [7.0, 8.0, 7.6, 6.0]
      fz.forEach((z, i) => {
        addBox(b, new vec3(0.6, 4.5 + fl[i] / 2, z), new vec3(1.8, fl[i], 1.8), skin)
        addBox(b, new vec3(2.0, 4.5 + fl[i] - 0.6, z), new vec3(1.6, 1.4, 1.7), skin) // curled tip
      })
      addBox(b, new vec3(1.4, -1.0, 5.2), new vec3(1.8, 2.0, 5.0), skin)      // thumb
      addBox(b, new vec3(0, -6.5, 0), new vec3(3.2, 4.0, 6.0), new vec4(0.55, 0.65, 0.85, 1)) // sleeve
    })
    this.hand.getTransform().setWorldPosition(HAND_START)
    this.hand.getTransform().setWorldRotation(quat.fromEulerAngles(0, HAND_YAW, 0))
  }

  // Depth cues for the keyboard hand (preview stand-in): a line dropping from
  // the grip to the tabletop with a ring where it lands, and a ring around the
  // tomato that G would grab. White/light so they show on an additive display.
  private buildGuides(): void {
    const light = new vec4(0.9, 0.95, 1, 1)
    this.guideLine = meshObject(this.root, "HandGuideLine", (b) => {
      addBox(b, new vec3(0, -0.5, 0), new vec3(0.25, 1, 0.25), light)   // unit height, top at y=0
    })
    this.guideRing = meshObject(this.root, "HandGuideRing", (b) => addRing(b, 2.2, 0.35, light))
    this.highlightRing = meshObject(this.root, "GrabHighlight", (b) => addRing(b, TOMATO_R + 1.6, 0.6, new vec4(1, 1, 1, 1)))
    this.guideLine.enabled = false
    this.guideRing.enabled = false
    this.highlightRing.enabled = false
  }

  private updateGuides(): void {
    const g = this.gripPoint()
    const overTable = Math.abs(g.x) <= TABLE_W / 2 && Math.abs(g.z + TABLE_DIST) <= TABLE_D / 2 && g.y > TOP_Y
    const showDrop = overTable && !this.held
    this.guideLine.enabled = showDrop
    this.guideRing.enabled = showDrop
    if (showDrop) {
      const h = g.y - TOP_Y
      const lt = this.guideLine.getTransform()
      lt.setWorldPosition(g)
      lt.setLocalScale(new vec3(1, Math.max(h, 0.01), 1))
      this.guideRing.getTransform().setWorldPosition(new vec3(g.x, TOP_Y + 0.15, g.z))
    }
    const n = this.nearest()
    const inRange = !this.held && n.ok
    this.highlightRing.enabled = inRange
    if (inRange) this.highlightRing.getTransform().setWorldPosition(n.t.obj.getTransform().getWorldPosition())
  }

  private buildLabel(): void {
    this.labelRoot = global.scene.createSceneObject("ResultLabel")
    this.labelRoot.setParent(this.root)
    // Left-aligned text block whose left edge sits at the label anchor.
    const block = global.scene.createSceneObject("Block")
    block.setParent(this.labelRoot)
    block.getTransform().setLocalPosition(new vec3(LABEL_W / 2, 0, 0))
    this.line1 = textLine(block, "Line1", TITLE_SIZE, 1.6)
    this.line2 = textLine(block, "Line2", BODY_SIZE, -1.6)
    this.labelRoot.enabled = false
  }

  private findCamera(): SceneObject | null {
    const visit = (so: SceneObject): SceneObject | null => {
      if (so.getComponent("Component.Camera")) return so
      for (let i = 0; i < so.getChildrenCount(); i++) {
        const r = visit(so.getChild(i))
        if (r) return r
      }
      return null
    }
    for (let i = 0; i < global.scene.getRootObjectsCount(); i++) {
      const r = visit(global.scene.getRootObject(i))
      if (r) return r
    }
    return null
  }

  private log(msg: string): void {
    print(`[RR] ${msg}`)
  }
}
