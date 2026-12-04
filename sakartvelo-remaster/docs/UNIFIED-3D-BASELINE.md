# Sakartvelo Defenders remaster — canonical native 3D baseline

Current application and source-ownership map, not an integration diary. The engineering rules are in
[`../AGENTS.md`](../AGENTS.md); the documentation map is [`INDEX.md`](INDEX.md).

**This document describes what exists now.** Files named as owners below exist and are loaded by
`game.html`. Everything planned is listed as planned, without a link, because
[`tools/docs-check.js`](../tools/docs-check.js) fails the build when a document points at a file that
is not in the tree — and because a file's existence is never proof that it is loaded or integrated.

## Runtime contract

- One portrait-first game: `game.html`, bootstrapped by [`js/main.js`](../js/main.js).
- **Native procedural WebGL2 is the only renderer.** Geometry is emitted by our own mesh builder and
  shaded by GLSL programs we author. There is no engine library, no model loader and no painted
  asset.
- **There is no build step and no runtime dependency.** `game.html` loads plain `<script>` tags in a
  declared order. Introducing a bundler or a library is prohibited without explicit approval
  (`AGENTS.md` §10).
- **WebGL2 is required, and its absence is refused plainly.** A browser without WebGL2 gets one
  sentence saying so and no game. There is no Canvas2D fallback and no silent degradation: a second
  production renderer is exactly what this architecture exists to prevent.
- **One context, acquired once.** [`js/3d/capability.js`](../js/3d/capability.js) is the only module
  that calls `getContext`. It acquires the context on the real canvas and hands it to the renderer.
  A renderer able to create its own context could create a second one with different attributes, and
  the capability answer would stop describing what the player sees. The gate enforces this.
- **Every failure to start is a refusal the player can read** — a missing script, a board that cannot
  be built, a renderer that will not prepare, a context that cannot be restored. Each goes through
  one refusal path, because a refusal that updates a record but not the screen leaves the player
  looking at a loading state that will never resolve (`AGENTS.md` §7, step 6).
- The lobby can remain usable without WebGL2; **entry into a run must be refused plainly**.
- Exactly one level is live. Other authored destinations are not playable and must not be reachable
  from the shipped entry path.
- Portrait-phone play is authoritative. The predecessor project's landscape-only viewport guard is
  reversed and must not be reinstated. Landscape still frames correctly; portrait is simply the
  shape the board was authored for.
- No save system exists yet, so no save shape is claimed. `AGENTS.md` §8 states the rules the save
  system must obey when it is built.

## Source ownership

| Owner | Responsibility |
| --- | --- |
| [`game.html`](../game.html), [`js/main.js`](../js/main.js) | Application boot, dependency order, capability refusal, screen attachment, the frozen boot record, and the runtime handle the scene is observed through |
| [`js/data.js`](../js/data.js) | **Content authority**: the world scale, the material-kind table, and the one live level's layout |
| [`js/3d/capability.js`](../js/3d/capability.js) | WebGL2 capability probe, its plain refusal text, and the single context acquisition |
| [`js/3d/mesh.js`](../js/3d/mesh.js) | The mesh builder: ten values per vertex — position, normal, RGB pigment, material kind |
| [`js/3d/projection.js`](../js/3d/projection.js) | Camera maths and the input seam — one matrix that both draws a frame and turns a tap into a world position |
| [`js/3d/quality.js`](../js/3d/quality.js) | The single quality-profile table |
| [`js/3d/context-recovery.js`](../js/3d/context-recovery.js) | The context-loss gate: suspend once, rebuild once, fail once |
| [`js/3d/terrain.js`](../js/3d/terrain.js) | Board, road, river, cliffs, build sites, wall slots, gates and seeded scatter, derived from the level definition |
| [`js/3d/native-presentation.js`](../js/3d/native-presentation.js) | WebGL2 buffers, the scene program, per-kind materials, framing, and pixel read-back |
| [`js/3d/scene.js`](../js/3d/scene.js) | Scene lifecycle, the projector seam, and recovery wiring |

### Known temporary code

`js/main.js` starts a `requestAnimationFrame` loop and hands the scene one static board per frame,
because there is no engine yet. **This is a scaffold, not an architecture.** `js/engine.js` owns the
fixed-step loop and the pointer transport when it arrives, and this driver must be **deleted in the
same change that introduces it** — two live loops is how a game ends up stepping twice. The gate
fails while the temporary marker is removed without the driver going with it.

### Planned owners — not in the tree yet

These are named so that ownership is decided before the code is written, not after. None of them may
be linked from `docs/INDEX.md` until the file exists.

| Planned owner | Responsibility |
| --- | --- |
| `js/engine.js` | Fixed-step execution, pointer transport, audio mixer and playback lifecycle |
| `js/game.js` | **Authoritative simulation**: grid, path, waves, towers, enemies, hero, projectiles, powers, rewards. Exposes read-only geometry and frame observations |
| `js/state.js` | Current save, progression and atomic durable transactions |
| `js/ui.js` | HUD, tower panel, screens |
| `js/3d/tower-kit.js`, `js/3d/enemy-kit.js`, `js/3d/hero-kit.js`, `js/3d/props.js` | Procedural geometry recipes |
| `js/3d/vfx.js` | Stateless effect recipes, consumed by the existing presentation |

## The read-only presentation boundary

`js/game.js` owns one pointer registration; the 3D scene supplies the projection through the
existing projector seam. **Simulation X/Y maps to render X/Z, render Y is height.** Geometry is
derived from an authoritative `unitsPerMetre`, never from screen pixels.

Sim **y increases down the screen** (row 0 is the top row). Because render Z increases toward the
viewer and the camera's up vector is −Z, that is the arrangement that keeps x increasing to the right
without mirroring the world. The road therefore **enters at the bottom of the screen and exits at
the top**.

Presentation observes committed state and timing. It **never** mutates combat, rewards, persistence
or gameplay RNG. This is the invariant the architecture exists to protect (`AGENTS.md` §6), and the
predecessor project is the cautionary example: its 1241-line grid module mixed terrain construction,
placement state and material mutation in one class, which is precisely the coupling this boundary
prevents.

In this slice there is no simulation, so the scene is *handed* geometry by boot rather than reading
it. That is the same seam the simulation will use, not a second path.

## Geometry contract

The mesh builder emits **non-indexed triangles with ten values per vertex**: position (3), normal
(3), RGB pigment (3) and an explicit **material kind** (1). Use finite vertices, unit normals,
correct winding and real thickness.

Winding is counter-clockwise seen from outside, and **back-face culling is on**. A winding mistake
therefore becomes missing geometry rather than a picture that happens to look right.

**Material identity is independent of pigment — do not classify metal by its colour.** The kind
travels per vertex and the shader branches on the kind number, treating pigment as colour only. The
numbers live in `js/data.js` and are part of shipped geometry: changing one changes every mesh that
carries it.

| Kind | Number | Used on the board for |
| --- | --- | --- |
| Default | 0 | Bedrock, playable land, scatter |
| Masonry | 1 | Cliffs, the road, build sites, the river bank, gate and wall posts |
| Grain | 2 | Timber gate lintels |
| Metal | 3 | Gold plinth inlay, bronze wall-slot thresholds |
| Glossy | 4 | The river — the only surface that reads the clock |
| Unlit | 5 | Surfaces that must not change brightness with the light; none on the board yet |
| Cloth | 6 | Wrap lighting; none on the board yet |

Static architecture is uploaded once and batched; dynamic geometry is bounded and staged, and
arrives with the actors. Prefer cached component meshes and measured performance over unbounded
per-prop work. Avoid pre-painted directional light on 3D models, uniform noisy surfaces and
unbounded per-prop lighting. Hostile telegraphs must stay visible at the Low quality profile, so no
quality field may ever hide one.

**No two up-facing surfaces may share a plane while differing in pigment or kind.** Two coplanar
faces of different colour flicker, and a flicker survives review because every single screenshot
looks fine. The terrain kit chooses heights to keep surfaces apart, and a test measures the result.

## Verification

`node tools/verify.js` is the gate and [`engineering/VERIFICATION.md`](engineering/VERIFICATION.md)
states what a green run means. Browser suites are requested with `--browser` or
`SAKARTVELO_BROWSER_REQUIRED=1`, and fail rather than skip without a browser. No runtime, artistic
or deployment verification is inferred from this document.
