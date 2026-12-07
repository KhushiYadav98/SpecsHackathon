// RipenessReaderSelfTest.ts — TEMPORARY in-Lens logic test (not LEAF).
// LEAF could not be installed (Lens Studio offline). This drives the same
// public hooks a LEAF scenario would (aimAt / pressG / pinch / getState) and
// prints "[RRTEST] <criterion> PASS|FAIL ..." lines, then "RRTEST_DONE".
// Real key presses, mouse clicks and camera walking cannot be injected from
// script; those stay manual checks.

import {RipenessReader} from "./RipenessReader"

type Step = {wait?: number; run?: () => void}

const EXPECT: Record<string, [string, string]> = {
  apple_ripe: ["Apple", "Ripe! Good to eat!"],
  apple_unripe: ["Apple", "Unripe! Not good enough to buy"],
  apple_rotten: ["Apple", "Rotten!"],
  banana_ripe: ["Banana", "Ripe! Good to eat!"],
  banana_unripe: ["Banana", "Unripe! Not good enough to buy"],
  banana_rotten: ["Banana", "Rotten!"],
  papaya_ripe: ["Papaya", "Ripe! Good to eat!"],
  papaya_unripe: ["Papaya", "Unripe! Not good enough to buy"],
  papaya_rotten: ["Papaya", "Rotten!"],
}

@component
export class RipenessReaderSelfTest extends BaseScriptComponent {
  private steps: Step[] = []
  private i = 0
  private timer = 0
  private results: string[] = []

  onAwake(): void {
    this.createEvent("OnStartEvent").bind(() => this.plan())
    this.createEvent("UpdateEvent").bind(() => this.tick())
  }

  private rr(): RipenessReader {
    return RipenessReader.instance!
  }

  private check(name: string, ok: boolean, detail: string): void {
    this.results.push(`${name}:${ok ? "PASS" : "FAIL"}`)
    print(`[RRTEST] ${name} ${ok ? "PASS" : "FAIL"} ${detail}`)
  }

  private fruit(id: string): any {
    return this.rr().getState().fruits.find((f: any) => f.id === id)
  }

  private dist(a: number[], b: number[]): number {
    return Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2)
  }

  private scanCase(id: string): Step[] {
    return [
      {run: () => {
        this.rr().aimAt(id)
        const s = this.rr().getState()
        this.check(`ray-highlights-${id}`, s.hovered === id && s.highlightVisible, `hovered=${s.hovered}`)
        this.rr().pressG()
        const s2 = this.rr().getState()
        this.check(`G-grabs-${id}`, s2.held === id && !s2.highlightVisible, `held=${s2.held}`)
      }},
      {wait: 0.45, run: () => {
        const s = this.rr().getState()
        const f = this.fruit(id)
        this.check(`in-left-hand-${id}`, s.flying === 0 && this.dist(f.pos, s.holdPoint) < 0.5 && !f.atHome,
          `d=${this.dist(f.pos, s.holdPoint).toFixed(2)}`)
        this.check(`left-hand-grab-pose-${id}`, s.leftPose === 1, `pose=${s.leftPose}`)
        this.check(`crosshair-hidden-while-holding-${id}`, !s.crosshairVisible, `visible=${s.crosshairVisible}`)
        this.rr().pinch("selftest")
        const s2 = this.rr().getState()
        this.check(`scanning-${id}`, s2.labelMode === "scanning" && s2.line1 === "Scanning…" && s2.labelVisible, `line1="${s2.line1}"`)
      }},
      {wait: 0.5, run: () => {
        const s = this.rr().getState()
        this.check(`still-scanning-0.5s-${id}`, s.labelMode === "scanning", "")
        this.check(`ripples-while-scanning-${id}`, s.ripples > 0, `ripples=${s.ripples}`)
      }},
      {wait: 0.65, run: () => {
        const s = this.rr().getState()
        // Result is the matching image card (e.g. apple_unripe → AppleUnripe.png), no text.
        const want = id.split("_").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join("")
        this.check(`result-card-${id}`, s.labelMode === "result" && s.cardVisible && s.cardImage === want && s.line1 === "" && s.line2 === "",
          `card=${s.cardImage} visible=${s.cardVisible}`)
        // Label 12 cm right of the fruit and 8 cm nearer the user (camera space).
        const f = this.fruit(id)
        const off = (s.camRotInv as quat).multiplyVec3(new vec3(s.label[0] - f.pos[0], s.label[1] - f.pos[1], s.label[2] - f.pos[2]))
        this.check(`placement-${id}`, Math.abs(off.x - 12) < 0.5 && Math.abs(off.y) < 0.5 && Math.abs(off.z - 8) < 0.5,
          `camOffset=(${off.x.toFixed(1)}, ${off.y.toFixed(1)}, ${off.z.toFixed(1)})`)
        this.rr().pinch("selftest")
        const s2 = this.rr().getState()
        this.check(`pinch-hides-${id}`, s2.labelMode === "hidden" && !s2.labelVisible && !s2.cardVisible, `mode=${s2.labelMode}`)
      }},
      {wait: 0.2, run: () => {
        this.rr().pressG()
        this.check(`G-releases-${id}`, this.rr().getState().held === null, "")
      }},
      {wait: 1.7, run: () => {
        const f = this.fruit(id)
        this.check(`back-in-crate-${id}`, f.atHome, `pos=${f.pos.map((v: number) => v.toFixed(1))}`)
        const lp = this.rr().getState().leftPose
        this.check(`left-hand-rest-pose-after-${id}`, lp === 0, `pose=${lp}`)
        const cv = this.rr().getState().crosshairVisible
        this.check(`crosshair-back-after-${id}`, cv, `visible=${cv}`)
        const rp = this.rr().getState().ripples
        this.check(`ripples-gone-after-${id}`, rp === 0, `ripples=${rp}`)
      }},
    ]
  }

  private plan(): void {
    const S = this.steps
    S.push({wait: 0.5, run: () => {
      const s = this.rr().getState()
      const kinds = ["apple", "banana", "papaya"]
      const ok = kinds.every((k) => {
        const rs = s.fruits.filter((f: any) => f.kind === k).map((f: any) => f.ripeness).sort().join(",")
        return rs === "ripe,rotten,unripe"
      })
      const inCrates = s.fruits.every((f: any) => f.atHome && f.visible && f.pos[1] > s.crateRestY)
      this.check("left-hand-starts-at-rest", s.leftPose === 0, `pose=${s.leftPose}`)
      this.check("scene-3-crates-x-3-ripeness", s.fruits.length === 9 && ok && inCrates, `fruits=${s.fruits.length} inCrates=${inCrates}`)
      // Ray at nothing: no highlight, G grabs nothing.
      this.rr().aimAt("sky")
      const s2 = this.rr().getState()
      this.check("no-highlight-when-aiming-away", s2.hovered === null && !s2.highlightVisible, `hovered=${s2.hovered}`)
      this.rr().pressG()
      this.check("G-grabs-nothing-when-aiming-away", this.rr().getState().held === null, "")
      // Empty-hand pinch shows the hint.
      this.rr().pinch("selftest")
      const h = this.rr().getState()
      this.check("hint-shown", h.labelMode === "hint" && h.line1 === "Hold a fruit to scan", `line1="${h.line1}"`)
    }})
    S.push({wait: 0.3, run: () => {
      const rp = this.rr().getState().ripples
      this.check("no-ripples-without-scan", rp === 0, `ripples=${rp}`)
    }})
    S.push({wait: 1.9, run: () => {
      this.check("hint-hides-after-2s", this.rr().getState().labelMode === "hidden", "")
    }})
    for (const id of Object.keys(EXPECT)) S.push(...this.scanCase(id))
    // Releasing while the result shows hides the label.
    S.push({run: () => {
      this.rr().aimAt("banana_ripe")
      this.rr().pressG()
    }})
    S.push({wait: 0.4, run: () => this.rr().pinch("selftest")})
    S.push({wait: 1.2, run: () => {
      const before = this.rr().getState().labelMode
      this.rr().pressG()
      const s = this.rr().getState()
      this.check("release-hides-label", before === "result" && s.labelMode === "hidden" && s.held === null, `before=${before} after=${s.labelMode}`)
    }})
    // Colour-vision menu: clicks go through the same screen hit-test as the mouse.
    S.push({wait: 0.3, run: () => {
      const s0 = this.rr().getState()
      this.check("vision-menu-starts-closed", !s0.visionOpen && s0.visionMode === "normal" && !s0.visionFilter, `open=${s0.visionOpen}`)
      const bp = this.rr().menuPoint("button")
      const used = bp !== null && this.rr().tapScreen(bp)
      const s = this.rr().getState()
      this.check("vision-button-opens-menu", used && s.visionOpen, `used=${used} open=${s.visionOpen}`)
    }})
    for (const mode of ["protanopia", "deuteranopia", "tritanopia", "achromatopsia", "normal"]) {
      S.push({wait: 0.2, run: () => {
        const tp = this.rr().menuPoint(mode)
        const used = tp !== null && this.rr().tapScreen(tp)
        const s = this.rr().getState()
        this.check(`vision-select-${mode}`, used && s.visionMode === mode && s.visionFilter === (mode !== "normal"),
          `mode=${s.visionMode} filter=${s.visionFilter}`)
      }})
    }
    S.push({wait: 0.2, run: () => {
      const bp = this.rr().menuPoint("button")
      if (bp) this.rr().tapScreen(bp)
      const s = this.rr().getState()
      const tp = this.rr().menuPoint("protanopia")
      this.check("vision-button-closes-menu", !s.visionOpen && tp === null, `open=${s.visionOpen}`)
      // A click away from the UI is not consumed (it stays a normal pinch).
      const away = this.rr().tapScreen(new vec2(0.5, 0.6))
      this.check("vision-click-elsewhere-not-consumed", !away, `used=${away}`)
    }})
    S.push({wait: 0.5, run: () => {
      this.rr().aimAt(null)
      const fails = this.results.filter((r) => r.endsWith("FAIL")).length
      print(`[RRTEST] RRTEST_DONE total=${this.results.length} fail=${fails}`)
    }})
  }

  private tick(): void {
    if (!RipenessReader.instance || this.i >= this.steps.length) return
    this.timer += getDeltaTime()
    const st = this.steps[this.i]
    if (this.timer < (st.wait ?? 0)) return
    this.timer = 0
    this.i++
    try {
      st.run?.()
    } catch (e) {
      print(`[RRTEST] ERROR step ${this.i}: ${e}`)
    }
  }
}
