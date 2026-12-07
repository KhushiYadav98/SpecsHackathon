// Market.ts — code-built market street with one wooden fruit stall
// (reference: devpost/Images/ReferenceScene.png). PREVIEW STAND-IN scenery.
//
// World: camera / eyes at the origin, facing -Z, floor 150 cm below. Units cm.

import {addBox, addCapsule, addEllipsoid, addFrustum, addGlowDisc, addQuad, glowMaterial, meshObject, mix, noise3, rgb, setBakedLights} from "./MeshKit"

export const FLOOR_Y = -150
export const STALL_Z = -125                  // counter centre
export const COUNTER_W = 170
export const COUNTER_D = 60
export const COUNTER_H = 92
export const COUNTER_TOP_Y = FLOOR_Y + COUNTER_H
export const CRATE_W = 50
export const CRATE_D = 36
export const CRATE_H = 15
export const CRATE_FLOOR = 9                 // false bottom height inside the crate
export const CRATE_X = [-55, 0, 55]
export const CRATE_Z = STALL_Z + 4
export const FRUIT_SLOTS_X = [-15, 0, 15]    // inside each crate
/** Surface the fruit rests on inside the crates (world y). */
export const CRATE_REST_Y = COUNTER_TOP_Y + CRATE_FLOOR

const WOOD = rgb(0.58, 0.38, 0.21)
const WOOD_DARK = rgb(0.40, 0.25, 0.13)
const WOOD_LIGHT = rgb(0.70, 0.50, 0.30)
const CANVAS = rgb(0.86, 0.76, 0.58)
const BLUE = rgb(0.22, 0.33, 0.58)

const POST_X = 88
const POST_FRONT_Z = -112
const POST_BACK_Z = -168
const AWN_FRONT = new vec3(0, 70, -100)      // y, z of the awning's front edge
const AWN_BACK = new vec3(0, 92, -174)
const AWN_HALF_W = 98

function awningY(z: number): number {
  const k = (z - AWN_FRONT.z) / (AWN_BACK.z - AWN_FRONT.z)
  return AWN_FRONT.y + (AWN_BACK.y - AWN_FRONT.y) * k
}

// Lights: the stall's hanging lamp and a string of bulbs under the valance.
const LAMP_Z = STALL_Z - 4
const LAMP_SHADE_Y = 40
const LAMP_BULB = new vec3(0, LAMP_SHADE_Y + 0.5, LAMP_Z)
const STRING_N = 8
const STRING_Y = AWN_FRONT.y - 13 - 9                        // below the scallops
const STRING_Z = AWN_FRONT.z + 1.5
const STRING_BULBS: vec3[] = Array.from({length: STRING_N}, (_, i) => {
  const w = (AWN_HALF_W * 2) / STRING_N
  const x = -AWN_HALF_W + w * (i + 0.5)
  return new vec3(x, STRING_Y - 2.5 * Math.sin(Math.PI * (i + 0.5) / STRING_N), STRING_Z)
})

export function buildMarket(parent: SceneObject): SceneObject {
  const root = global.scene.createSceneObject("Market (preview stand-in)")
  root.setParent(parent)
  // Warm light from the stall lamp and the string lights, baked into every
  // scenery mesh built below (the material is unlit).
  setBakedLights([
    {pos: LAMP_BULB, color: new vec3(1.0, 0.78, 0.48), range: 90, intensity: 1.6},
    ...STRING_BULBS.map((p) => ({pos: p, color: new vec3(1.0, 0.85, 0.55), range: 22, intensity: 0.35})),
  ])
  buildGround(root)
  buildBackdrop(root)
  buildBackgroundStalls(root)
  buildCounter(root)
  buildFrame(root)
  buildAwning(root)
  buildCrates(root)
  buildLamp(root)
  buildVines(root)
  buildSigns(root)
  setBakedLights([])
  buildSky(root)
  buildLightGlow(root)
  return root
}

// ─── Sky: gradient dome + soft clouds ───────────────────────────────────────
const SKY_R = 3000                                  // well inside the camera far plane (10000)
const SKY_ZENITH = rgb(0.42, 0.68, 1.0)
const SKY_MID = rgb(0.62, 0.82, 1.0)
const SKY_HORIZON = rgb(0.88, 0.94, 1.0)
const SKY_BELOW = rgb(0.72, 0.76, 0.78)             // haze under the horizon, past the paving

function skyColor(y: number): vec4 {
  if (y < 0) return mix(SKY_HORIZON, SKY_BELOW, Math.min(1, -y * 6))
  if (y < 0.35) return mix(SKY_HORIZON, SKY_MID, y / 0.35)
  return mix(SKY_MID, SKY_ZENITH, Math.min(1, (y - 0.35) / 0.65))
}

function buildSky(root: SceneObject): void {
  // Inward-facing sphere, colour by height only (no shading), drawn first.
  const sky = meshObject(root, "Sky", (b) => {
    const rings = 32
    const segs = 48
    const base = b.getVerticesCount()
    const data: number[] = []
    const idx: number[] = []
    for (let i = 0; i <= rings; i++) {
      const th = (i / rings) * Math.PI
      for (let j = 0; j <= segs; j++) {
        const ph = (j / segs) * Math.PI * 2
        const n = new vec3(Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph))
        const p = n.uniformScale(SKY_R)
        const c = skyColor(n.y)
        data.push(p.x, p.y, p.z, -n.x, -n.y, -n.z, c.x, c.y, c.z, 1)
      }
    }
    for (let i = 0; i < rings; i++) {
      for (let j = 0; j < segs; j++) {
        const a = base + i * (segs + 1) + j
        const d = a + segs + 1
        idx.push(a, d, a + 1, a + 1, d, d + 1)   // reversed winding: visible from inside
      }
    }
    b.appendVerticesInterleaved(data)
    b.appendIndices(idx)
  })
  ;(sky.getComponent("Component.RenderMeshVisual") as RenderMeshVisual).setRenderOrder(-100)

  // Clouds: clusters of flattened puffs, bright on top, soft grey underneath.
  meshObject(root, "Clouds", (b) => {
    // [azimuth (deg, 0 = straight ahead), elevation (deg), size, seed]
    const clouds: [number, number, number, number][] = [
      [-8, 34, 1.15, 1], [22, 42, 0.9, 2], [-38, 27, 1.0, 3], [48, 30, 1.2, 4],
      [-70, 36, 0.85, 5], [80, 40, 0.95, 6], [5, 55, 0.8, 7], [-25, 60, 0.7, 8],
      [120, 32, 1.0, 9], [-120, 30, 1.1, 10], [160, 38, 0.9, 11], [-165, 45, 0.85, 12],
    ]
    const D = SKY_R * 0.85
    for (const [az, el, size, seed] of clouds) {
      const a = (az * Math.PI) / 180
      const e = (el * Math.PI) / 180
      const dir = new vec3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e))
      const c = dir.uniformScale(D)
      // Local frame: right (tangent, horizontal), up (world up), toward the viewer.
      const right = new vec3(Math.cos(a), 0, Math.sin(a))
      const n = 5 + (seed % 3)
      const W = 260 * size
      for (let k = 0; k < n; k++) {
        const t = (k / (n - 1)) * 2 - 1                         // -1..1 across the cloud
        const jit = noise3(seed * 3.1, k * 1.7, 0.3)
        const r = W * (0.42 - 0.18 * Math.abs(t)) * (0.85 + 0.3 * Math.abs(jit))
        const p = c.add(right.uniformScale(t * W * 0.85))
          .add(vec3.up().uniformScale(r * 0.35 * (1 - Math.abs(t)) + jit * 12))
        addEllipsoid(b, p, new vec3(r * 1.25, r * 0.62, r * 0.9), rgb(1, 1, 1), {
          rings: 8, segs: 14, ambient: 1.0,
          rot: quat.lookAt(right.cross(vec3.up()), vec3.up()),
          colorFn: (nn) => mix(rgb(0.88, 0.91, 0.96), rgb(1, 1, 1), Math.min(1, Math.max(0, 0.5 + nn.y * 0.8))),
        })
      }
    }
  })
}

// ─── Ground: stone paving ───────────────────────────────────────────────────
function buildGround(root: SceneObject): void {
  meshObject(root, "Paving", (b) => {
    const y = FLOOR_Y
    addQuad(b, new vec3(-700, y - 0.3, 300), new vec3(700, y - 0.3, 300), new vec3(700, y - 0.3, -1000), new vec3(-700, y - 0.3, -1000), rgb(0.33, 0.30, 0.26))
    const T = 50
    for (let ix = -12; ix < 12; ix++) {
      for (let iz = -18; iz < 5; iz++) {
        const x0 = ix * T + 1
        const z0 = iz * T + 1
        const v = noise3(ix * 0.9, iz * 1.3, 0.5)
        const c = mix(rgb(0.66, 0.60, 0.52), rgb(0.55, 0.50, 0.44), 0.5 + 0.5 * v)
        addQuad(b, new vec3(x0, y, z0 + T - 2), new vec3(x0 + T - 2, y, z0 + T - 2), new vec3(x0 + T - 2, y, z0), new vec3(x0, y, z0), c)
      }
    }
  })
}

// ─── Far backdrop: shop fronts closing the street ──────────────────────────
function buildBackdrop(root: SceneObject): void {
  meshObject(root, "Backdrop", (b) => {
    const z = -900
    const fronts = [rgb(0.85, 0.74, 0.58), rgb(0.78, 0.62, 0.48), rgb(0.88, 0.80, 0.66), rgb(0.72, 0.60, 0.50), rgb(0.82, 0.70, 0.54)]
    for (let i = 0; i < 7; i++) {
      const x = -720 + i * 240
      const h = 380 + (i % 3) * 60
      addBox(b, new vec3(x, FLOOR_Y + h / 2, z), new vec3(236, h, 40), fronts[i % fronts.length])
      // windows + door
      for (let wx = -1; wx <= 1; wx += 2) {
        addBox(b, new vec3(x + wx * 55, FLOOR_Y + h - 110, z + 21), new vec3(50, 70, 2), rgb(0.30, 0.36, 0.42))
      }
      addBox(b, new vec3(x, FLOOR_Y + 60, z + 21), new vec3(70, 120, 2), rgb(0.35, 0.24, 0.16))
      // shop awning
      addBox(b, new vec3(x, FLOOR_Y + 170, z + 40), new vec3(200, 6, 60), i % 2 ? rgb(0.72, 0.22, 0.18) : rgb(0.25, 0.48, 0.32),
        quat.angleAxis(0.35, vec3.right()))
    }
  })
  // Trees
  meshObject(root, "Trees", (b) => {
    const trees: [number, number][] = [[-420, -560], [430, -600], [-160, -760], [230, -820]]
    for (const [x, z] of trees) {
      addBox(b, new vec3(x, FLOOR_Y + 110, z), new vec3(16, 220, 16), rgb(0.36, 0.25, 0.15))
      for (let k = 0; k < 4; k++) {
        const o = new vec3(Math.cos(k * 1.9) * 45, 250 + (k % 2) * 40, Math.sin(k * 1.9) * 35)
        addEllipsoid(b, new vec3(x, FLOOR_Y, z).add(o), new vec3(75, 60, 70), rgb(0.30, 0.52, 0.22),
          {rings: 8, segs: 12, colorFn: (n) => mix(rgb(0.24, 0.44, 0.18), rgb(0.42, 0.64, 0.26), 0.5 + 0.5 * n.y)})
      }
    }
  })
}

// ─── Other stalls further down the street ───────────────────────────────────
function buildBackgroundStalls(root: SceneObject): void {
  const stalls: [number, number, vec4, vec4[]][] = [
    [-250, -400, rgb(0.75, 0.20, 0.18), [rgb(0.95, 0.55, 0.10), rgb(0.98, 0.80, 0.20)]],
    [260, -430, rgb(0.20, 0.50, 0.32), [rgb(0.85, 0.15, 0.12), rgb(0.55, 0.78, 0.22)]],
    [-60, -620, rgb(0.85, 0.50, 0.12), [rgb(0.55, 0.20, 0.45), rgb(0.95, 0.85, 0.30)]],
    [190, -680, rgb(0.25, 0.35, 0.62), [rgb(0.98, 0.60, 0.15), rgb(0.40, 0.65, 0.20)]],
  ]
  stalls.forEach(([x, z, awn, fruit], si) => {
    meshObject(root, `Stall_${si}`, (b) => {
      const top = FLOOR_Y + 80
      addBox(b, new vec3(x, top - 40, z), new vec3(150, 80, 70), WOOD)
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        addBox(b, new vec3(x + sx * 72, FLOOR_Y + 110, z + sz * 32), new vec3(7, 220, 7), WOOD_DARK)
      }
      for (let i = 0; i < 6; i++) {
        const c = i % 2 ? CANVAS : awn
        addBox(b, new vec3(x - 75 + 12.5 + i * 25, FLOOR_Y + 222, z), new vec3(25, 4, 90), c, quat.angleAxis(0.18, vec3.right()))
      }
      for (let i = 0; i < 18; i++) {
        const px = x - 60 + (i % 6) * 24 + noise3(i, si, 1) * 4
        const pz = z - 22 + Math.floor(i / 6) * 22
        const c = fruit[(i + si) % 2]
        addEllipsoid(b, new vec3(px, top + 6 + (i % 2) * 3, pz), new vec3(7, 6.5, 7), c, {rings: 7, segs: 10})
      }
    })
  })
}

// ─── Counter with burlap cloth ──────────────────────────────────────────────
function buildCounter(root: SceneObject): void {
  meshObject(root, "Counter", (b) => {
    const cz = STALL_Z
    const frontZ = cz + COUNTER_D / 2
    addBox(b, new vec3(0, FLOOR_Y + (COUNTER_H - 5) / 2, cz), new vec3(COUNTER_W, COUNTER_H - 5, COUNTER_D), WOOD)
    // Planks on the front face.
    for (let y = FLOOR_Y + 12; y < COUNTER_TOP_Y - 6; y += 14) {
      addBox(b, new vec3(0, y, frontZ + 0.3), new vec3(COUNTER_W - 2, 1, 0.8), WOOD_DARK)
    }
    // Top board with an overhang, plus an edge trim.
    addBox(b, new vec3(0, COUNTER_TOP_Y - 2.5, cz + 2), new vec3(COUNTER_W + 10, 5, COUNTER_D + 8), WOOD_LIGHT)
    addBox(b, new vec3(0, COUNTER_TOP_Y - 6, frontZ + 6), new vec3(COUNTER_W + 10, 3, 2), WOOD_DARK)
  })
}

// ─── Posts and beams ────────────────────────────────────────────────────────
function buildFrame(root: SceneObject): void {
  meshObject(root, "StallFrame", (b) => {
    for (const sx of [-1, 1]) {
      for (const z of [POST_FRONT_Z, POST_BACK_Z]) {
        const top = awningY(z)
        addBox(b, new vec3(sx * POST_X, (FLOOR_Y + top) / 2, z), new vec3(9, top - FLOOR_Y, 9), WOOD)
      }
      // Side beam under the awning.
      const yF = awningY(POST_FRONT_Z) - 5
      const yB = awningY(POST_BACK_Z) - 5
      const len = Math.sqrt((POST_BACK_Z - POST_FRONT_Z) ** 2 + (yB - yF) ** 2)
      const ang = Math.atan2(yB - yF, POST_FRONT_Z - POST_BACK_Z)
      addBox(b, new vec3(sx * POST_X, (yF + yB) / 2, (POST_FRONT_Z + POST_BACK_Z) / 2), new vec3(7, 6, len), WOOD_DARK,
        quat.angleAxis(ang, vec3.right()))
    }
    // Front and back cross beams.
    addBox(b, new vec3(0, awningY(POST_FRONT_Z) - 5, POST_FRONT_Z), new vec3(POST_X * 2 + 9, 7, 7), WOOD_DARK)
    addBox(b, new vec3(0, awningY(POST_BACK_Z) - 5, POST_BACK_Z), new vec3(POST_X * 2 + 9, 7, 7), WOOD_DARK)
  })
}

// ─── Striped canvas awning with a scalloped valance ────────────────────────
function buildAwning(root: SceneObject): void {
  meshObject(root, "Awning", (b) => {
    const n = 8
    const w = (AWN_HALF_W * 2) / n
    for (let i = 0; i < n; i++) {
      const x0 = -AWN_HALF_W + i * w
      const x1 = x0 + w
      const c = i % 2 ? BLUE : CANVAS
      const sag = 1.5
      addQuad(b, new vec3(x0, AWN_FRONT.y, AWN_FRONT.z), new vec3(x1, AWN_FRONT.y, AWN_FRONT.z),
        new vec3(x1, AWN_BACK.y - sag, AWN_BACK.z), new vec3(x0, AWN_BACK.y - sag, AWN_BACK.z), c)
      // Valance: straight band, then a rounded scallop.
      const z = AWN_FRONT.z + 0.2
      const yTop = AWN_FRONT.y
      const yMid = yTop - 13
      addQuad(b, new vec3(x0, yMid, z), new vec3(x1, yMid, z), new vec3(x1, yTop, z), new vec3(x0, yTop, z), c)
      const steps = 6
      for (let k = 0; k < steps; k++) {
        const a0 = Math.PI * (k / steps)
        const a1 = Math.PI * ((k + 1) / steps)
        const xa = x0 + w / 2 - Math.cos(a0) * w / 2
        const xb = x0 + w / 2 - Math.cos(a1) * w / 2
        const ya = yMid - Math.sin(a0) * 6
        const yb = yMid - Math.sin(a1) * 6
        addQuad(b, new vec3(xa, ya, z), new vec3(xb, yb, z), new vec3(xb, yMid, z), new vec3(xa, yMid, z), c)
      }
      // Stitched seam line along the valance.
      addQuad(b, new vec3(x0, yTop - 3, z + 0.1), new vec3(x1, yTop - 3, z + 0.1), new vec3(x1, yTop - 2.4, z + 0.1), new vec3(x0, yTop - 2.4, z + 0.1), rgb(0.95, 0.88, 0.70))
    }
  })
}

// ─── Three open wooden crates on the counter ───────────────────────────────
function buildCrates(root: SceneObject): void {
  meshObject(root, "Crates", (b) => {
    for (const cx of CRATE_X) {
      const c = new vec3(cx, COUNTER_TOP_Y, CRATE_Z)
      const t = 1.6
      addBox(b, c.add(new vec3(0, CRATE_FLOOR - 0.5, 0)), new vec3(CRATE_W - 2 * t, 1, CRATE_D - 2 * t), WOOD_DARK)  // false bottom
      addBox(b, c.add(new vec3(0, 0.6, 0)), new vec3(CRATE_W, 1.2, CRATE_D), WOOD_DARK)
      // Walls as two slats with a gap.
      // The front (+Z) wall has only the low slat so the fruit stays visible.
      for (const [y0, h] of [[1.2, 6.2], [8.4, 6.6]]) {
        const yc = y0 + h / 2
        for (const sz of y0 > 5 ? [-1] : [-1, 1]) addBox(b, c.add(new vec3(0, yc, sz * (CRATE_D / 2 - t / 2))), new vec3(CRATE_W, h, t), WOOD_LIGHT)
        for (const sx of [-1, 1]) addBox(b, c.add(new vec3(sx * (CRATE_W / 2 - t / 2), yc, 0)), new vec3(t, h, CRATE_D - 2 * t), WOOD)
      }
      // Corner posts.
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        addBox(b, c.add(new vec3(sx * (CRATE_W / 2 - 1), CRATE_H / 2, sz * (CRATE_D / 2 - 1))), new vec3(2.4, CRATE_H, 2.4), WOOD_DARK)
      }
    }
  })
}

// ─── Hanging lamp ───────────────────────────────────────────────────────────
function buildLamp(root: SceneObject): void {
  meshObject(root, "Lamp", (b) => {
    const z = LAMP_Z
    const topY = awningY(z)
    const shadeY = LAMP_SHADE_Y
    addBox(b, new vec3(0, (topY + shadeY + 9) / 2, z), new vec3(0.6, topY - shadeY - 9, 0.6), rgb(0.12, 0.10, 0.08))
    addFrustum(b, new vec3(0, shadeY, z), 11, 2.5, 9, rgb(0.42, 0.30, 0.16), rgb(1.0, 0.88, 0.60))
    addEllipsoid(b, LAMP_BULB, new vec3(3, 3, 3), rgb(1, 0.97, 0.85), {rings: 8, segs: 12, ambient: 1})
  })
  // String lights: a sagging wire with small warm bulbs.
  meshObject(root, "StringLights", (b) => {
    const wire = rgb(0.10, 0.09, 0.08)
    const ends = [new vec3(-AWN_HALF_W, STRING_Y + 4, STRING_Z), ...STRING_BULBS.map((p) => p.add(new vec3(0, 1.6, 0))),
      new vec3(AWN_HALF_W, STRING_Y + 4, STRING_Z)]
    for (let i = 0; i + 1 < ends.length; i++) addCapsule(b, ends[i], ends[i + 1], 0.18, wire, 4, 6)
    for (const p of STRING_BULBS) {
      addCapsule(b, p.add(new vec3(0, 1.6, 0)), p.add(new vec3(0, 0.9, 0)), 0.45, wire, 4, 6)
      addEllipsoid(b, p, new vec3(1.1, 1.4, 1.1), rgb(1, 0.92, 0.70), {rings: 6, segs: 10, ambient: 1})
    }
  })
}

// Soft light cone hanging down from `top`: colour at the top ring, black
// (= invisible with additive blending) at the bottom, so it has no hard edge.
function addBeam(b: MeshBuilder, top: vec3, rTop: number, rBottom: number, h: number, color: vec4, S = 32): void {
  const base = b.getVerticesCount()
  const data: number[] = []
  const idx: number[] = []
  const rows = [0, 0.3, 0.65, 1]
  const fall = [1, 0.55, 0.2, 0]
  for (let k = 0; k < rows.length; k++) {
    const t = rows[k]
    const r = rTop + (rBottom - rTop) * t
    const f = fall[k]
    for (let j = 0; j <= S; j++) {
      const ph = (j / S) * Math.PI * 2
      data.push(top.x + Math.cos(ph) * r, top.y - h * t, top.z + Math.sin(ph) * r, Math.cos(ph), 0, Math.sin(ph),
        color.x * f, color.y * f, color.z * f, 1)
    }
  }
  for (let k = 0; k < rows.length - 1; k++) {
    for (let j = 0; j < S; j++) {
      const a = base + k * (S + 1) + j
      const d = a + S + 1
      idx.push(a, d, a + 1, a + 1, d, d + 1)
      idx.push(a, a + 1, d, a + 1, d + 1, d)
    }
  }
  b.appendVerticesInterleaved(data)
  b.appendIndices(idx)
}

// Additive glow: halo round the bulbs, a faint beam under the lamp shade and
// warm light pools on the counter top and the paving in front of the stall.
function buildLightGlow(root: SceneObject): void {
  const glow = glowMaterial()
  const halo = (b: MeshBuilder, c: vec3, r: number, k: number): void => {
    addEllipsoid(b, c, new vec3(r, r, r), rgb(0.42 * k, 0.30 * k, 0.13 * k), {rings: 10, segs: 16, ambient: 1})
    addEllipsoid(b, c, new vec3(r * 1.9, r * 1.9, r * 1.9), rgb(0.16 * k, 0.11 * k, 0.05 * k), {rings: 10, segs: 16, ambient: 1})
  }
  meshObject(root, "LampGlow", (b) => {
    halo(b, LAMP_BULB.add(new vec3(0, -1.5, 0)), 5, 1)
    for (const p of STRING_BULBS) halo(b, p, 2.2, 0.7)
    // Beam: narrow and bright at the shade, fading to nothing toward the counter.
    addBeam(b, new vec3(0, LAMP_SHADE_Y, LAMP_Z), 10, 60, LAMP_SHADE_Y - COUNTER_TOP_Y - 4, rgb(0.07, 0.054, 0.028))
    addGlowDisc(b, new vec3(0, COUNTER_TOP_Y + 0.4, LAMP_Z + 6), 95, rgb(0.30, 0.22, 0.10))
    addGlowDisc(b, new vec3(0, FLOOR_Y + 0.4, STALL_Z + 55), 110, rgb(0.13, 0.10, 0.05))
  }, glow)
}

// ─── Ivy on the front-left post ─────────────────────────────────────────────
function buildVines(root: SceneObject): void {
  meshObject(root, "Vines", (b) => {
    const px = -POST_X
    const pz = POST_FRONT_Z
    for (let i = 0; i < 26; i++) {
      const y = awningY(pz) - 4 - i * 6.5
      const a = i * 2.1
      const p = new vec3(px + Math.cos(a) * 7, y, pz + Math.sin(a) * 7 + 2)
      const g = mix(rgb(0.22, 0.48, 0.16), rgb(0.42, 0.68, 0.25), 0.5 + 0.5 * noise3(i, 2, 3))
      addEllipsoid(b, p, new vec3(3.4, 0.35, 2.6), g, {rings: 5, segs: 8, rot: quat.fromEulerAngles(0.6 * Math.sin(a), a, 0.9)})
    }
    addCapsule(b, new vec3(px + 5, awningY(pz) - 4, pz + 5), new vec3(px + 4, FLOOR_Y + 60, pz + 6), 0.5, rgb(0.30, 0.40, 0.15), 4, 6)
  })
}

// ─── Name boards above the crates ───────────────────────────────────────────
const SIGN_NAMES = ["Apple", "Banana", "Papaya"]
function buildSigns(root: SceneObject): void {
  const y = COUNTER_TOP_Y + CRATE_H + 11
  const z = CRATE_Z - CRATE_D / 2 - 1
  meshObject(root, "SignBoards", (b) => {
    for (const cx of CRATE_X) {
      addBox(b, new vec3(cx, y, z), new vec3(30, 10, 1.2), rgb(0.30, 0.20, 0.12))
      addBox(b, new vec3(cx, y, z - 0.6), new vec3(31.5, 11.5, 0.8), WOOD_LIGHT)   // frame behind the board
      for (const sx of [-1, 1]) addBox(b, new vec3(cx + sx * 10, (y + COUNTER_TOP_Y + CRATE_H) / 2 - 3, z - 0.5), new vec3(1.2, 14, 1.2), WOOD_DARK)
    }
  })
  CRATE_X.forEach((cx, i) => {
    const so = global.scene.createSceneObject(`Sign_${SIGN_NAMES[i]}`)
    so.setParent(root)
    so.getTransform().setWorldPosition(new vec3(cx, y, z + 0.9))
    const t = so.createComponent("Component.Text") as Text
    t.text = SIGN_NAMES[i]
    t.size = 120
    t.weight = 700
    t.depthTest = true
    t.horizontalAlignment = HorizontalAlignment.Center
    t.verticalAlignment = VerticalAlignment.Center
    t.textFill.mode = TextFillMode.Solid
    t.textFill.color = rgb(0.98, 0.95, 0.88)
  })
}
