// VisionMenu.ts — "Color Vision Simulation" menu + full-scene colour filter.
//
// An eye button sits in the top-right corner of the view. Clicking it opens a
// panel across the top of the view (reference: devpost/Images/OtherColorUI.png)
// with five modes. Picking one recolours everything the camera renders:
//
//   A full-screen quad samples a Screen Texture (the frame rendered so far) and
//   remaps it with UberUnlit's Recolor stage:  out = r*R + g*G + b*B,
//   i.e. a 3×3 colour matrix (columns R, G, B). The menu draws after the
//   filter, so it keeps its own colours.
//
// Input: RipenessReader forwards each touch/mouse-down (normalised screen
// position) to handleTouch(); a hit on the button or a tile is consumed so it
// doesn't also count as a scan pinch.

import {newBuilder, overlayMaterial} from "./MeshKit"

export type VisionMode = "normal" | "protanopia" | "deuteranopia" | "tritanopia" | "achromatopsia"

const FILTER_MAT = requireAsset("../Materials/VisionFilterMat.mat") as Material

// Simulation matrices (rows: out.r, out.g, out.b as weights of in.r, in.g, in.b).
const MATRICES: Record<VisionMode, number[][]> = {
  normal: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  protanopia: [[0.567, 0.433, 0], [0.558, 0.442, 0], [0, 0.242, 0.758]],
  deuteranopia: [[0.625, 0.375, 0], [0.7, 0.3, 0], [0, 0.3, 0.7]],
  tritanopia: [[0.95, 0.05, 0], [0, 0.433, 0.567], [0, 0.475, 0.525]],
  achromatopsia: [[0.299, 0.587, 0.114], [0.299, 0.587, 0.114], [0.299, 0.587, 0.114]],
}

const C = (r: number, g: number, b: number, a = 1): vec4 => new vec4(r, g, b, a)
const RED = C(0.86, 0.13, 0.13)
const YELLOW = C(0.93, 0.72, 0.08)
const BLUE = C(0.05, 0.27, 1.0)
const GREEN = C(0.12, 0.75, 0.12)
const GREY = C(0.5, 0.5, 0.5)

// [mode, label, symbol]: a row of dots, or one colour disc struck through
// (the colour that type can't see). Reference: devpost/Images/NewUIMenu.png.
const TILES: [VisionMode, string, {dots?: vec4[]; struck?: vec4}][] = [
  ["normal", "Normal", {dots: [RED, YELLOW, BLUE]}],
  ["protanopia", "Protanopia", {struck: RED}],
  ["deuteranopia", "Deuteranopia", {struck: GREEN}],
  ["tritanopia", "Tritanopia", {struck: BLUE}],
  ["achromatopsia", "Achromatopsia", {dots: [C(1, 1, 1), GREY, C(0.02, 0.02, 0.02)]}],
]

// Layout in "menu units"; the whole menu is scaled to fit the view.
const UI_DIST = 60                       // cm in front of the eyes
const FILTER_DIST = 3                    // full-screen quad distance (cm)
const PANEL_W = 104
const PANEL_H = 26.3
const TILE_W = 17.8
const TILE_H = 11.5
const TILE_GAP = 1.65
const TILE_Y = -3.3
const TITLE_Y = 8.5
const BTN = 7.5                          // toggle button size
const FIT = 0.78                         // panel width as a fraction of the view width
const MARGIN = 0.04                      // view-edge margin (fraction of half-height)

const PANEL_TOP = C(0.19, 0.19, 0.2, 0.96)     // soft vertical gradient
const PANEL_BOTTOM = C(0.23, 0.235, 0.25, 0.96)
const PANEL_EDGE = C(1, 1, 1, 0.1)
const TILE_FILL = C(0.13, 0.13, 0.14, 0.97)
const TILE_EDGE = C(1, 1, 1, 0.16)
const PURPLE = C(0.5, 0.36, 1.0, 1)

const RO_FILTER = 230
const RO_UI = 240

// ─── 2D mesh helpers (XY plane, facing the camera) ────────────────────────────

function push(b: MeshBuilder, pts: vec3[], cols: vec4[], idx: number[]): void {
  const base = b.getVerticesCount()
  const data: number[] = []
  pts.forEach((p, i) => {
    const c = cols[i]
    data.push(p.x, p.y, p.z, 0, 0, 1, c.x, c.y, c.z, c.w)
  })
  b.appendVerticesInterleaved(data)
  b.appendIndices(idx.map((i) => i + base))
}

function roundRectPts(cx: number, cy: number, w: number, h: number, r: number, n = 6): vec3[] {
  const pts: vec3[] = []
  const rr = Math.max(0.001, Math.min(r, w / 2, h / 2))
  const corners: [number, number, number][] = [
    [cx + w / 2 - rr, cy + h / 2 - rr, 0],
    [cx - w / 2 + rr, cy + h / 2 - rr, Math.PI / 2],
    [cx - w / 2 + rr, cy - h / 2 + rr, Math.PI],
    [cx + w / 2 - rr, cy - h / 2 + rr, (3 * Math.PI) / 2],
  ]
  for (const [x, y, a0] of corners) {
    for (let i = 0; i <= n; i++) {
      const a = a0 + (i / n) * (Math.PI / 2)
      pts.push(new vec3(x + Math.cos(a) * rr, y + Math.sin(a) * rr, 0))
    }
  }
  return pts
}

/** Rounded rect with a vertical colour gradient (top → bottom). */
function roundRectV(b: MeshBuilder, cx: number, cy: number, w: number, h: number, r: number, top: vec4, bottom: vec4): void {
  const ring = roundRectPts(cx, cy, w, h, r)
  const pts = [new vec3(cx, cy, 0), ...ring]
  const col = (p: vec3): vec4 => {
    const k = Math.min(1, Math.max(0, (cy + h / 2 - p.y) / h))
    return new vec4(top.x + (bottom.x - top.x) * k, top.y + (bottom.y - top.y) * k, top.z + (bottom.z - top.z) * k, top.w + (bottom.w - top.w) * k)
  }
  const idx: number[] = []
  for (let i = 0; i < ring.length; i++) idx.push(0, 1 + i, 1 + ((i + 1) % ring.length))
  push(b, pts, pts.map(col), idx)
}

/** Colour disc with a white rim and a white diagonal strike (top-right → bottom-left). */
function struckDisc(b: MeshBuilder, cx: number, cy: number, r: number, color: vec4): void {
  disc(b, cx, cy, r, color, 28)
  ring(b, cx, cy, r, r * 0.17, C(1, 1, 1, 1))
  const d = new vec3(Math.SQRT1_2, Math.SQRT1_2, 0).uniformScale(r * 1.02)
  const n = new vec3(-Math.SQRT1_2, Math.SQRT1_2, 0).uniformScale(r * 0.12)
  const c = new vec3(cx, cy, 0.01)
  const W = C(1, 1, 1, 1)
  push(b, [c.sub(d).sub(n), c.add(d).sub(n), c.add(d).add(n), c.sub(d).add(n)], [W, W, W, W], [0, 1, 2, 0, 2, 3])
}

function roundRect(b: MeshBuilder, cx: number, cy: number, w: number, h: number, r: number, color: vec4): void {
  const ring = roundRectPts(cx, cy, w, h, r)
  const pts = [new vec3(cx, cy, 0), ...ring]
  const idx: number[] = []
  for (let i = 0; i < ring.length; i++) idx.push(0, 1 + i, 1 + ((i + 1) % ring.length))
  push(b, pts, pts.map(() => color), idx)
}

/** Band between a rounded rect and one grown by `t`; colour fades from c0 (inside) to c1 (outside). */
function roundBorder(b: MeshBuilder, cx: number, cy: number, w: number, h: number, r: number, t: number, c0: vec4, c1: vec4 = c0): void {
  const inner = roundRectPts(cx, cy, w, h, r)
  const outer = roundRectPts(cx, cy, w + 2 * t, h + 2 * t, r + t)
  const n = inner.length
  const idx: number[] = []
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    idx.push(i, n + i, n + j, i, n + j, j)
  }
  push(b, [...inner, ...outer], [...inner.map(() => c0), ...outer.map(() => c1)], idx)
}

function disc(b: MeshBuilder, cx: number, cy: number, r: number, color: vec4, segs = 20): void {
  const pts = [new vec3(cx, cy, 0)]
  const idx: number[] = []
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2
    pts.push(new vec3(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 0))
    idx.push(0, 1 + i, 1 + ((i + 1) % segs))
  }
  push(b, pts, pts.map(() => color), idx)
}

function ring(b: MeshBuilder, cx: number, cy: number, r: number, t: number, color: vec4, segs = 28): void {
  const pts: vec3[] = []
  const idx: number[] = []
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2
    pts.push(new vec3(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 0))
    pts.push(new vec3(cx + Math.cos(a) * (r + t), cy + Math.sin(a) * (r + t), 0))
    const k = 2 * i
    const k2 = 2 * ((i + 1) % segs)
    idx.push(k, k + 1, k2 + 1, k, k2 + 1, k2)
  }
  push(b, pts, pts.map(() => color), idx)
}

/** Eye icon: almond outline + iris ring + pupil. */
function eye(b: MeshBuilder, cx: number, cy: number, w: number, color: vec4, bg: vec4): void {
  const h = w * 0.36
  const almond = (sx: number, sy: number): vec3[] => {
    const pts: vec3[] = []
    const n = 18
    for (let i = 0; i <= n; i++) {
      const x = -1 + (2 * i) / n
      pts.push(new vec3(cx + x * sx, cy + Math.pow(1 - x * x, 0.8) * sy, 0))
    }
    for (let i = n - 1; i > 0; i--) {
      const x = -1 + (2 * i) / n
      pts.push(new vec3(cx + x * sx, cy - Math.pow(1 - x * x, 0.8) * sy, 0))
    }
    return pts
  }
  const fan = (ring: vec3[], col: vec4): void => {
    const pts = [new vec3(cx, cy, 0), ...ring]
    const idx: number[] = []
    for (let i = 0; i < ring.length; i++) idx.push(0, 1 + i, 1 + ((i + 1) % ring.length))
    push(b, pts, pts.map(() => col), idx)
  }
  fan(almond(w / 2, h), color)
  fan(almond(w / 2 - w * 0.09, h - w * 0.09), bg)
  disc(b, cx, cy, h * 0.78, color)
  disc(b, cx, cy, h * 0.42, bg)
}

// ─── Menu ─────────────────────────────────────────────────────────────────────

interface HitTarget {
  id: string
  obj: SceneObject       // the element's own transform (menu units)
  hw: number
  hh: number
}

export class VisionMenu {
  readonly root: SceneObject
  private readonly cam: SceneObject
  private readonly camComp: Camera
  private readonly button: SceneObject
  private readonly buttonOn: SceneObject
  private readonly panel: SceneObject
  private readonly selected = new Map<VisionMode, SceneObject>()
  private readonly filter: SceneObject
  private readonly filterMat: Material
  private readonly targets: HitTarget[] = []
  private mat: Material
  private open = false
  private mode: VisionMode = "normal"

  constructor(cam: SceneObject) {
    this.cam = cam
    this.camComp = cam.getComponent("Component.Camera") as Camera
    this.mat = overlayMaterial()
    this.mat.mainPass.blendMode = BlendMode.Normal
    this.mat.mainPass.twoSided = true
    // PropMat's base texture is a 1×1 mid-grey (0.5) image that halves every
    // vertex colour; double the base colour so menu colours render as authored.
    this.mat.mainPass.baseColor = new vec4(2, 2, 2, 1)

    // Full-screen filter quad (screen-UV sampled, so its exact size doesn't matter).
    this.filter = global.scene.createSceneObject("ColorVisionFilter")
    this.filter.setParent(cam)
    this.filter.getTransform().setLocalPosition(new vec3(0, 0, -FILTER_DIST))
    this.filterMat = FILTER_MAT.clone()
    const fb = newBuilder()
    const s = FILTER_DIST * 4
    push(fb, [new vec3(-s, -s, 0), new vec3(s, -s, 0), new vec3(s, s, 0), new vec3(-s, s, 0)],
      [C(1, 1, 1), C(1, 1, 1), C(1, 1, 1), C(1, 1, 1)], [0, 1, 2, 0, 2, 3])
    fb.updateMesh()
    const frmv = this.filter.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    frmv.mesh = fb.getMesh()
    frmv.mainMaterial = this.filterMat
    frmv.setRenderOrder(RO_FILTER)
    this.filter.enabled = false

    this.root = global.scene.createSceneObject("ColorVisionMenu")
    this.root.setParent(cam)

    // Toggle button (top-right).
    this.button = this.mesh(this.root, "VisionButton", (b) => {
      roundRectV(b, 0, 0, BTN, BTN, 1.8, PANEL_TOP, PANEL_BOTTOM)
      roundBorder(b, 0, 0, BTN, BTN, 1.8, 0.25, PANEL_EDGE)
      eye(b, 0, 0, BTN * 0.62, C(1, 1, 1, 0.95), C(0.21, 0.21, 0.22, 1))
    }, RO_UI)
    this.buttonOn = this.mesh(this.button, "VisionButtonOn", (b) => {
      roundBorder(b, 0, 0, BTN, BTN, 1.8, 0.5, PURPLE)
      roundBorder(b, 0, 0, BTN + 1, BTN + 1, 2.3, 1.2, C(0.5, 0.4, 1, 0.45), C(0.5, 0.4, 1, 0))
    }, RO_UI + 1)
    this.buttonOn.enabled = false
    this.targets.push({id: "button", obj: this.button, hw: BTN / 2, hh: BTN / 2})

    // Panel (top-centre).
    this.panel = this.mesh(this.root, "VisionPanel", (b) => {
      roundRectV(b, 0, 0, PANEL_W, PANEL_H, 2.4, PANEL_TOP, PANEL_BOTTOM)
      roundBorder(b, 0, 0, PANEL_W, PANEL_H, 2.4, 0.2, PANEL_EDGE)
    }, RO_UI)
    this.text(this.panel, "Title", "Color Vision Simulation", new vec3(0, TITLE_Y, 0), 2.5, C(1, 1, 1, 1), 400)

    const x0 = -((TILES.length - 1) * (TILE_W + TILE_GAP)) / 2
    TILES.forEach(([mode, label, sym], i) => {
      const tile = this.mesh(this.panel, `Tile_${mode}`, (b) => {
        roundRect(b, 0, 0, TILE_W, TILE_H, 1.6, TILE_FILL)
        roundBorder(b, 0, 0, TILE_W, TILE_H, 1.6, 0.16, TILE_EDGE)
        if (sym.dots) {
          const sp = 2.3
          const dx0 = -((sym.dots.length - 1) * sp) / 2
          sym.dots.forEach((c, k) => {
            disc(b, dx0 + k * sp, -1.8, 0.85, c, 24)
            if (c.x < 0.1) ring(b, dx0 + k * sp, -1.8, 0.85, 0.08, C(1, 1, 1, 0.25))   // keep black visible
          })
        }
        if (sym.struck) struckDisc(b, 0, -1.8, 1.15, sym.struck)
      }, RO_UI + 1)
      tile.getTransform().setLocalPosition(new vec3(x0 + i * (TILE_W + TILE_GAP), TILE_Y, 0))
      this.text(tile, "Label", label, new vec3(0, 1.4, 0), 1.6, C(1, 1, 1, 1), 400)
      const sel = this.mesh(tile, "Selected", (b) => {
        roundBorder(b, 0, 0, TILE_W, TILE_H, 1.6, 0.35, PURPLE)
        roundBorder(b, 0, 0, TILE_W + 0.7, TILE_H + 0.7, 1.95, 1.6, C(0.5, 0.36, 1, 0.55), C(0.5, 0.36, 1, 0))
      }, RO_UI + 2)
      sel.enabled = mode === this.mode
      this.selected.set(mode, sel)
      this.targets.push({id: mode, obj: tile, hw: TILE_W / 2, hh: TILE_H / 2})
    })
    this.panel.enabled = false
    this.layout()
  }

  // ─── Public API ──────────────────────────────────────────────────────────────

  isOpen(): boolean {
    return this.open
  }

  currentMode(): VisionMode {
    return this.mode
  }

  filterActive(): boolean {
    return this.filter.enabled
  }

  setOpen(on: boolean): void {
    this.open = on
    this.panel.enabled = on
    this.buttonOn.enabled = on
  }

  select(mode: VisionMode): void {
    this.mode = mode
    this.selected.forEach((so, m) => (so.enabled = m === mode))
    const M = MATRICES[mode]
    const p = this.filterMat.mainPass as any
    p.recolorRed = new vec3(M[0][0], M[1][0], M[2][0])
    p.recolorGreen = new vec3(M[0][1], M[1][1], M[2][1])
    p.recolorBlue = new vec3(M[0][2], M[1][2], M[2][2])
    this.filter.enabled = mode !== "normal"
    print(`[RR] vision mode ${mode}`)
  }

  /** Normalised screen centre (0..1, y down) of "button" or a mode tile, if visible. */
  screenPointOf(id: string): vec2 | null {
    this.layout()
    const t = this.targets.find((x) => x.id === id)
    if (!t || !t.obj.isEnabledInHierarchy) return null
    return this.camComp.worldSpaceToScreenSpace(t.obj.getTransform().getWorldPosition())
  }

  /** Handle a touch/click at a normalised screen position. Returns true if the UI used it. */
  handleTouch(p: vec2): boolean {
    this.layout()
    for (const t of this.targets) {
      if (!t.obj.isEnabledInHierarchy) continue
      if (!this.hit(t, p)) continue
      if (t.id === "button") this.setOpen(!this.open)
      else this.select(t.id as VisionMode)
      return true
    }
    // A click on the panel background is also swallowed (no accidental scans).
    if (this.open && this.hit({id: "panel", obj: this.panel, hw: PANEL_W / 2, hh: PANEL_H / 2}, p)) return true
    return false
  }

  /** Keep the menu pinned to the top of the view (call every frame). */
  layout(): void {
    const fov = this.camComp.fov > 0 ? this.camComp.fov : 0.8
    const aspect = this.camComp.aspect > 0 ? this.camComp.aspect : 1
    const halfH = UI_DIST * Math.tan(fov / 2)
    const halfW = halfH * aspect
    const s = (2 * halfW * FIT) / PANEL_W
    const m = halfH * MARGIN
    this.root.getTransform().setLocalPosition(new vec3(0, 0, -UI_DIST))
    this.root.getTransform().setLocalScale(new vec3(s, s, s))
    // Button in the top-right corner; panel along the top, left of the button.
    const bx = (halfW - m) / s - BTN / 2
    const by = (halfH - m) / s - BTN / 2
    this.button.getTransform().setLocalPosition(new vec3(bx, by, 0))
    const px = Math.min(0, bx - BTN / 2 - 1.5 - PANEL_W / 2)
    this.panel.getTransform().setLocalPosition(new vec3(px, (halfH - m) / s - PANEL_H / 2, 0))
  }

  // ─── Internals ───────────────────────────────────────────────────────────────

  private hit(t: HitTarget, p: vec2): boolean {
    const wt = t.obj.getTransform().getWorldTransform()
    const a = this.camComp.worldSpaceToScreenSpace(wt.multiplyPoint(new vec3(-t.hw, -t.hh, 0)))
    const c = this.camComp.worldSpaceToScreenSpace(wt.multiplyPoint(new vec3(t.hw, t.hh, 0)))
    return p.x >= Math.min(a.x, c.x) && p.x <= Math.max(a.x, c.x) && p.y >= Math.min(a.y, c.y) && p.y <= Math.max(a.y, c.y)
  }

  private mesh(parent: SceneObject, name: string, build: (b: MeshBuilder) => void, order: number): SceneObject {
    const so = global.scene.createSceneObject(name)
    so.setParent(parent)
    const b = newBuilder()
    build(b)
    b.updateMesh()
    const rmv = so.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    rmv.mesh = b.getMesh()
    rmv.mainMaterial = this.mat
    rmv.setRenderOrder(order)
    return so
  }

  /** Centred text whose cap height is roughly `height` menu units. */
  private text(parent: SceneObject, name: string, str: string, pos: vec3, height: number, color: vec4, weight = 600): Text {
    const so = global.scene.createSceneObject(name)
    so.setParent(parent)
    so.getTransform().setLocalPosition(pos)
    const t = so.createComponent("Component.Text") as Text
    t.text = str
    t.depthTest = false
    t.size = height * 46
    t.weight = weight
    t.layoutRect = Rect.create(-40, 40, -height, height)
    t.horizontalOverflow = HorizontalOverflow.Overflow
    t.horizontalAlignment = HorizontalAlignment.Center
    t.verticalAlignment = VerticalAlignment.Center
    t.textFill.mode = TextFillMode.Solid
    t.textFill.color = color
    t.setRenderOrder(RO_UI + 3)
    return t
  }
}
