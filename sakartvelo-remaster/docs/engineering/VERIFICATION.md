# Verification — what the gate checks, and what green means

The gate is `node tools/verify.js`. This document states what it checks, what it deliberately does
not check, and what a green run is and is not evidence of.

Rules: [`../../AGENTS.md`](../../AGENTS.md) §2–§4. Documentation map: [`../INDEX.md`](../INDEX.md).

## The two halves

| Command | What it is |
| --- | --- |
| `node tools/docs-check.js` | The documentation instrument. Fails on an unrouted document, a dead link, or a document that points at a file that does not exist. |
| `node tools/verify.js` | The gate. Runs every check below and reports a count of checks, failures and **skips**. |

**Both must be green, with zero skips.** A skip is not a pass: it is a check that did not run, and
the predecessor project's CI is the reason this rule exists — it ran `npm run lint` and `npm test`,
neither of which existed as scripts, and swallowed both with `|| echo`. Its pipeline's real contract
was "it bundles". This gate must never degrade into that.

## Browser suites

Browser suites are requested with **either** `node tools/verify.js --browser` **or**
`SAKARTVELO_BROWSER_REQUIRED=1`. The flag exists so the requirement is usable on a shell that
cannot set an inline environment variable.

- When requested, a missing or unlaunchable browser is a **failure**.
- When not requested, browser suites are reported as **skips** — and skips make the run **red**,
  not green.

A machine with no browser is a red build. That is the intended behaviour, not an inconvenience to be
worked around.

## What the gate checks today

Every check below is implemented and runs. Nothing in this list is aspirational. Counts are
deliberately not written here: a number in a document that the code outgrows is exactly the kind of
falsehood this project exists to stop shipping.

### Structure

- The Node version satisfies the engine requirement.
- Every required file exists: the policy, the documentation map, the baseline, the verification
  document, the gate, the documentation instrument, the server, the shared recorder, every suite,
  `game.html`, and every script `game.html` declares.
- **No `dist/` directory exists.** This project has no build output; one appearing means a build
  step was introduced without approval.

### Dependency ban

- No script under `js/` imports or requires a 3D or rendering library — `three`, `babylon`,
  `playcanvas`, `regl`, `ogl`, `gl-matrix`, `pixi`, `phaser` — and none uses a library global such as
  `THREE.`.
- `game.html` loads **no** external script: every `<script src>` is a relative path that resolves to
  a file inside this repository, and there is no `<script type="importmap">`, no `<script type="module">`,
  no remote stylesheet, and no remote image or font.
- `package.json` declares **no `dependencies` and no `peerDependencies`**. `devDependencies` may hold
  test tooling only — today that is `playwright` — and the gate fails if any shipped file under `js/`
  references a dev dependency by name.

This check exists because the decision to port was a decision to have **no engine**. It is the
cheapest possible tripwire for the most likely way this project quietly stops being what it is.

### Documentation

- `tools/docs-check.js` passes: every Markdown file under `docs/` is reachable from
  `docs/INDEX.md` by following links, and every relative Markdown link in every document resolves to
  a file that exists.
- A document that points at a planned-but-absent file is a failure. Plans belong in prose, not in
  links.

### Boot and capability refusal

These are **lints** unless a browser suite ran. A regex over our own source proves that a string is
present, not that a user can reach the refusal — `AGENTS.md` §3 is explicit that a regex is a lint.

- `game.html` declares its scripts in dependency order and every declared script exists.
- The refusal path exists: a WebGL2 probe, a refusal message element, and a branch that hides the
  game surface when the probe fails.

### Architecture lints

Also lints, and labelled as such in the gate's own output.

- Declared script order respects the dependencies the modules actually have — content before the
  geometry that reads it, geometry before the renderer that uploads it, the capability probe before
  the boot that asks it.
- **Exactly one module acquires a WebGL context, and it is the capability probe.** A renderer that
  could create its own could create a second one with different attributes.
- The temporary frame driver in `js/main.js` is still marked temporary. When `js/engine.js` arrives
  and deletes the driver, this check is retired in the same change — with a note saying what it
  proved.

### Node suites

Each returns its checks to the gate rather than being trusted from a separate green run, so a suite
that passes alone and fails in the tree cannot look fine.

- **`tools/mesh-test.js`** — the geometry contract. Winding is counter-clockwise from outside and
  every face normal points outward, for every primitive, which is what makes back-face culling safe.
  Normals are unit vectors. Bounds are exact. Material kind is independent of pigment: the same
  pigment can carry different kinds and different pigments can carry the same kind.
- **`tools/projection-test.js`** — camera maths and the input seam. The board fits inside the drawn
  volume at portrait, landscape, square, very wide and very tall aspects, and reaches across the axis
  the viewport constrains. Screen→world→screen round-trips exactly. Render X runs right, render Z
  runs down the screen, height rises. A perspective matrix, a singular ground plane and a degenerate
  display are all **refused** rather than quietly inverted.
- **`tools/data-test.js`** — the content authority. The kind table, the world scale, one live level,
  and the path walker, checked against expectations derived independently in the test rather than
  read back from the code under test. An unknown or empty level id is refused rather than defaulted.
- **`tools/terrain-test.js`** — the board. Determinism, finite values, unit normals, real thickness,
  and **no two up-facing surfaces sharing a plane while differing in pigment or kind** (the z-fight
  check). The picture agrees with the content: every road cell the level names has road drawn on it,
  every build site has a plinth, no land is drawn where the river is. Geometry scales with
  `unitsPerMetre` and scatter never lands on the road or a structure. Every broken level in the
  injection list is refused.

### Browser suite — `tools/boot-browser-test.js`

Runs only with `SAKARTVELO_BROWSER_REQUIRED=1`. This is the check that turns the boot lints into
evidence.

- Chromium loads `game.html` over the local server with **no console errors** and **no failed
  requests**.
- The boot state is published and readable, and the canvas element exists with a non-zero box.
- With WebGL2 available, a `webgl2` context is actually obtained — asserted from the page, not
  assumed from the absence of an error.
- **With WebGL2 denied**, the game surface is hidden and the refusal sentence is visible and
  non-empty. The probe is defeated by overriding `HTMLCanvasElement.prototype.getContext` before any
  script runs, so the fault is genuinely **reached** rather than merely declared.
- **With a different script failing to load**, the refusal is still reached and names the module.
  This exists because boot now depends on nine modules, and a check that only ever defeated one of
  them would not show the refusal is general.

### Browser suite — `tools/render-browser-test.js`

The check that turns "the board renders" from a claim into evidence. **It does not count frames to
decide whether anything was drawn** — it reads pixels back from the framebuffer and asks where they
are, using the same projection the renderer drew with.

- At portrait **and** landscape: the backing store is the quality table's answer, the board's outline
  is inside the viewport, nothing is drawn outside the outline, the board is drawn everywhere the
  world says there is board, it is not one flat colour, and it reaches across the axis the viewport
  constrains.
- The picture and the content agree: every road cell, every build site, the river and a plain land
  cell are read back at the coordinates the level names, and the road and river are distinguishable
  from the land.
- Screen→world→screen round-trips within half a pixel; the board centre projects to the canvas
  centre; sim x runs right, sim y runs down, height rises.
- Every build site is on screen — at both aspects.
- Static geometry is uploaded exactly once across many frames.
- The river animates between two moments, and **only** the river does: the changed pixels all map
  back to river coordinates, so nothing else reads the clock.
- **Context loss**: a lost context suspends drawing once and paints nothing while lost; two restores
  each rebuild the presentation and redraw the board; a third is refused rather than looped, the
  player is told, and the game surface is hidden.
- **Material kinds**: one pigment drawn under all seven kinds produces distinct surfaces, an unlit
  surface returns its pigment exactly, and metal is not shaded as a default surface. This is the
  geometry contract's central promise, checked by execution rather than by reading the GLSL.

## What a green run is evidence of

At the level it reached, and no further:

- The declared file set exists and no build output has appeared. **E1**
- No script or markup reaches for a rendering library or a remote host. **E1**
- The documentation map is internally consistent and every link resolves. **E1**
- The lints above hold. **E1** — and they are lints, not proof of reachability.
- The pure modules behave as their contracts say, including the refusals. **E2** — focused execution.
- With `SAKARTVELO_BROWSER_REQUIRED=1` and Chromium present: the page boots, obtains a WebGL2
  context, refuses plainly when WebGL2 is denied or a script is missing, renders the board at both
  aspects with content that matches the level definition, projects input exactly, and survives two
  context losses before failing cleanly. **E3** — integrated execution in a real browser.

## What a green run is **not** evidence of

- That it renders **on a real device**. Chromium here is headless and software-rendered. No claim is
  made about a physical phone. **Unverified — needs hardware.**
- That performance is acceptable. Nothing is measured against a frame budget, and the quality
  profiles' effect on real GPUs is unmeasured.
- That a **player** can do anything. There are no game actions yet, so the six-step trace
  (`AGENTS.md` §7) has nothing to walk. The build sites are shown to be *on screen*; that is not the
  same as reachable, and it is not claimed to be.
- That the framing is the right framing. The board is proven to fit and to reach across the
  constrained axis; whether it looks right under a thumb is a founder judgement.
- That the game is fun, fair, legible or historically honest. Those are founder judgements.
- That the level is balanced. No simulation exists, so no balance is asserted.

## Reporting

Every report states the evidence level reached, the commands actually run, their real output, and
what remains unverified with the reason. "Unverified — needs a browser" is a complete answer. A
confident guess is not.

## When a check is wrong

A check that encodes a false invariant must be replaced, not weakened to green. Two replacements
were made while building this slice, and both are recorded here because the reasoning matters more
than the diff:

- *"Every pixel inside the board's bounding box is drawn"* was **false**. The tallest point on the
  board is one gate lintel, so the box's silhouette reaches above anything actually drawn. It was
  replaced by a claim about the geometry's own outline, and by a check that the board is drawn
  everywhere the world says there is board.
- *"The board fills at least a third of the viewport"* was **arbitrary**. A portrait board in a
  landscape viewport is letterboxed by design. It was replaced by the claim that actually matters:
  the board reaches across the axis the viewport constrains.

Neither replacement loosened a requirement. Both removed an assertion that was not true of the thing
being tested.

## Never weaken a check to reach green

If a check tests a rule that no longer exists, retire it and record what it proved and what replaced
it. If it tests shipped behaviour and fails, fix the code. Do not delete, skip, loosen or
regenerate an expectation in order to obtain a green run — and do not re-derive an expectation from
the thing it is supposed to verify.
