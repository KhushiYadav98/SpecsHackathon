// RipenessReader.ts — Ripeness Reader prototype in a market-stall preview scene.
//
// PREVIEW STAND-IN: real Specs would recognise the fruit in the user's real
// left hand. Recognition cannot run in the Lens Studio preview, so this script
// builds a code-made market stall (Market.ts) with three crates (apple, banana,
// papaya), each holding one ripe, one unripe and one rotten fruit with a
// predefined result.
//
// Preview controls:
//   • Look/walk with the Interactive Preview camera (WASD + mouse).
//   • The "+" in the middle of the view casts an invisible ray; the fruit it touches is
//     highlighted.
//   • G grabs the highlighted fruit into the virtual LEFT hand; G again puts it
//     back in its crate.
//   • Right-hand pinch (mouse click in the preview, real pinch on Specs) scans
//     the held fruit: "Scanning…" for 1 s, then name + ripeness. Pinch again
//     hides the label. Pinch with an empty hand shows a 2 s hint.
//
// Test hooks: RipenessReader.instance exposes aimAt(), pressG(), pinch(),
// getState(). Every state change also prints an "[RR]" log line.

import {HandInputData} from "InteractionKit.lspkg/Providers/HandInputData/HandInputData"
import {InteractionManager} from "InteractionKit.lspkg/Core/InteractionManager/InteractionManager"
import {InteractorInputType, InteractorTriggerType} from "InteractionKit.lspkg/Core/Interactor/Interactor"
import {PinchHand} from "./PinchHand"
import {HoldHand} from "./HoldHand"
import {VisionMenu, VisionMode} from "./VisionMenu"
import {addCorners, addFlatRect, addFlatRing, meshObject, overlayMaterial, rgb} from "./MeshKit"
import {buildFruit, FRUIT_NAME, FRUIT_SHAPE, FruitKind, Ripeness} from "./Fruits"
import {buildMarket, CRATE_REST_Y, CRATE_X, CRATE_Z, FRUIT_SLOTS_X} from "./Market"

// ─── Behaviour (brief defaults) ──────────────────────────────────────────────
const LABEL_RIGHT = 12               // label: 12 cm right of the fruit…
const LABEL_NEARER = 8               // …and 8 cm nearer the user (camera space)
const SCAN_SECONDS = 1.0
const HINT_SECONDS = 2.0
const PINCH_RELEASE_HOLD = 0.15   // s of "up" before a held pinch counts as released
const PINCH_DEBOUNCE = 0.15          // one click can arrive via hand AND interactor
const FLY_SECONDS = 0.3              // fruit travel time crate ↔ hand
const RAY_MAX = 600                  // cm
const CROSS_DIST = 50                // crosshair distance in front of the eyes

// ─── Type ────────────────────────────────────────────────────────────────────
// Result cards (devpost/Images → Assets/Textures/ResultCards), one per fruit × ripeness.
const CARD_MAT = requireAsset("../Materials/CardMat.mat") as Material
const CARD_TEX: Record<string, Texture> = {
  AppleRipe: requireAsset("../Textures/ResultCards/AppleRipe.png") as Texture,
  AppleUnripe: requireAsset("../Textures/ResultCards/AppleUnripe.png") as Texture,
  AppleRotten: requireAsset("../Textures/ResultCards/AppleRotten.png") as Texture,
  BananaRipe: requireAsset("../Textures/ResultCards/BananaRipe.png") as Texture,
  BananaUnripe: requireAsset("../Textures/ResultCards/BananaUnripe.png") as Texture,
  BananaRotten: requireAsset("../Textures/ResultCards/BananaRotten.png") as Texture,
  PapayaRipe: requireAsset("../Textures/ResultCards/PapayaRipe.png") as Texture,
  PapayaUnripe: requireAsset("../Textures/ResultCards/PapayaUnripe.png") as Texture,
  PapayaRotten: requireAsset("../Textures/ResultCards/PapayaRotten.png") as Texture,
}
const CARD_W = 11                     // cm; images are 282 × 181
const CARD_H = CARD_W * 181 / 282

function cardKey(kind: FruitKind, r: Ripeness): string {
  const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)
  return cap(kind) + cap(r)
}

const TITLE_SIZE = 40                // largest that keeps the longest result inside the Specs view
const BODY_SIZE = 34
const LABEL_W = 30
const WHITE = new vec4(1, 1, 1, 1)
const GOLD = rgb(1.0, 0.80, 0.30)

// Crate contents: one ripe, one unripe, one rotten each, in a mixed order.
const CRATES: {kind: FruitKind; order: Ripeness[]}[] = [
  {kind: "apple", order: ["ripe", "unripe", "rotten"]},
  {kind: "banana", order: ["unripe", "rotten", "ripe"]},
  {kind: "papaya", order: ["rotten", "ripe", "unripe"]},
]

interface Fruit {
  id: string
  kind: FruitKind
  ripeness: Ripeness
  obj: SceneObject
  home: vec3
  homeRot: quat
  holdRot: quat        // rotation relative to the left hand while held
}

type LabelMode = "hidden" | "scanning" | "result" | "hint"

function textLine(parent: SceneObject, name: string, size: number, y: number, align = HorizontalAlignment.Left): Text {
  const so = global.scene.createSceneObject(name)
  so.setParent(parent)
  so.getTransform().setLocalPosition(new vec3(0, y, 0))
  const t = so.createComponent("Component.Text") as Text
  t.text = ""
  t.depthTest = false     // always readable, even over the hands and fruit
  t.size = size
  t.weight = 700
  const h = size * (3.0 / 48)
  t.layoutRect = Rect.create(-LABEL_W / 2, LABEL_W / 2, -h / 2, h / 2)
  t.horizontalOverflow = HorizontalOverflow.Overflow
  t.horizontalAlignment = align
  t.verticalAlignment = VerticalAlignment.Center
  t.textFill.mode = TextFillMode.Solid
  t.textFill.color = WHITE   // bright white: ripeness is carried by words, not colour
  t.setRenderOrder(200)
  return t
}

@component
export class RipenessReader extends BaseScriptComponent {
  static instance: RipenessReader | null = null

  private root!: SceneObject
  private fruits: Fruit[] = []
  private held: Fruit | null = null
  private hovered: Fruit | null = null
  private flights = new Map<Fruit, {from: vec3; fromRot: quat; t: number; toHand: boolean}>()

  private camera: SceneObject | null = null
  private leftHand!: HoldHand
  private rightHand!: PinchHand
  private realRight: any = null   // tracked right hand (Specs / hand sim)
  private pinchDown = false       // debounced: mouse button / real pinch held
  private pinchOffFor = 0         // seconds the raw input has read "up"

  private crossWhite!: SceneObject
  private crossGold!: SceneObject
  private hudText!: Text
  private highlight!: SceneObject
  private viewfinder!: SceneObject

  private labelRoot!: SceneObject
  private line1!: Text
  private line2!: Text
  private card!: SceneObject
  private cardMat!: Material
  private cardShown = ""
  private labelMode: LabelMode = "hidden"
  private labelTimer = 0

  private clock = 0
  private lastPinchAt = -10
  private aimOverride: string | null = null     // test hook: fruit id or "sky"
  private lastHoverId: string | null = null
  private visionMenu: VisionMenu | null = null
  private uiPress = false                         // current press began on the menu
  private uiTouchAt = -10                         // clock time of the last click the menu used

  onAwake(): void {
    RipenessReader.instance = this
    this.root = this.getSceneObject()
    this.camera = this.findCamera()
    buildMarket(this.root)
    this.buildFruits()
    this.leftHand = new HoldHand(this.root)
    this.rightHand = new PinchHand(this.root)
    this.buildOverlays()
    this.buildLabel()
    if (this.camera) this.visionMenu = new VisionMenu(this.camera)
    this.log(`ready fruits=${this.fruits.length} camera=${this.camera ? this.camera.name : "none"}`)

    // Mouse clicks / touches: the colour-vision menu gets first look.
    this.createEvent("TouchStartEvent").bind((e: TouchStartEvent) => this.tapScreen(e.getTouchPosition()))
    this.createEvent("KeyPressEvent").bind((e: KeyPressEvent) => {
      if (e.key === Keys.G) this.pressG()
    })
    // LateUpdate: runs after the camera has moved this frame, so the hands and
    // held fruit never lag one frame behind the view (that lag reads as jitter).
    this.createEvent("LateUpdateEvent").bind(() => this.onUpdate())
    // IK subscriptions bind at OnStart (IK init order rule).
    this.createEvent("OnStartEvent").bind(() => {
      try {
        // Polled in pollInteractors (debounced together with the mouse).
        this.realRight = HandInputData.getInstance().getHand("right")
      } catch (err) {
        this.log(`right-hand pinch unavailable: ${err}`)
      }
    })
  }

  // ─── Public test hooks ─────────────────────────────────────────────────────

  /** Aim the centre ray at a fruit id, at "sky", or null for the real camera. */
  aimAt(target: string | null): void {
    this.aimOverride = target
    this.updateHover()
  }

  /** A click/touch at a normalised screen point (0..1, y down). Returns true if the menu used it. */
  tapScreen(p: vec2): boolean {
    if (this.visionMenu && this.visionMenu.handleTouch(p)) {
      this.uiTouchAt = this.clock
      return true
    }
    return false
  }

  /** Screen point of the menu button ("button") or a mode tile, for tests. */
  menuPoint(id: string): vec2 | null {
    return this.visionMenu ? this.visionMenu.screenPointOf(id) : null
  }

  /** Same as pressing G. */
  pressG(): void {
    if (this.held) {
      this.release()
      return
    }
    this.updateHover()
    if (!this.hovered) {
      this.log("G: nothing under the crosshair")
      return
    }
    this.grab(this.hovered)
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
    this.setLabel(this.held ? "scanning" : "hint")
  }

  getState(): any {
    const lp = this.labelRoot.getTransform().getWorldPosition()
    const cam = this.camera ? this.camera.getTransform() : null
    return {
      held: this.held ? this.held.id : null,
      hovered: this.hovered ? this.hovered.id : null,
      highlightVisible: this.highlight.enabled,
      flying: this.flights.size,
      label: [lp.x, lp.y, lp.z],
      labelMode: this.labelMode,
      ripples: this.rightHand.visibleRipples(),
      labelVisible: this.labelRoot.enabled,
      line1: this.line1.text,
      line2: this.line2.text,
      cardVisible: this.card.enabled && this.labelRoot.enabled,
      cardImage: this.cardShown,
      leftPose: this.leftHand.pose(),
      crosshairVisible: this.crossWhite.enabled || this.crossGold.enabled,
      visionOpen: this.visionMenu ? this.visionMenu.isOpen() : false,
      visionMode: this.visionMenu ? this.visionMenu.currentMode() : ("normal" as VisionMode),
      visionFilter: this.visionMenu ? this.visionMenu.filterActive() : false,
      camPos: cam ? this.v(cam.getWorldPosition()) : null,
      camRotInv: cam ? cam.getWorldRotation().invert() : null,
      holdPoint: this.held ? this.v(this.leftHand.holdPoint(FRUIT_SHAPE[this.held.kind].rest)) : null,
      crateRestY: CRATE_REST_Y,
      fruits: this.fruits.map((f) => {
        const p = f.obj.getTransform().getWorldPosition()
        return {id: f.id, kind: f.kind, ripeness: f.ripeness, pos: this.v(p), home: this.v(f.home),
          atHome: p.distance(f.home) < 0.01, visible: f.obj.isEnabledInHierarchy}
      }),
    }
  }

  // ─── Ray + highlight ───────────────────────────────────────────────────────

  private ray(): {o: vec3; d: vec3} | null {
    if (!this.camera) return null
    const ct = this.camera.getTransform()
    const o = ct.getWorldPosition()
    let d = ct.getWorldRotation().multiplyVec3(new vec3(0, 0, -1))
    if (this.aimOverride === "sky") d = vec3.up()
    else if (this.aimOverride) {
      const f = this.fruits.find((x) => x.id === this.aimOverride)
      if (f) d = f.obj.getTransform().getWorldPosition().sub(o).normalize()
    }
    return {o, d}
  }

  /** Nearest ray hit against each fruit's ellipsoid (fruit-local), or null. */
  private castRay(o: vec3, d: vec3): {f: Fruit; t: number} | null {
    let best: {f: Fruit; t: number} | null = null
    for (const f of this.fruits) {
      if (f === this.held || this.flights.has(f)) continue
      const tr = f.obj.getTransform()
      const inv = tr.getWorldRotation().invert()
      const r = FRUIT_SHAPE[f.kind].hit
      const lo = inv.multiplyVec3(o.sub(tr.getWorldPosition()))
      const ld = inv.multiplyVec3(d)
      const so = new vec3(lo.x / r.x, lo.y / r.y, lo.z / r.z)
      const sd = new vec3(ld.x / r.x, ld.y / r.y, ld.z / r.z)
      const a = sd.dot(sd)
      const b = 2 * so.dot(sd)
      const c = so.dot(so) - 1
      const disc = b * b - 4 * a * c
      if (disc < 0) continue
      const t = (-b - Math.sqrt(disc)) / (2 * a)
      if (t > 0 && t < RAY_MAX && (!best || t < best.t)) best = {f, t}
    }
    return best
  }

  private updateHover(): void {
    const r = this.ray()
    const hit = r && !this.held ? this.castRay(r.o, r.d) : null
    this.hovered = hit ? hit.f : null
    const id = this.hovered ? this.hovered.id : null
    if (id !== this.lastHoverId) {
      this.lastHoverId = id
      if (id) this.log(`hover ${id}`)
    }

    // The "+" crosshair is only for picking a fruit: hidden while one is held.
    this.crossGold.enabled = !!hit
    this.crossWhite.enabled = !hit && !this.held
    this.highlight.enabled = !!hit
    if (hit && this.camera) {
      const p = hit.f.obj.getTransform().getWorldPosition()
      const ht = this.highlight.getTransform()
      ht.setWorldPosition(p)
      ht.setWorldRotation(this.camera.getTransform().getWorldRotation())
      // Same ring size for every fruit (the apple's), gently pulsing.
      const hr = FRUIT_SHAPE.apple.hit
      const s = Math.max(hr.x, hr.z) * 1.05 * (1 + 0.05 * Math.sin(this.clock * 6))
      ht.setLocalScale(new vec3(s, s, s))
    }

    if (this.held) this.hudText.text = "Pinch to scan  ·  G to put back"
    else if (this.hovered) this.hudText.text = `${FRUIT_NAME[this.hovered.kind]}  ·  G to grab`
    else this.hudText.text = ""
  }

  // ─── Grab / release ────────────────────────────────────────────────────────

  private grab(f: Fruit): void {
    this.held = f
    this.hovered = null
    this.leftHand.setGrab(true)
    const tr = f.obj.getTransform()
    this.flights.set(f, {from: tr.getWorldPosition(), fromRot: tr.getWorldRotation(), t: 0, toHand: true})
    this.log(`grab ${f.id}`)
    this.updateHover()
  }

  private release(): void {
    if (!this.held) return
    const f = this.held
    this.held = null
    this.leftHand.setGrab(false)
    const tr = f.obj.getTransform()
    this.flights.set(f, {from: tr.getWorldPosition(), fromRot: tr.getWorldRotation(), t: 0, toHand: false})
    if (this.labelMode !== "hidden") this.setLabel("hidden")
    this.log(`release ${f.id} -> crate`)
  }

  private handTarget(f: Fruit): {p: vec3; r: quat} {
    return {p: this.leftHand.holdPoint(FRUIT_SHAPE[f.kind].rest), r: this.leftHand.rotation().multiply(f.holdRot)}
  }

  private updateFruits(dt: number): void {
    for (const [f, fl] of Array.from(this.flights.entries())) {
      fl.t = Math.min(1, fl.t + dt / FLY_SECONDS)
      const k = fl.t * fl.t * (3 - 2 * fl.t)
      const target = fl.toHand ? this.handTarget(f) : {p: f.home, r: f.homeRot}
      // Small arc so the fruit visibly travels.
      const lift = Math.sin(Math.PI * fl.t) * 6
      const tr = f.obj.getTransform()
      tr.setWorldPosition(vec3.lerp(fl.from, target.p, k).add(new vec3(0, lift, 0)))
      tr.setWorldRotation(quat.slerp(fl.fromRot, target.r, k))
      if (fl.t >= 1) {
        tr.setWorldPosition(target.p)
        tr.setWorldRotation(target.r)
        this.flights.delete(f)
      }
    }
    if (this.held && !this.flights.has(this.held)) {
      const t = this.handTarget(this.held)
      const tr = this.held.obj.getTransform()
      tr.setWorldPosition(t.p)
      tr.setWorldRotation(t.r)
    }
  }

  // ─── Label ─────────────────────────────────────────────────────────────────

  private setLabel(mode: LabelMode): void {
    this.labelMode = mode
    this.labelTimer = 0
    this.card.enabled = false
    this.cardShown = ""
    if (mode === "hidden") {
      this.line1.text = ""
      this.line2.text = ""
    } else if (mode === "scanning") {
      this.line1.text = "Scanning…"
      this.line2.text = ""
    } else if (mode === "result" && this.held) {
      // The result is the matching image card, not text.
      this.line1.text = ""
      this.line2.text = ""
      this.cardShown = cardKey(this.held.kind, this.held.ripeness)
      this.cardMat.mainPass.baseTex = CARD_TEX[this.cardShown]
      this.card.enabled = true
    } else if (mode === "hint") {
      this.line1.text = "Hold a fruit to scan"
      this.line2.text = ""
    }
    this.labelRoot.enabled = mode !== "hidden"
    this.placeLabel()
    this.log(`label ${mode}${mode === "result" ? ` card=${this.cardShown}` : ""}`)
  }

  private placeLabel(): void {
    if (!this.camera) return
    const cr = this.camera.getTransform().getWorldRotation()
    const anchor = this.held
      ? this.held.obj.getTransform().getWorldPosition()
      : this.leftHand.holdPoint(4)
    const pos = anchor.add(cr.multiplyVec3(new vec3(LABEL_RIGHT, 0, LABEL_NEARER)))
    const t = this.labelRoot.getTransform()
    t.setWorldPosition(pos)
    t.setWorldRotation(cr)   // face the user, upright with the view
  }

  private updateViewfinder(): void {
    const show = !!this.held && this.camera !== null
    this.viewfinder.enabled = show
    if (!show) return
    const f = this.held!
    const vt = this.viewfinder.getTransform()
    vt.setWorldPosition(f.obj.getTransform().getWorldPosition())
    vt.setWorldRotation(this.camera!.getTransform().getWorldRotation())
    const hr = FRUIT_SHAPE[f.kind].hit
    const pulse = this.labelMode === "scanning" ? 1 + 0.08 * Math.sin(this.labelTimer * 18) : 1
    const s = Math.max(hr.x, hr.y) * 1.15 * pulse
    vt.setLocalScale(new vec3(s, s, s))
  }

  // ─── Frame ─────────────────────────────────────────────────────────────────

  private onUpdate(): void {
    const dt = getDeltaTime()
    const before = this.clock
    this.clock += dt
    if (before < 1 && this.clock >= 1 && this.camera) {
      this.log(`camera pos=${this.camera.getTransform().getWorldPosition()}`)
    }
    if (this.visionMenu) this.visionMenu.layout()
    this.pollInteractors(dt)
    this.rightHand.setActive(this.labelMode === "scanning")
    this.leftHand.update(dt, this.camera)
    this.rightHand.update(dt, this.camera)
    this.updateFruits(dt)
    this.updateHover()
    this.updateViewfinder()

    if (this.labelMode !== "hidden") {
      this.labelTimer += dt
      if (this.labelMode === "scanning" && this.labelTimer >= SCAN_SECONDS) {
        this.setLabel(this.held ? "result" : "hidden")
      } else if (this.labelMode === "hint" && this.labelTimer >= HINT_SECONDS) {
        this.setLabel("hidden")
      }
      this.placeLabel()
    }
  }

  // Pinch from the tracked right hand or any right-hand / mouse interactor
  // (Interactive Preview click). The raw input can flicker for a frame while
  // held, so "up" only counts after PINCH_RELEASE_HOLD seconds — this keeps the
  // fingers from jittering and stops one press firing several pinches. The
  // pinch action fires once on the debounced press; the fingers stay closed
  // until the debounced release.
  private pollInteractors(dt: number): void {
    let raw = false
    try {
      raw = !!this.realRight && this.realRight.isTracked() && this.realRight.isPinching()
    } catch (e) {
      raw = false
    }
    try {
      const list = InteractionManager.getInstance().getInteractorsByType(
        InteractorInputType.RightHand | InteractorInputType.Mouse) as any[]
      for (const it of list) {
        if (it.currentTrigger !== undefined && it.currentTrigger !== InteractorTriggerType.None) raw = true
      }
    } catch (e) {
      // no interactors yet
    }
    if (raw) {
      this.pinchOffFor = 0
      if (!this.pinchDown) {
        this.pinchDown = true
        // A click that landed on the colour-vision menu is not a scan pinch.
        if (this.clock - this.uiTouchAt < 0.3) this.uiPress = true
        else this.pinch("interactor")
      }
    } else if (this.pinchDown) {
      this.pinchOffFor += dt
      if (this.pinchOffFor >= PINCH_RELEASE_HOLD) {
        this.pinchDown = false
        this.uiPress = false
      }
    }
    this.rightHand.setHeld(this.pinchDown && !this.uiPress)
  }

  // ─── Builders ──────────────────────────────────────────────────────────────

  private buildFruits(): void {
    CRATES.forEach((crate, ci) => {
      crate.order.forEach((rip, si) => {
        const id = `${crate.kind}_${rip}`
        const obj = buildFruit(this.root, id, crate.kind, rip)
        const home = new vec3(CRATE_X[ci] + FRUIT_SLOTS_X[si], CRATE_REST_Y + FRUIT_SHAPE[crate.kind].rest, CRATE_Z + (si - 1) * 2)
        // A little turn each so the crates don't look stamped.
        const homeRot = quat.angleAxis((si - 1) * 0.25 + ci * 0.4, vec3.up())
        obj.getTransform().setWorldPosition(home)
        obj.getTransform().setWorldRotation(homeRot)
        // In the hand, long fruit point away from the user (along the fingers) so they don't block the view.
        const holdRot = quat.quatIdentity()
        this.fruits.push({id, kind: crate.kind, ripeness: rip, obj, home, homeRot, holdRot})
      })
    })
  }

  private buildOverlays(): void {
    const over = overlayMaterial()
    const cam = this.camera ?? this.root
    // "+" crosshair, fixed in the middle of the view.
    const cross = (name: string, c: vec4): SceneObject => {
      const so = meshObject(cam, name, (b) => {
        const L = 1.3
        const T = 0.22
        const g = 0.45
        addFlatRect(b, -(g + L / 2), 0, L, T, c)
        addFlatRect(b, g + L / 2, 0, L, T, c)
        addFlatRect(b, 0, -(g + L / 2), T, L, c)
        addFlatRect(b, 0, g + L / 2, T, L, c)
        addFlatRing(b, 0.14, 0.14, c, 12)
      }, over)
      so.getTransform().setLocalPosition(new vec3(0, 0, -CROSS_DIST))
      ;(so.getComponent("Component.RenderMeshVisual") as RenderMeshVisual).setRenderOrder(210)
      return so
    }
    this.crossWhite = cross("Crosshair", WHITE)
    this.crossGold = cross("CrosshairOnFruit", GOLD)
    this.crossGold.enabled = false

    const hud = global.scene.createSceneObject("CrosshairHint")
    hud.setParent(cam)
    hud.getTransform().setLocalPosition(new vec3(0, 3.2, -CROSS_DIST))
    this.hudText = textLine(hud, "HintText", 20, 0, HorizontalAlignment.Center)

    this.highlight = meshObject(this.root, "FruitHighlight", (b) => {
      addFlatRing(b, 1, 0.07, GOLD, 48)
      addFlatRing(b, 1.12, 0.025, rgb(1, 0.95, 0.75), 48)
    }, over)
    ;(this.highlight.getComponent("Component.RenderMeshVisual") as RenderMeshVisual).setRenderOrder(205)
    this.highlight.enabled = false
    this.viewfinder = meshObject(this.root, "ScanViewfinder", (b) => addCorners(b, 0.32, 0.05, WHITE), over)
    ;(this.viewfinder.getComponent("Component.RenderMeshVisual") as RenderMeshVisual).setRenderOrder(205)
    this.viewfinder.enabled = false
  }

  private buildLabel(): void {
    this.labelRoot = global.scene.createSceneObject("ResultLabel")
    this.labelRoot.setParent(this.root)

    const block = global.scene.createSceneObject("Block")
    block.setParent(this.labelRoot)
    // Text block centred on the label anchor (12 cm right of the fruit).
    this.line1 = textLine(block, "Line1", TITLE_SIZE, 1.1, HorizontalAlignment.Center)
    this.line2 = textLine(block, "Line2", BODY_SIZE, -0.9, HorizontalAlignment.Center)

    // Result card: a textured quad centred on the label anchor.
    this.card = global.scene.createSceneObject("ResultCard")
    this.card.setParent(this.labelRoot)
    const mb = new MeshBuilder([
      {name: "position", components: 3},
      {name: "normal", components: 3, normalized: true},
      {name: "texture0", components: 2},
    ])
    mb.topology = MeshTopology.Triangles
    mb.indexType = MeshIndexType.UInt16
    const w = CARD_W / 2
    const h = CARD_H / 2
    mb.appendVerticesInterleaved([
      -w, -h, 0, 0, 0, 1, 0, 0,
      w, -h, 0, 0, 0, 1, 1, 0,
      w, h, 0, 0, 0, 1, 1, 1,
      -w, h, 0, 0, 0, 1, 0, 1,
    ])
    mb.appendIndices([0, 1, 2, 0, 2, 3])
    mb.updateMesh()
    const rmv = this.card.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    rmv.mesh = mb.getMesh()
    this.cardMat = CARD_MAT.clone()
    rmv.mainMaterial = this.cardMat
    rmv.setRenderOrder(206)
    this.card.enabled = false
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

  private v(p: vec3): number[] {
    return [p.x, p.y, p.z]
  }

  private log(msg: string): void {
    print(`[RR] ${msg}`)
  }
}
