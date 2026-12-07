// Fruits.ts — code-built apple, banana bunch and papaya, each in three states
// (ripe / unripe / rotten). Mesh origin = fruit centre; the fruit rests on a
// surface when its origin sits `rest` cm above it.

import {addCapsule, addEllipsoid, addTube, meshObject, mix, noise3, rgb} from "./MeshKit"

export type FruitKind = "apple" | "banana" | "papaya"
export type Ripeness = "ripe" | "unripe" | "rotten"

export interface FruitShape {
  rest: number      // origin height above the surface it sits on
  hit: vec3         // ray-test ellipsoid radii (fruit-local)
}

export const FRUIT_SHAPE: Record<FruitKind, FruitShape> = {
  apple: {rest: 3.8, hit: new vec3(5, 5, 5)},
  banana: {rest: 3.3, hit: new vec3(6.5, 5, 10.5)},
  papaya: {rest: 5.5, hit: new vec3(6.8, 6.4, 10.8)},
}

export const FRUIT_NAME: Record<FruitKind, string> = {apple: "Apple", banana: "Banana", papaya: "Papaya"}

export const RESULT_TEXT: Record<Ripeness, string> = {
  ripe: "Ripe! Good to eat!",
  unripe: "Unripe! Not good enough to buy",
  rotten: "Rotten!",
}

const DARK_ROT = rgb(0.16, 0.10, 0.05)

function phi(n: vec3): number {
  return Math.atan2(n.z, n.x)
}

// ─── Apple ──────────────────────────────────────────────────────────────────
function buildApple(b: MeshBuilder, r: Ripeness): void {
  const rotten = r === "rotten"
  const radii = rotten ? new vec3(4.0, 3.4, 4.0) : new vec3(4.1, 3.8, 4.1)
  const red = rgb(0.80, 0.07, 0.08)
  const colorFn = (n: vec3): vec4 => {
    if (r === "ripe") {
      const streak = 0.5 + 0.5 * Math.sin(phi(n) * 13 + n.y * 3)
      let c = mix(red, rgb(0.97, 0.30, 0.14), streak * 0.35)
      c = mix(c, rgb(0.85, 0.72, 0.25), Math.max(0, n.y - 0.82) * 3)   // pale around the stem
      return c
    }
    if (r === "unripe") {
      return mix(rgb(0.52, 0.80, 0.22), rgb(0.80, 0.85, 0.30), Math.max(0, -n.y) * 0.6)
    }
    const base = mix(rgb(0.48, 0.30, 0.12), rgb(0.36, 0.22, 0.09), 0.5 + 0.5 * noise3(n.x * 3, n.y * 3, n.z * 3))
    const spot = noise3(n.x * 4 + 1, n.y * 4, n.z * 4 - 2)
    return spot > 0.25 ? mix(base, DARK_ROT, (spot - 0.25) * 2.5) : base
  }
  const warp = (n: vec3): vec3 => {
    // Flatten the poles a little (stem / blossom dimples).
    const ay = Math.abs(n.y)
    const y = ay > 0.75 ? Math.sign(n.y) * (0.75 + (ay - 0.75) * 0.15) : n.y
    const wob = rotten ? 1 + 0.07 * noise3(n.x * 5, n.y * 5, n.z * 5) : 1
    return new vec3(n.x * wob, y * wob, n.z * wob)
  }
  addEllipsoid(b, vec3.zero(), radii, red, {colorFn, warp, rings: 16, segs: 24})
  const top = radii.y * 0.79
  addCapsule(b, new vec3(0, top - 0.6, 0), new vec3(0.35, top + 1.6, 0.1), 0.24, rotten ? rgb(0.22, 0.15, 0.08) : rgb(0.38, 0.24, 0.10), 6, 8)
  if (!rotten) {
    addEllipsoid(b, new vec3(1.3, top + 1.0, 0.2), new vec3(1.5, 0.18, 0.7), rgb(0.30, 0.62, 0.18),
      {rot: quat.angleAxis(-0.45, vec3.forward()), rings: 6, segs: 10})
  }
}

// ─── Banana bunch (three fingers joined at a crown) ────────────────────────
function buildBanana(b: MeshBuilder, r: Ripeness): void {
  const body = r === "ripe" ? rgb(0.98, 0.84, 0.22) : r === "unripe" ? rgb(0.42, 0.68, 0.18) : rgb(0.40, 0.27, 0.11)
  const tipCol = r === "unripe" ? rgb(0.25, 0.40, 0.12) : rgb(0.20, 0.14, 0.07)
  const neckCol = r === "ripe" ? rgb(0.60, 0.66, 0.22) : r === "unripe" ? rgb(0.35, 0.58, 0.16) : rgb(0.30, 0.20, 0.08)
  const N = 16
  const R = 15
  const crown = new vec3(0, 2.2, -10.2)
  const fingers: [number, number, number][] = [[-2.7, -0.16, 0], [0, 0, 1.4], [2.7, 0.16, 0]]   // x, yaw, lift
  fingers.forEach(([fx, yaw, lift], fi) => {
    const rot = quat.angleAxis(yaw, vec3.up())
    const pts: vec3[] = []
    const radii: number[] = []
    for (let i = 0; i <= N; i++) {
      const t = i / N
      const a = -0.66 + 1.32 * t
      const local = new vec3(0, R * (1 - Math.cos(a)) - 1.6 + lift, R * Math.sin(a))
      pts.push(rot.multiplyVec3(local).add(new vec3(fx, 0, 0)))
      radii.push(Math.max(0.3, 1.75 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.05)), 0.45)))
    }
    addTube(b, pts, radii, (t, n) => {
      if (t > 0.94) return tipCol
      let c = mix(neckCol, body, Math.min(1, t * 6))
      if (r === "ripe") {
        const fleck = noise3(t * 30 + fi * 7, n.x * 4, n.y * 4)
        if (fleck > 0.8) c = mix(c, rgb(0.45, 0.30, 0.10), 0.6)
      } else if (r === "rotten") {
        const patch = noise3(t * 9 + fi * 3, n.x * 2.5, n.y * 2.5)
        c = patch > 0.05 ? mix(c, DARK_ROT, Math.min(1, (patch - 0.05) * 2.2)) : c
      }
      // faint ridges along the length
      return mix(c, rgb(c.x * 0.8, c.y * 0.8, c.z * 0.8), 0.5 + 0.5 * Math.cos(Math.atan2(n.y, n.x) * 5) > 0.92 ? 0.5 : 0)
    })
    addCapsule(b, pts[0], crown, 0.55, neckCol, 6, 8)
  })
  addCapsule(b, crown, crown.add(new vec3(0, 1.4, -1.8)), 0.8, r === "rotten" ? DARK_ROT : rgb(0.30, 0.28, 0.12), 6, 8)
}

// ─── Papaya (pear-shaped, long axis along Z, stem at -Z) ───────────────────
function buildPapaya(b: MeshBuilder, r: Ripeness): void {
  const radii = new vec3(5.6, 5.2, 9.6)
  const colorFn = (n: vec3): vec4 => {
    const stemEnd = Math.max(0, -n.z - 0.15)
    const stripe = Math.sin(phi(new vec3(n.x, n.z, n.y)) * 6) > 0.8 ? 1 : 0
    if (r === "ripe") {
      let c = mix(rgb(0.99, 0.63, 0.12), rgb(0.98, 0.78, 0.22), 0.5 + 0.5 * noise3(n.x * 2, n.y * 2, n.z * 2))
      c = mix(c, rgb(0.50, 0.62, 0.18), stemEnd * 1.4)
      return mix(c, rgb(0.62, 0.66, 0.20), stripe * 0.35 * (0.5 - n.z * 0.5))
    }
    if (r === "unripe") {
      const c = mix(rgb(0.27, 0.55, 0.16), rgb(0.40, 0.68, 0.22), 0.5 + 0.5 * noise3(n.x * 3, n.y * 3, n.z * 2))
      return mix(c, rgb(0.55, 0.78, 0.30), stripe * 0.45)
    }
    const base = mix(rgb(0.62, 0.38, 0.12), rgb(0.44, 0.28, 0.10), 0.5 + 0.5 * noise3(n.x * 3, n.y * 3, n.z * 3))
    const patch = noise3(n.x * 3.2 + 2, n.y * 3.2, n.z * 2.4)
    let c = patch > 0.1 ? mix(base, DARK_ROT, Math.min(1, (patch - 0.1) * 2)) : base
    if (noise3(n.x * 9, n.y * 9, n.z * 9) > 0.85) c = rgb(0.72, 0.72, 0.62)   // mould flecks
    return c
  }
  const warp = (n: vec3): vec3 => {
    const fat = 1 + 0.18 * n.z           // blossom end (+Z) fatter
    const wob = r === "rotten" ? 1 + 0.06 * noise3(n.x * 4, n.y * 4, n.z * 4) : 1
    const y = r === "rotten" && n.y > 0 ? n.y * 0.9 : n.y
    return new vec3(n.x * fat * wob, y * fat * wob, n.z * wob)
  }
  addEllipsoid(b, vec3.zero(), radii, rgb(0.9, 0.6, 0.1), {colorFn, warp, rings: 18, segs: 24})
  addCapsule(b, new vec3(0, 0.2, -9.2), new vec3(0, 0.8, -10.8), 0.75, r === "rotten" ? DARK_ROT : rgb(0.35, 0.45, 0.15), 6, 8)
}

export function buildFruit(parent: SceneObject, name: string, kind: FruitKind, r: Ripeness): SceneObject {
  return meshObject(parent, name, (b) => {
    if (kind === "apple") buildApple(b, r)
    else if (kind === "banana") buildBanana(b, r)
    else buildPapaya(b, r)
  })
}
