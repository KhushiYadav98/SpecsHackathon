---
status: approved
---

# Design brief: Ripeness Reader (default name)

<!-- Filled in by plan-lens from the learner's interview. Use the learner's words. Mark any value they didn't choose as (default). -->

## The one spatial moment
A partially color blind shopper (Deuteranopia / Protanopia) holds a tomato in their left hand, pinches with their right hand, and a bright white label appears just to the right of the tomato telling them what it is and whether it's ripe, unripe, or rotten: no need to tell red from green.

## Why it belongs on glasses
- Uses: shares your view, draws in the world, leaves your body free
- Why it's better than the phone or laptop version: the user's hands are busy picking up and holding produce; on a phone they'd need a free hand to hold up a camera. On glasses the answer appears right next to the fruit they're already looking at.

## Product or overlay
- Type: overlay: it responds to a real fruit or vegetable in the user's hand.
- What the real version would sense: the fruit/vegetable held in the hand, its type, and its ripeness from its color.
- Stand-in for the preview: object detection can't run in the preview, so the Lens fakes it with predefined data and 3D models. A virtual table holds three 3D tomatoes, each with hard-coded data:
  - Green tomato → unripe
  - Red tomato → ripe
  - Brown tomato → rotten
  "Scanning" a held tomato just looks up that tomato's predefined result.

## Where things live
- Where the user is looking during the main task: at the tomato held in the left hand, lifted a little above the table, with the label beside it.
- Table: on the floor in front of the user at start, about 110 cm away (default), standard table height about 75 cm (default), top about 100 × 60 cm (default).
- Three tomatoes: in a row on the tabletop, about 7 cm across each (default), about 20 cm apart (default). Each has a fixed "home" spot on the table.
- Left hand (virtual, keyboard-controlled): a visible 3D left hand that starts above the left side of the table, about 20 cm above the tabletop (default).
- Right hand: the standard hand driven by the mouse in the preview.
- Result label: overlaid to the right of the held tomato and a bit nearer to the user so it's readable: about 12 cm right of the tomato and 8 cm closer to the user (default). It follows the tomato while it's held (default). Text height about 2.5 cm (default).
- Label style: bright white text so it's visible for color blind users. Ripeness is carried by the words, never by red/green color. No dark backing panel (dark renders as transparent on the glasses).

## Hands and input
- Left hand (keyboard, custom): moves with the arrow keys and I/K:
  - Up / Down arrow: move the hand up / down
  - Left / Right arrow: move the hand left / right (default)
  - I / K: move the hand forward / back (default)
  - Movement speed about 30 cm per second while a key is held (default)
- G key: grabs the tomato nearest to the left hand (within about 15 cm, default), and it moves with the hand. Pressing G again releases it, and the tomato goes back to its original spot on the table.
- Right hand (mouse): a left click is a pinch.
  - Pinch while the left hand holds a tomato → starts the scan.
  - Pinch again while the label is showing → hides the label.
  - Pinch while the left hand is empty → shows a short hint "Hold a tomato to scan" (default).
- The preview's own WASD walking stays as is, so the user can still move around the scene.
- Voice: none.

## When things show
- "Scanning…" text: shows right after the scan pinch, in the label's position, for about 1 second (default), then is replaced by the result.
- Result label: shows after scanning; hides when the user pinches again. Also hides if the tomato is released with G (default).
- Label content:
  - Line 1: the fruit type, "Tomato"
  - Line 2, by tomato:
    - Red: "Ripe! Good to eat!"
    - Green: "Unripe! Not good enough to buy"
    - Brown: "Rotten!"
- "Hold a tomato to scan" hint: shows for about 2 seconds after an empty-hand pinch (default).
- If something needs attention out of view: none.

## Done criteria
Each one can be checked in Lens Studio's preview.
1. I can move around the scene with WASD and see the table with three tomatoes (green, red, brown).
2. I can move the left hand with the arrow keys (including up/down) and I/K, and pressing G picks up the tomato nearest to the left hand.
3. With a tomato in the left hand, a left-click pinch with the right hand shows a short "Scanning…" message, then a white label to the right of the tomato with the correct details: "Tomato" plus "Ripe! Good to eat!" (red), "Unripe! Not good enough to buy" (green), or "Rotten!" (brown).
4. Pinching again makes the label go away.
5. Pressing G again releases the tomato, and it goes back to its original place on the table.

## Out of scope
- Real object detection or camera vision (faked with predefined data).
- Fruits and vegetables other than the three tomatoes.
- Suggesting other, better produce nearby. On standby for a later iteration.
- Any people tracking or recording.

## Risks and open questions
- **The keyboard-driven left hand is a custom, preview-only control, and the learner kept it on purpose** because two-handed use matters to them. Real glasses have no keyboard, so on a device the left hand would be the user's real hand holding a real fruit. Lens scripts expose a key-press event, but it is unproven in the SPECS preview. This is the riskiest part of the build; get it working first.
- The preview already uses keys for its camera (WASD, Q/E, and possibly arrow keys). CLAD should check that the left-hand keys (arrows, I/K, G) don't also move the preview camera, and report any conflict instead of silently remapping.
- LEAF can't press keyboard keys the way it presses buttons and pinches. Criteria 2 and 5 may need a test hook (e.g. calling the grab/release and move functions directly) or a manual check.
- The scan pinch is a free pinch (not on a button). It must come from the mouse-driven right hand and must not be swallowed by other interactables.
- Feel unproven: real recognition accuracy, judging ripeness from real color under store lighting, and real hand tracking while holding produce.

## Build notes for CLAD
- Build for SPECS so it runs and can be demonstrated in Lens Studio's preview. No SPECS device is available.
- Use Spectacles Interaction Kit (SIK) and UI Kit for all interactions, so they work with the mouse in Interactive Preview and with LEAF.
- Build any stand-in exactly as described above, and keep it obvious in the scene.
- Use real-world scale in centimeters. Keep content inside the user's view during the main task.
- The display is additive: black renders as transparent. Don't rely on black or very dark content to be seen; keep text light and readable from where the user stands.
- Get the basic flow working first, then add detail.
- Write LEAF scenarios for each done criterion, run them in preview, and report which pass. Say which criteria have no test.
- Don't record, identify, or follow people.

## After the build: judge it
This part is for you, after CLAD finishes.

1. **Does it work?** Ask your agent which LEAF tests passed and which done criteria have no test.
2. **Walk around it.** Open the preview in Interactive Preview. Use WASD to move, Q and E to go down and up, and right-drag (or hold Shift) to look around. Clicking acts as a pinch. Stand where a user would and look at the task.
3. **Ask the three questions.**
   - Does it use what I'm looking at?
   - Does it put something in my space, where it belongs?
   - Does it free my hands or let me keep my eyes up?
   - Would it be just as good on a phone? If so, what would make it need the glasses?
4. **Check comfort.**
   - Everything I need is in view while I do the task. Nothing sits at the edges, behind me, or stuck to my face.
   - Every control is within reach of someone standing there.
   - Text reads easily from where I stand. No dark UI disappearing.
   - Things show when needed and get out of the way.
5. **Label what you know.** Write "logic proven" next to anything the tests and preview show working, and "feel unproven" next to anything only real glasses could tell you (comfort over time, real hand tracking, real recognition).
6. **Fix with design notes, not code.** Tell your agent what to change in design terms, for example: "Move the step card 15 cm lower and next to the pan. Make the Next button twice as big. Re-run the tests." If a fix takes under a minute, like nudging a panel, do it yourself in the scene.
7. **Submit.** Record a video under 3 minutes of your Lens in the preview, public on YouTube. Make your repo public with your Lens Studio project and this `devpost/` folder. Details are on the hackathon site: https://learn-specs.devpost.com/resources
