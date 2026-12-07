// Hand.ts — shared builder for the two stand-in hands (HoldHand, PinchHand).
//
// Shapes are described in a hand frame:
//   t = toward the thumb side, d = dorsal (back of the hand), f = toward the fingertips.
// Origin is the middle of the palm's thickness at the wrist line + 2.8 cm (so
// the wrist crease sits at f = -2.8 and the knuckles at f = 3.8).
// Points are mapped into the caller's mesh space through a HandFrame, so the
// same layout serves a left or right hand in any orientation.

import {addEllipsoid, addTube, rgb, shade} from "./MeshKit"

export const SKIN = rgb(0.93, 0.75, 0.62)
const SKIN_PAD = rgb(0.95, 0.79, 0.68)     // palm pads, slightly lighter
const KNUCKLE = rgb(0.92, 0.73, 0.61)      // barely pinker over the knuckles
const NAIL = rgb(0.99, 0.87, 0.83)
export const SLEEVE = rgb(0.17, 0.21, 0.30)
const CUFF = rgb(0.13, 0.16, 0.24)

export interface HandFrame {
  o: vec3   // origin in mesh space
  t: vec3   // unit: thumb side
  d: vec3   // unit: back of the hand
  f: vec3   // unit: toward the fingertips
}

export function hp(F: HandFrame, t: number, d: number, f: number): vec3 {
  return F.o.add(F.t.uniformScale(t)).add(F.d.uniformScale(d)).add(F.f.uniformScale(f))
}

export function hv(F: HandFrame, t: number, d: number, f: number): vec3 {
  return F.t.uniformScale(t).add(F.d.uniformScale(d)).add(F.f.uniformScale(f))
}

/** Rotation whose local z→f and y→d (x is ±t; fine for symmetric shapes). */
function frameRot(F: HandFrame): quat {
  return quat.lookAt(F.f, F.d)
}

/** Capsule whose radius tapers from r0 at `from` to r1 at `to`. */
export function addTaper(b: MeshBuilder, from: vec3, to: vec3, r0: number, r1: number, color: vec4, R = 10, S = 14): void {
  const axisV = to.sub(from)
  const a = axisV.length > 1e-4 ? axisV.normalize() : vec3.up()
  const ref = Math.abs(a.y) < 0.9 ? vec3.up() : vec3.right()
  const u = ref.cross(a).normalize()
  const v = u.cross(a)
  const rings: [number, vec3, number][] = []
  for (let i = 0; i <= R / 2; i++) rings.push([(i / R) * Math.PI, to, r1])
  for (let i = R / 2; i <= R; i++) rings.push([(i / R) * Math.PI, from, r0])
  const base = b.getVerticesCount()
  const data: number[] = []
  const idx: number[] = []
  for (const [th, c, r] of rings) {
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

export interface FingerSpec {
  lens: number[]     // phalanx lengths, root → tip
  radii: number[]    // lens.length + 1 radii, root → tip
  curls: number[]    // flex (radians, toward the palm) applied at the start of each phalanx
}

export const INDEX: FingerSpec = {lens: [3.3, 2.1, 1.7], radii: [0.86, 0.78, 0.7, 0.6], curls: [0, 0, 0]}
export const MIDDLE: FingerSpec = {lens: [3.6, 2.3, 1.8], radii: [0.9, 0.82, 0.72, 0.62], curls: [0, 0, 0]}
export const RING: FingerSpec = {lens: [3.4, 2.2, 1.7], radii: [0.84, 0.76, 0.68, 0.58], curls: [0, 0, 0]}
export const PINKY: FingerSpec = {lens: [2.7, 1.7, 1.4], radii: [0.74, 0.66, 0.6, 0.52], curls: [0, 0, 0]}
export const THUMB: FingerSpec = {lens: [2.8, 2.3, 2.0], radii: [1.15, 1.0, 0.9, 0.74], curls: [0, 0, 0]}

export function withCurls(s: FingerSpec, curls: number[]): FingerSpec {
  return {lens: s.lens, radii: s.radii, curls}
}

/** Where a finger's tip ends up (relative to its root) without building it. */
export function fingerTip(dir: vec3, up: vec3, spec: FingerSpec): vec3 {
  let d = dir.normalize()
  let u = up.sub(d.uniformScale(up.dot(d))).normalize()
  let p = vec3.zero()
  spec.lens.forEach((L, i) => {
    const a = spec.curls[i]
    const nd = d.uniformScale(Math.cos(a)).sub(u.uniformScale(Math.sin(a)))
    u = u.uniformScale(Math.cos(a)).add(d.uniformScale(Math.sin(a)))
    d = nd
    p = p.add(d.uniformScale(L))
  })
  return p
}

/**
 * Finger as a chain of tapered phalanges from `root`, pointing along `dir`,
 * nail side `up`, flexing toward -up. Adds knuckle bumps and a fingernail.
 */
export function addFinger(b: MeshBuilder, root: vec3, dir: vec3, up: vec3, spec: FingerSpec, knuckle = true): void {
  let d = dir.normalize()
  let u = up.sub(d.uniformScale(up.dot(d))).normalize()
  let p = root
  const n = spec.lens.length
  for (let i = 0; i < n; i++) {
    const a = spec.curls[i]
    const nd = d.uniformScale(Math.cos(a)).sub(u.uniformScale(Math.sin(a)))
    u = u.uniformScale(Math.cos(a)).add(d.uniformScale(Math.sin(a)))
    d = nd
    const q = p.add(d.uniformScale(spec.lens[i]))
    const r0 = spec.radii[i]
    const r1 = spec.radii[i + 1]
    addTaper(b, p, q, r0, r1, SKIN, 8, 14)
    // Base knuckle: a low, broad bump on the back of the hand (no bead look).
    if (i === 0 && knuckle) {
      addEllipsoid(b, p.add(u.uniformScale(r0 * 0.08)), new vec3(r0 * 1.0, r0 * 0.92, r0 * 1.1), KNUCKLE,
        {rot: quat.lookAt(d, u), rings: 8, segs: 12, ambient: 0.62})
    }
    if (i === n - 1) {
      // Fingernail on the back of the last phalanx, toward the tip.
      const rn = (r0 + r1) / 2
      const c = p.add(d.uniformScale(spec.lens[i] * 0.58)).add(u.uniformScale(rn * 0.86))
      addEllipsoid(b, c, new vec3(rn * 0.72, rn * 0.26, spec.lens[i] * 0.4), NAIL,
        {rot: quat.lookAt(d, u), rings: 6, segs: 12, ambient: 0.7})
    }
    p = q
  }
}

/** Palm: a rounded slab, wider at the knuckles, with thumb and little-finger pads. */
export function addPalm(b: MeshBuilder, F: HandFrame): void {
  const rot = frameRot(F)
  const sq = (x: number): number => Math.sign(x) * Math.pow(Math.abs(x), 0.72)
  addEllipsoid(b, hp(F, 0.15, 0, 0.55), new vec3(3.75, 1.25, 3.7), SKIN, {
    rot, rings: 16, segs: 24, ambient: 0.62,
    // lookAt maps local x to ±t; the slab is symmetric across t except for the
    // knuckle-end widening, which depends only on f (local z).
    warp: (nn) => {
      const widen = 0.84 + 0.16 * nn.z
      const flatBack = nn.y > 0 ? 0.85 : 1
      return new vec3(sq(nn.x) * widen, sq(nn.y) * flatBack, sq(nn.z))
    },
  })
  // Thenar (thumb) and hypothenar (little-finger) pads on the palm side.
  addEllipsoid(b, hp(F, 2.2, -0.55, -0.7), new vec3(1.55, 1.05, 2.5), SKIN_PAD, {rot, rings: 10, segs: 14, ambient: 0.62})
  addEllipsoid(b, hp(F, -2.5, -0.45, -0.4), new vec3(1.15, 0.9, 2.4), SKIN_PAD, {rot, rings: 10, segs: 14, ambient: 0.62})
  // Pad across the base of the fingers.
  addEllipsoid(b, hp(F, 0.1, -0.42, 3.0), new vec3(3.3, 0.8, 1.0), SKIN, {rot, rings: 8, segs: 16, ambient: 0.62})
}

/** Wrist, forearm and a sleeve with a cuff, from the wrist crease back to `elbowDir`. */
export function addArm(b: MeshBuilder, F: HandFrame, end: vec3, sleeveStart: number): void {
  const wrist = hp(F, 0.1, 0, -2.6)
  const dir = end.sub(wrist).normalize()
  // Wrist: flatter than wide.
  addEllipsoid(b, hp(F, 0.1, 0.05, -3.1), new vec3(2.5, 1.5, 1.9), SKIN, {rot: frameRot(F), rings: 10, segs: 16, ambient: 0.62})
  const pts: vec3[] = []
  const radii: number[] = []
  const N = 8
  for (let i = 0; i <= N; i++) {
    const k = i / N
    pts.push(vec3.lerp(wrist, end, k))
    radii.push(2.2 + 0.8 * Math.pow(k, 0.8))
  }
  addTube(b, pts, radii, () => SKIN, 16)
  const s0 = wrist.add(dir.uniformScale(sleeveStart))
  const len = end.sub(wrist).length
  addTaper(b, s0, end.add(dir.uniformScale(len * 0.6)), 3.4, 3.8, SLEEVE, 10, 18)
  // Rolled cuff.
  addTaper(b, s0.add(dir.uniformScale(-0.3)), s0.add(dir.uniformScale(1.6)), 3.65, 3.65, CUFF, 8, 18)
}
