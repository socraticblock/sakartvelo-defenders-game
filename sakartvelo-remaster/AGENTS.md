# AGENTS.md — Sakartvelo Defenders remaster engineering rules

These are standing project rules for anyone — human or agent — working in this repository. They are
not a request to start work. The founder's specific, approved task defines the work; this file defines
the standard it has to meet. Read it before your first edit.

Adapted from the engineering contract of `socraticblock/FORNWARD`, which is the reference
implementation for this port. Where FORNWARD's rules are quoted below they are quoted as the standard
this project holds itself to, not as a claim that this project has already met it.

## 0. What this repository is

**One game. One codebase. One rendering engine. One progression system. One save system.**

- `game.html` is the game. There is no second development target, no parallel renderer, and no
  compatibility shim for a build that no longer exists.
- The renderer is **native WebGL2 driven by GLSL shaders we author**. Nothing painted is shipped.
  There is no 3D asset pipeline, no model file format, and no image texture carrying a character,
  tower or prop.
- **There is no build step and no runtime dependency.** `game.html` loads plain `<script>` tags.
  No bundler, no framework, no engine library. A dependency introduced to solve a problem that
  geometry and a shader can solve is a defect.
- **The game has no players yet.** Historical implementations, retired rulesets and old save schemas
  live in Git history, not in active software.
- **Exactly one level is live.** Anything else in the content plan is not playable and must not be
  reachable from the shipped entry path.
- **Portrait-first.** Actual portrait-phone play is authoritative. The predecessor project blocked
  portrait viewports deliberately; that decision is reversed here and must not be reinstated.
- `dist/` does not exist. Nothing in this repository is generated output.
- "We are building the foundation of a new game, not maintaining an established live service."

If a task asks you to restore backward compatibility, migrate an old save, keep two rulesets alive,
or reintroduce a rendering library, stop: that contradicts the foundation. Say so and ask.

## 1. Repository map

| Path | What lives there |
| --- | --- |
| `game.html`, `js/main.js` | application boot, dependency order, capability refusal, screen attachment |
| `js/` | the game and its systems: engine, simulation, state, UI, 3D |
| `js/3d/` | geometry builders, GLSL programs, the WebGL2 presentation and its lifecycle |
| `docs/` | current engineering docs, approved specs and production standards only |
| `docs/INDEX.md` | which document owns which fact |
| `tools/` | the gate (`tools/verify.js`), the documentation instrument, servers, tests |

## 2. Commands

```sh
node tools/verify.js                        # the gate
node tools/docs-check.js                    # documentation links and structure
node tools/serve.js 8123                    # local server for browser review
node tools/verify.js --browser              # gate with browser suites (required for green)
SAKARTVELO_BROWSER_REQUIRED=1 node tools/verify.js   # equivalent
```

Both halves of the gate must be green: `node tools/docs-check.js` and `node tools/verify.js` with
**zero skips**. Browser suites are requested with `--browser` or `SAKARTVELO_BROWSER_REQUIRED=1`;
without a browser they **fail rather than quietly skip**. A machine with no browser is a red build,
not a green one.

## 3. Evidence contract

Report only established evidence, each at the level it actually reached:

**E0** unverified · **E1** static inspection · **E2** focused execution · **E3** integrated
execution · **E4** target environment · **E5** operational.

- A green suite is evidence about the checks that ran, not proof they encode the right requirement.
- An injection is evidence only if a witness shows the fault was **reached**.
- Where failure produces no error signal, check the arithmetic: declared against delivered, expected
  against counted. A shortfall that exits 0 is the case you will otherwise report as clean.
- **Never weaken, skip or delete a check to reach green.** If a check tests a rule that no longer
  exists, retire it and record what it proved and what replaced it. If it tests shipped behaviour
  and fails, fix the code.
- **Regenerating an expectation is not evidence.** A generator that re-derives the thing it verifies
  must refuse when the old evidence is gone rather than invent a replacement.
- Tests should detect defects, not be engineered to confirm a preferred narrative. An automated
  report must never describe simulated play as a real player outcome.
- A regex over our own source is a **lint**, not evidence that a user can reach a control. Label it
  as such.
- State what you did not verify and why. "Unverified — needs a browser" is a complete answer; a
  confident guess is not.

## 4. The four commitments

1. **Identify the invariant** before the first write — especially the part that must stay true when
   something fails.
2. **Challenge it executably** — a test that violates the invariant, or an injected fault.
3. **Follow the failure to its boundary** — assert the observable outcome (the export, the decision,
   the shipped artifact), not the internal helper that is convenient to test.
4. **Report only established evidence**, at the level it reached.

## 5. Architecture first

- Inspect the existing implementation, tests and conventions before editing. Extend the system at
  the seam that already owns the concern; do not bolt on a parallel mechanism.
- Prefer the simplest sound solution. No speculative abstractions, no second registry, no second
  test framework, no second roadmap.
- Small, localized refactors that clarify a scoped change are welcome. Rewriting a working system
  for elegance is not.
- If the task cannot land cleanly without a significant refactor or a new architectural boundary,
  **stop before implementing it**: state the obstacle, the options, the scope and the risks, and ask.
- **Delete the old path in the same change that replaces it.** Two live implementations of one rule
  is how a codebase stops having a ruleset.
- Search code and history for an existing capability before building a new one, and prove it is
  reachable from the delivered application.

## 6. The read-only presentation boundary

**This is the invariant the whole architecture exists to protect.**

The simulation is authoritative. The renderer observes it and can never change it.

- `js/game.js` owns every rule: grid, path, waves, targeting, damage, gold, lives, rewards,
  progression. It exposes **read-only observations** — a geometry snapshot and a frame snapshot.
- `js/3d/` consumes those snapshots. It **never** decides damage, loot, cooldown, RNG, reward or
  persistence. An effect that changes an outcome is a defect, however pretty.
- Presentation and audio observe committed state and timing. A sound cue plays only after the state
  change succeeded, never on the tap.
- Simulation X/Y maps to render X/Z on the floor; positive render Y is height. Geometry is derived
  from an authoritative `unitsPerMetre`, **never from viewport pixels**.
- Do not mutate a snapshot. Frame-local indices are frame-local.

## 7. UI action reachability — the six-step trace

A control that renders, is bound and passes its unit tests can still be unreachable. Before any UI
action is called done, walk the path and name the gate at every step:

1. **Render** — the control exists in the DOM (or the canvas has a hit region).
2. **Hit test** — it is on top, covered by nothing, has a box, is not `pointer-events: none`.
3. **Admission** — every allowlist, `includes(...)`, `dataset`, disabled or `aria-disabled` gate
   between the event and the handler admits it. Grep for id arrays beside the input listener.
4. **Handler** — bound after the last re-render; `innerHTML = ...` destroys direct bindings.
5. **State** — the change happened and persists.
6. **Feedback** — something visibly changed, or the refusal said why.

An interaction claim needs an interaction test. When an action is blocked by an allowlist, replace
the list with the property that actually distinguishes an actionable element and keep the protection
the list existed for.

Independent agents may build disjoint files in parallel, but the combination is verified by **one**
integration gate — the full suite plus the browser test at the merged tree — run by the integrating
owner, never assumed from each agent's own green report.

## 8. Saves

One store, one key, one document shape. `SAVE_VERSION` in `js/state.js` names it. The policy
document is `docs/SAVE-POLICY.md` and it does not exist until the save system does; do not write a
policy for a system that is not implemented.

- A current-version document loads and is repaired field by field. **Repair is not migration**: a
  structurally wrong current document must never throw and must never cost the player their
  starting state.
- Any other version — older *or* newer — is copied **byte for byte** to a named quarantine key, a
  fresh profile starts, and boot says so in one sentence. Unreadable bytes go to `.corrupt`; an
  explicit reset keeps its predecessor under `.reset`.
- Nothing is silently destroyed and nothing is migrated.
- Keep state transitions atomic where persistence matters: a failed write must not leave successful
  in-memory changes, spent resources or duplicate grants.
- **No save from the predecessor project is ever converted.** There are no players and no
  compatibility target.

## 9. Content and geometry

- Authored content is data with stable IDs, distinct from display names and file paths. Renaming a
  label must not erase a save or a discovery.
- Game rules live separately from geometry and UI wherever real use justifies it. Stable IDs and
  mechanically testable definitions must not depend on how something is drawn.
- Geometry is built from a small set of primitives emitting **ten values per vertex** — position,
  normal, RGB pigment and an explicit **material kind**. Material identity is independent of
  pigment: do not classify metal by its colour.
- Prefer cached component meshes, static architecture, bounded dynamic geometry and measured
  performance. Detail must read at portrait gameplay scale.
- Every effect must communicate an existing mechanic accurately. Any added effect needs a bounded
  lifetime, real event wiring, cleanup and a readable low-quality treatment.
- A visual prop is not automatically solid or interactive. Solid props require authoritative
  collision; interactive props require approved mechanics.
- Historical framing is a content rule, not decoration. Era 0 copy describes **archaeological and
  proto-Colchian inspiration, not documented royal history**. Do not write copy that asserts
  recorded monarchy where the evidence does not support it.

## 10. Prohibited without explicit approval

- A rendering library, engine, framework, bundler or runtime dependency of any kind.
- A second renderer, a Canvas2D fallback production path, or a headless geometry stand-in.
- Model, texture or audio **asset files** for characters, towers, props or terrain.
- A second content authority, a second save shape, or a migration of any kind.
- Reinstating the landscape-only viewport guard.
- A level beyond the one live level, an era, or a campaign map.
- Economy, tokens, wallets, marketplaces, accounts, multiplayer or any server dependency.
- Deployment, a push to `main`, or a merge. Approval of a document is never approval to ship.

## 11. Human design authority

AI agents are developers and critics, not independent product owners. They may identify problems and
propose solutions, but cannot silently resolve undecided policy. Label product uncertainty OPEN
instead of resolving it on the owner's behalf; ask for a ruling rather than choosing.

Balance changes, historical copy and anything a player reads as a claim about the past are
consequential. Never auto-merge them on agent review alone.

## 12. Production laws

1. **Prove before generalizing.** Demonstrate a reusable mechanic with one real tower, enemy or
   effect before inventing a framework for towers, enemies or effects.
2. **Game rules before renderer.** Keep stable IDs and mechanically testable definitions separate
   from geometry, shaders and UI wherever justified by real use.
3. **Additive, reviewable changes.** Stable content IDs, current-document integrity, meaningful
   regression fixtures and scoped changes beat sweeping rewrites.
4. **Minimum viable fidelity.** Spend effort on feel, readability and performance, not unnecessary
   3D asset dependencies.
5. **Change-cost discipline.** A new subsystem must justify future debugging, migration, agent
   handoff, test burden and balance surface.
6. **Honest evidence.** Source review, simulations, browser automation and human playtests answer
   different questions; none substitutes for the others.
7. **One source of truth.** Do not maintain contradictory designs in README, code comments, tasks
   and agent-generated guides. Approved design principles are not automatic authorization for
   implementation.

## 13. Zero-context delivery

A fresh agent must be able to discover the decisions, the source owners, the current priority and
the evidence status from `AGENTS.md` and `docs/INDEX.md` and the documents it routes to — with no
other context. Maintain documents with the code. If a document points at a file that does not
exist, that is a defect in the document, and `tools/docs-check.js` fails the build for it.
