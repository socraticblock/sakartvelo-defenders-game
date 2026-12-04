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
- The lobby can remain usable without WebGL2; **entry into a run must be refused plainly**.
- Exactly one level is live. Other authored destinations are not playable and must not be reachable
  from the shipped entry path.
- Portrait-phone play is authoritative. The predecessor project's landscape-only viewport guard is
  reversed and must not be reinstated.
- No save system exists yet, so no save shape is claimed. `AGENTS.md` §8 states the rules the save
  system must obey when it is built.

## Source ownership

| Owner | Responsibility |
| --- | --- |
| [`game.html`](../game.html), [`js/main.js`](../js/main.js) | Application boot, dependency order, capability refusal, screen attachment |
| [`js/3d/capability.js`](../js/3d/capability.js) | WebGL2 capability probe and its plain refusal text |

### Planned owners — not in the tree yet

These are named so that ownership is decided before the code is written, not after. None of them may
be linked from `docs/INDEX.md` until the file exists.

| Planned owner | Responsibility |
| --- | --- |
| `js/engine.js` | Fixed-step execution, pointer transport, audio mixer and playback lifecycle |
| `js/game.js` | **Authoritative simulation**: grid, path, waves, towers, enemies, hero, projectiles, powers, rewards. Exposes read-only geometry and frame observations |
| `js/data.js` | Stable content identity, tower and enemy definitions, the one live level |
| `js/state.js` | Current save, progression and atomic durable transactions |
| `js/ui.js` | HUD, tower panel, screens |
| `js/3d/mesh.js` | The mesh builder: ten values per vertex — position, normal, RGB pigment, material kind |
| `js/3d/native-presentation.js` | WebGL2 buffers, GLSL programs, materials, lighting, camera |
| `js/3d/scene.js` | Scene lifecycle, portrait framing, projection, graphics-context recovery |
| `js/3d/quality.js` | The single quality-profile table |
| `js/3d/terrain.js` | Board, path ribbon, cliffs, river, plinths |
| `js/3d/tower-kit.js`, `js/3d/enemy-kit.js`, `js/3d/hero-kit.js`, `js/3d/props.js` | Procedural geometry recipes |
| `js/3d/vfx.js` | Stateless effect recipes, consumed by the existing presentation |

## The read-only presentation boundary

`js/game.js` owns one pointer registration; the 3D scene supplies the projection through the
existing projector seam. **Simulation X/Y maps to render X/Z, render Y is height.** Geometry is
derived from an authoritative `unitsPerMetre`, never from screen pixels.

Presentation observes committed state and timing. It **never** mutates combat, rewards, persistence
or gameplay RNG. This is the invariant the architecture exists to protect (`AGENTS.md` §6), and the
predecessor project is the cautionary example: its 1241-line grid module mixed terrain construction,
placement state and material mutation in one class, which is precisely the coupling this boundary
prevents.

## Geometry contract

The mesh builder emits **non-indexed triangles with ten values per vertex**: position (3), normal
(3), RGB pigment (3) and an explicit **material kind** (1). Use finite vertices, correct
normals/winding and real thickness.

Material identity is independent of pigment — do not classify metal by its colour. The material
kinds distinguish at least default, masonry, grain, metal, glossy/ripple, unlit and cloth/organic.

Static architecture is uploaded once and batched; dynamic geometry is bounded and staged. Prefer
cached component meshes and measured performance over unbounded per-prop work. Avoid pre-painted
directional light on 3D models, uniform noisy surfaces and unbounded per-prop lighting. Hostile
telegraphs must stay visible at the Low quality profile.

## Verification

`node tools/verify.js` is the gate and [`engineering/VERIFICATION.md`](engineering/VERIFICATION.md)
states what a green run means. Browser suites are requested with `--browser` or
`SAKARTVELO_BROWSER_REQUIRED=1`, and fail rather than skip without a browser. No runtime, artistic
or deployment verification is inferred from this document.
