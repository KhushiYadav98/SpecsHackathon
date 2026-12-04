// RipenessReaderSelfTest.ts — TEMPORARY in-Lens logic test (not LEAF).
// LEAF could not be installed (Lens Studio offline). This drives the same
// public hooks a LEAF scenario would (moveHand / pressG / pinch / getState)
// and prints "[RRTEST] <criterion> PASS|FAIL ..." lines, then "RRTEST_DONE".
// Keyboard keys and real WASD walking cannot be injected from script; those
// parts stay manual checks.

import {RipenessReader} from "./RipenessReader"

type Step = {wait?: number; run?: () => void}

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
    const line = `[RRTEST] ${name} ${ok ? "PASS" : "FAIL"} ${detail}`
    this.results.push(`${name}:${ok ? "PASS" : "FAIL"}`)
    print(line)
  }

  private moveGripTo(target: number[], lift = 0): void {
    const g = this.rr().getState().grip
    this.rr().moveHand(target[0] - g[0], target[1] + lift - g[1], target[2] - g[2])
  }

  private tomato(id: string): any {
    return this.rr().getState().tomatoes.find((t: any) => t.id === id)
  }

  private dist(a: number[], b: number[]): number {
    return Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2)
  }

  private scanCase(id: string, expected: string): Step[] {
    return [
      {run: () => {
        this.moveGripTo(this.tomato(id).home, 4)
        this.rr().pressG()
        const s = this.rr().getState()
        this.check(`C2-grab-${id}`, s.held === id, `held=${s.held}`)
        this.rr().moveHand(0, 25, 0)  // lift it above the table
        const t = this.tomato(id)
        this.check(`C2-follows-${id}`, this.dist(t.pos, this.rr().getState().grip) < 0.01 && !t.atHome,
          `tomatoPos=${t.pos.map((v: number) => v.toFixed(1))}`)
        this.rr().pinch("selftest")
        const s2 = this.rr().getState()
        this.check(`C3-scanning-${id}`, s2.labelMode === "scanning" && s2.line1 === "Scanning…" && s2.labelVisible,
          `mode=${s2.labelMode} line1="${s2.line1}"`)
      }},
      {wait: 0.5, run: () => {
        const s = this.rr().getState()
        this.check(`C3-still-scanning-at-0.5s-${id}`, s.labelMode === "scanning", `mode=${s.labelMode}`)
      }},
      {wait: 0.7, run: () => {
        const s = this.rr().getState()
        const t = this.tomato(id)
        const off = [s.label[0] - t.pos[0], s.label[1] - t.pos[1], s.label[2] - t.pos[2]]
        this.check(`C3-result-${id}`, s.labelMode === "result" && s.line1 === "Tomato" && s.line2 === expected,
          `"${s.line1} | ${s.line2}"`)
        this.check(`C3-placement-${id}`, Math.abs(off[0] - 12) < 0.5 && Math.abs(off[1]) < 0.5 && Math.abs(off[2] - 8) < 0.5,
          `labelOffset=${off.map((v) => v.toFixed(1))}`)
        this.rr().moveHand(5, 3, 0)
        const s2 = this.rr().getState()
        const t2 = this.tomato(id)
        this.check(`C3-label-follows-${id}`, Math.abs(s2.label[0] - t2.pos[0] - 12) < 0.5,
          `afterMove dx=${(s2.label[0] - t2.pos[0]).toFixed(1)}`)
      }},
      {wait: 0.1, run: () => {
        this.rr().pinch("selftest")
        const s = this.rr().getState()
        this.check(`C4-hide-${id}`, s.labelMode === "hidden" && !s.labelVisible, `mode=${s.labelMode}`)
      }},
      {wait: 0.3, run: () => {
        this.rr().pressG()
        const s = this.rr().getState()
        const t = this.tomato(id)
        this.check(`C5-release-${id}`, s.held === null && t.atHome, `held=${s.held} atHome=${t.atHome}`)
      }},
      {wait: 0.2},
    ]
  }

  private plan(): void {
    const S = this.steps
    S.push({wait: 0.5, run: () => {
      const s = this.rr().getState()
      const ids = s.tomatoes.map((t: any) => t.id).join(",")
      const onTable = s.tomatoes.every((t: any) => t.atHome && t.visible && t.pos[1] > s.tableTopY && t.pos[1] < s.tableTopY + 7)
      const xs = s.tomatoes.map((t: any) => t.pos[0])
      this.check("C1-table-and-3-tomatoes", ids === "green,red,brown" && onTable && Math.abs(xs[1] - xs[0] - 20) < 0.01,
        `ids=${ids} onTable=${onTable}`)
      // C2 hand movement (arrow/I/K mapping calls moveHand)
      const h0 = s.hand
      this.rr().moveHand(0, 10, 0)
      this.rr().moveHand(-5, 0, 0)
      this.rr().moveHand(0, 0, -6)
      const h1 = this.rr().getState().hand
      this.check("C2-hand-moves", Math.abs(h1[0] - h0[0] + 5) < 0.01 && Math.abs(h1[1] - h0[1] - 10) < 0.01 && Math.abs(h1[2] - h0[2] + 6) < 0.01,
        `delta=${[h1[0] - h0[0], h1[1] - h0[1], h1[2] - h0[2]].map((v) => v.toFixed(1))}`)
      this.rr().moveHand(5, -10, 6)
      // G far from every tomato grabs nothing
      this.rr().moveHand(0, 40, 0)
      this.rr().pressG()
      this.check("C2-no-grab-when-far", this.rr().getState().held === null, `held=${this.rr().getState().held}`)
      this.rr().moveHand(0, -40, 0)
      // Empty-hand pinch shows the hint for ~2 s
      this.rr().pinch("selftest")
      const h = this.rr().getState()
      this.check("hint-shown", h.labelMode === "hint" && h.line1 === "Hold a tomato to scan", `line1="${h.line1}"`)
    }})
    S.push({wait: 2.2, run: () => {
      const s = this.rr().getState()
      this.check("hint-hides-after-2s", s.labelMode === "hidden", `mode=${s.labelMode}`)
      // Nearest-tomato choice: grip between green and red but closer to red
      const r = this.tomato("red").home
      this.moveGripTo([r[0] - 6, r[1], r[2]], 3)
      this.rr().pressG()
      this.check("C2-picks-nearest", this.rr().getState().held === "red", `held=${this.rr().getState().held}`)
      this.rr().pressG()
    }})
    S.push({wait: 0.1})
    S.push(...this.scanCase("red", "Ripe! Good to eat!"))
    S.push(...this.scanCase("green", "Unripe! Not good enough to buy"))
    S.push(...this.scanCase("brown", "Rotten!"))
    // Release while label showing hides it
    S.push({run: () => {
      this.moveGripTo(this.tomato("red").home, 4)
      this.rr().pressG()
      this.rr().pinch("selftest")
    }})
    S.push({wait: 1.2, run: () => {
      this.rr().pressG()
      const s = this.rr().getState()
      this.check("C5-release-hides-label", s.labelMode === "hidden" && this.tomato("red").atHome, `mode=${s.labelMode}`)
    }})
    S.push({run: () => {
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
