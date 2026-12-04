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

Every check below is implemented and runs. Nothing in this list is aspirational.

### Structure

- The Node version satisfies the engine requirement.
- Every required file exists: the policy, the documentation map, the baseline, the verification
  document, the gate, the documentation instrument, the server, `game.html`, and every script
  `game.html` declares.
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

## What a green run is evidence of

At the level it reached, and no further:

- The declared file set exists and no build output has appeared. **E1**
- No script or markup reaches for a rendering library or a remote host. **E1**
- The documentation map is internally consistent and every link resolves. **E1**
- The lints above hold. **E1** — and they are lints, not proof of reachability.
- With `SAKARTVELO_BROWSER_REQUIRED=1` and Chromium present: the page boots, obtains a WebGL2
  context, and refuses plainly when WebGL2 is denied. **E3** — integrated execution in a real
  browser.

## What a green run is **not** evidence of

- That anything renders. There is no geometry yet, so no framebuffer content is asserted. A check
  that counted frames without looking at pixels would be exactly the kind of check this project
  refuses to write.
- That input projection is correct, that the layout works in portrait or landscape, or that a thumb
  can reach any control. Those need the six-step trace (`AGENTS.md` §7) and an interaction test.
- That graphics-context recovery works. Unverified until the scene lifecycle exists.
- That performance is acceptable on a target device. Unverified, and it will stay unverified until
  measured on real hardware rather than asserted.
- That the game is fun, fair, legible or historically honest. Those are founder judgements.

## Reporting

Every report states the evidence level reached, the commands actually run, their real output, and
what remains unverified with the reason. "Unverified — needs a browser" is a complete answer. A
confident guess is not.

## Never weaken a check to reach green

If a check tests a rule that no longer exists, retire it and record what it proved and what replaced
it. If it tests shipped behaviour and fails, fix the code. Do not delete, skip, loosen or
regenerate an expectation in order to obtain a green run — and do not re-derive an expectation from
the thing it is supposed to verify.
