// MeshKit.ts — shared MeshBuilder helpers for the Ripeness Reader preview scene.
//
// Every mesh uses one unlit material with Vertex Color = Base Color, so shading
// is baked into the vertex colours from a fixed warm "lamp" light.

export const PROP_MAT = requireAsset("../Materials/PropMat.mat") as Material

const LIGHT = new vec3(0.35, 0.8, 0.5).normalize()

export function rgb(r: number, g: number, b: number): vec4 {
  return new vec4(r, g, b, 1)
}

export function mix(a: vec4, b: vec4, t: number): vec4 {
  const k = Math.max(0, Math.min(1, t))
  return new vec4(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, a.z + (b.z - a.z) * k, a.w + (b.w - a.w) * k)
}

export function shade(c: vec4, n: vec3, ambient = 0.58): vec4 {
  const k = ambient + (1 - ambient) * Math.max(0, n.dot(LIGHT))
  return new vec4(c.x * k, c.y * k, c.z * k, c.w)
}

/** Cheap deterministic noise in [-1, 1] (for spots, streaks, tile variation). */
export function noise3(x: number, y: number, z: number): number {
  return Math.sin(x * 1.7 + Math.sin(y * 2.3 + z * 0.7) * 1.9) * Math.cos(z * 1.3 + Math.sin(x * 0.9 - y * 1.1) * 2.1)
}

export function newBuilder(): MeshBuilder {
  const b = new MeshBuilder([
    {name: "position", components: 3},
    {name: "normal", components: 3, normalized: true},
    {name: "color", components: 4},
  ])
  b.topology = MeshTopology.Triangles
  b.indexType = MeshIndexType.UInt16
  return b
}

// ─── Baked point lights ─────────────────────────────────────────────────────
// The material is unlit, so Lens Studio light components would have no effect.
// Instead, while lights are set, meshObject() adds each light's warm
// contribution to the vertex colours (positions in the parent's space — use
// only for static scenery built at the origin).

export interface BakedLight {
  pos: vec3
  color: vec3       // light colour (0..1)
  range: number     // cm at which the light falls to half strength
  intensity: number
}

let bakedLights: BakedLight[] = []

export function setBakedLights(lights: BakedLight[]): void {
  bakedLights = lights
}

function applyLights(data: number[]): void {
  for (let i = 0; i + 9 < data.length; i += 10) {
    let r = 0
    let g = 0
    let bl = 0
    for (const L of bakedLights) {
      const dx = L.pos.x - data[i]
      const dy = L.pos.y - data[i + 1]
      const dz = L.pos.z - data[i + 2]
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1
      const ndl = (data[i + 3] * dx + data[i + 4] * dy + data[i + 5] * dz) / dist
      const facing = Math.max(0, ndl * 0.8 + 0.2)      // a little wrap-around
      const att = 1 / (1 + (dist / L.range) * (dist / L.range))
      const k = L.intensity * att * facing
      r += L.color.x * k
      g += L.color.y * k
      bl += L.color.z * k
    }
    data[i + 6] = Math.min(1, data[i + 6] * (1 + r))
    data[i + 7] = Math.min(1, data[i + 7] * (1 + g))
    data[i + 8] = Math.min(1, data[i + 8] * (1 + bl))
  }
}

// Collects what the add* helpers write so lights can be baked before upload.
class MeshRecorder {
  readonly data: number[] = []
  readonly idx: number[] = []
  getVerticesCount(): number {
    return this.data.length / 10
  }
  appendVerticesInterleaved(v: number[]): void {
    for (const x of v) this.data.push(x)
  }
  appendIndices(v: number[]): void {
    for (const x of v) this.idx.push(x)
  }
}

export function meshObject(parent: SceneObject, name: string, build: (b: MeshBuilder) => void,
  material: Material = PROP_MAT): SceneObject {
  const so = global.scene.createSceneObject(name)
  so.setParent(parent)
  const b = newBuilder()
  if (bakedLights.length > 0 && material === PROP_MAT) {
    const rec = new MeshRecorder()
    build(rec as unknown as MeshBuilder)
    applyLights(rec.data)
    b.appendVerticesInterleaved(rec.data)
    b.appendIndices(rec.idx)
  } else {
    build(b)
  }
  const rmv = so.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
  rmv.mesh = b.getMesh()
  rmv.mainMaterial = material
  b.updateMesh()
  return so
}

/** Box centred at `c`, optionally rotated, flat-shaded per face. */
export function addBox(b: MeshBuilder, c: vec3, size: vec3, color: vec4, rot: quat | null = null): void {
  const h = size.uniformScale(0.5)
  const faces: [vec3, vec3, vec3][] = [
    [new vec3(1, 0, 0), new vec3(0, 0, -1), new vec3(0, 1, 0)],
    [new vec3(-1, 0, 0), new vec3(0, 0, 1), new vec3(0, 1, 0)],
    [new vec3(0, 1, 0), new vec3(1, 0, 0), new vec3(0, 0, -1)],
    [new vec3(0, -1, 0), new vec3(1, 0, 0), new vec3(0, 0, 1)],
    [new vec3(0, 0, 1), new vec3(1, 0, 0), new vec3(0, 1, 0)],
    [new vec3(0, 0, -1), new vec3(-1, 0, 0), new vec3(0, 1, 0)],
  ]
  const data: number[] = []
  const idx: number[] = []
  const base = b.getVerticesCount()
  for (const [n0, u, v] of faces) {
    const off = base + data.length / 10
    const center = new vec3(n0.x * h.x, n0.y * h.y, n0.z * h.z)
    const ue = new vec3(u.x * h.x, u.y * h.y, u.z * h.z)
    const ve = new vec3(v.x * h.x, v.y * h.y, v.z * h.z)
    const n = rot ? rot.multiplyVec3(n0) : n0
    const col = shade(color, n)
    const corners = [center.sub(ue).sub(ve), center.add(ue).sub(ve), center.add(ue).add(ve), center.sub(ue).add(ve)]
    for (const p0 of corners) {
      const p = c.add(rot ? rot.multiplyVec3(p0) : p0)
      data.push(p.x, p.y, p.z, n.x, n.y, n.z, col.x, col.y, col.z, col.w)
    }
    idx.push(off, off + 1, off + 2, off, off + 2, off + 3)
  }
  b.appendVerticesInterleaved(data)
  b.appendIndices(idx)
}

/** Double-sided quad p0..p3 (counter-clockwise seen from the front). */
export function addQuad(b: MeshBuilder, p0: vec3, p1: vec3, p2: vec3, p3: vec3, color: vec4): void {
  const n = p1.sub(p0).cross(p3.sub(p0)).normalize()
  const base = b.getVerticesCount()
  const data: number[] = []
  for (const s of [1, -1]) {
    const nn = n.uniformScale(s)
    const col = shade(color, nn)
    for (const p of [p0, p1, p2, p3]) data.push(p.x, p.y, p.z, nn.x, nn.y, nn.z, col.x, col.y, col.z, col.w)
  }
  b.appendVerticesInterleaved(data)
  b.appendIndices([base, base + 1, base + 2, base, base + 2, base + 3,
    base + 4, base + 6, base + 5, base + 4, base + 7, base + 6])
}

/**
 * Ellipsoid. `colorFn(n, local)` picks the unshaded colour per vertex; `warp`
 * can reshape the unit-sphere point before scaling (pear shapes, dents).
 */
export function addEllipsoid(b: MeshBuilder, c: vec3, r: vec3, color: vec4,
  opts: {rings?: number; segs?: number; colorFn?: (n: vec3) => vec4; warp?: (n: vec3) => vec3; rot?: quat; ambient?: number} = {}): void {
  const rings = opts.rings ?? 14
  const segs = opts.segs ?? 20
  const base = b.getVerticesCount()
  const data: number[] = []
  const idx: number[] = []
  for (let i = 0; i <= rings; i++) {
    const th = (i / rings) * Math.PI
    for (let j = 0; j <= segs; j++) {
      const ph = (j / segs) * Math.PI * 2
      const n0 = new vec3(Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph))
      const w = opts.warp ? opts.warp(n0) : n0
      let p = new vec3(w.x * r.x, w.y * r.y, w.z * r.z)
      let n = new vec3(n0.x / r.x, n0.y / r.y, n0.z / r.z).normalize()
      if (opts.rot) {
        p = opts.rot.multiplyVec3(p)
        n = opts.rot.multiplyVec3(n)
      }
      p = c.add(p)
      const col = shade(opts.colorFn ? opts.colorFn(n0) : color, n, opts.ambient)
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

/** Capsule with sphere centres at `from` and `to`. */
export function addCapsule(b: MeshBuilder, from: vec3, to: vec3, r: number, color: vec4, R = 10, S = 14): void {
  const axisV = to.sub(from)
  const a = axisV.length > 1e-4 ? axisV.normalize() : vec3.up()
  const ref = Math.abs(a.y) < 0.9 ? vec3.up() : vec3.right()
  const u = ref.cross(a).normalize()
  const v = u.cross(a)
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
      const col = shade(color, n, 0.62)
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

/**
 * Tube along a polyline with per-point radius (taper to ~0 for closed ends).
 * `colorFn(t, n)` gives the colour along the tube (t = 0..1).
 */
export function addTube(b: MeshBuilder, pts: vec3[], radii: number[], colorFn: (t: number, n: vec3) => vec4, S = 12): void {
  const base = b.getVerticesCount()
  const data: number[] = []
  const idx: number[] = []
  let prevU = vec3.zero()
  for (let i = 0; i < pts.length; i++) {
    const a = (i === 0 ? pts[1].sub(pts[0]) : i === pts.length - 1 ? pts[i].sub(pts[i - 1]) : pts[i + 1].sub(pts[i - 1])).normalize()
    let u = i === 0 ? (Math.abs(a.y) < 0.9 ? vec3.up() : vec3.right()).cross(a).normalize() : prevU.sub(a.uniformScale(prevU.dot(a))).normalize()
    prevU = u
    const v = a.cross(u)
    const t = i / (pts.length - 1)
    for (let j = 0; j <= S; j++) {
      const ph = (j / S) * Math.PI * 2
      const n = u.uniformScale(Math.cos(ph)).add(v.uniformScale(Math.sin(ph)))
      const p = pts[i].add(n.uniformScale(radii[i]))
      const col = shade(colorFn(t, n), n)
      data.push(p.x, p.y, p.z, n.x, n.y, n.z, col.x, col.y, col.z, col.w)
    }
  }
  for (let i = 0; i < pts.length - 1; i++) {
    for (let j = 0; j < S; j++) {
      const p0 = base + i * (S + 1) + j
      const p1 = p0 + S + 1
      idx.push(p0, p0 + 1, p1, p0 + 1, p1 + 1, p1)
    }
  }
  b.appendVerticesInterleaved(data)
  b.appendIndices(idx)
}

/** Open frustum around +Y (both sides), e.g. a lamp shade. */
export function addFrustum(b: MeshBuilder, c: vec3, rBottom: number, rTop: number, h: number,
  outer: vec4, inner: vec4, S = 24): void {
  const base = b.getVerticesCount()
  const data: number[] = []
  const idx: number[] = []
  const slope = (rBottom - rTop) / h
  for (const side of [1, -1]) {
    const off = base + data.length / 10
    for (const [y, r] of [[0, rBottom], [h, rTop]]) {
      for (let j = 0; j <= S; j++) {
        const ph = (j / S) * Math.PI * 2
        const n = new vec3(Math.cos(ph), slope, Math.sin(ph)).normalize().uniformScale(side)
        const p = c.add(new vec3(Math.cos(ph) * r, y, Math.sin(ph) * r))
        const col = side > 0 ? shade(outer, n) : inner
        data.push(p.x, p.y, p.z, n.x, n.y, n.z, col.x, col.y, col.z, col.w)
      }
    }
    for (let j = 0; j < S; j++) {
      const p0 = off + j
      const p1 = p0 + S + 1
      if (side > 0) idx.push(p0, p1, p0 + 1, p0 + 1, p1, p1 + 1)
      else idx.push(p0, p0 + 1, p1, p0 + 1, p1 + 1, p1)
    }
  }
  b.appendVerticesInterleaved(data)
  b.appendIndices(idx)
}

/** Flat annulus in the XY plane, both sides (unshaded: overlays). */
export function addFlatRing(b: MeshBuilder, r: number, w: number, color: vec4, segs = 40): void {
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

/** Flat rectangle in the XY plane, both sides (unshaded: overlays). */
export function addFlatRect(b: MeshBuilder, cx: number, cy: number, w: number, h: number, color: vec4): void {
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

/** Viewfinder corner brackets around a unit square (±1) in the XY plane. */
export function addCorners(b: MeshBuilder, arm: number, thick: number, color: vec4): void {
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    addFlatRect(b, sx * (1 - arm / 2), sy * 1, arm, thick, color)
    addFlatRect(b, sx * 1, sy * (1 - arm / 2), thick, arm, color)
  }
}

/** Overlay material: same vertex colours, drawn on top of everything. */
/** Additive glow material: adds light, never darkens; black = invisible. */
export function glowMaterial(): Material {
  const m = PROP_MAT.clone()
  m.mainPass.blendMode = BlendMode.Add
  m.mainPass.depthWrite = false
  return m
}

/** Horizontal disc (XZ plane) fading from `color` at the centre to black at the rim. Both sides. */
export function addGlowDisc(b: MeshBuilder, c: vec3, r: number, color: vec4, segs = 40): void {
  const base = b.getVerticesCount()
  const data: number[] = []
  const idx: number[] = []
  const rings = [0, 0.35, 0.7, 1]
  const fall = [1, 0.6, 0.22, 0]
  for (let k = 0; k < rings.length; k++) {
    for (let j = 0; j <= segs; j++) {
      const ph = (j / segs) * Math.PI * 2
      const f = fall[k]
      data.push(c.x + Math.cos(ph) * r * rings[k], c.y, c.z + Math.sin(ph) * r * rings[k], 0, 1, 0,
        color.x * f, color.y * f, color.z * f, 1)
    }
  }
  for (let k = 0; k < rings.length - 1; k++) {
    for (let j = 0; j < segs; j++) {
      const a = base + k * (segs + 1) + j
      const d = a + segs + 1
      idx.push(a, d, a + 1, a + 1, d, d + 1)
      idx.push(a, a + 1, d, a + 1, d + 1, d)
    }
  }
  b.appendVerticesInterleaved(data)
  b.appendIndices(idx)
}

export function overlayMaterial(): Material {
  const m = PROP_MAT.clone()
  m.mainPass.depthTest = false
  m.mainPass.depthWrite = false
  return m
}
