/* =============================================================================
   Sakartvelo Defenders remaster — hero kit
   -----------------------------------------------------------------------------
   Procedural geometry for the hero and for the militia the Call Militia power
   raises. Pure: no DOM, no WebGL, no game state, no randomness.

   Both are built once and cached; callers place them with Mesh.appendPlaced and
   must not mutate what they are given.

   Local space: +X forward, +Y up, origin on the ground at the centre of the
   footprint. The hero walks on open land as well as on the road, so the caller
   supplies the height; SURFACE names the two board heights it will be given.

   THE HERO MUST NOT READ AS AN ENEMY. The hero fights on the same road as the
   infantry it is fighting, at the same scale, and a player who cannot tell
   which figure is theirs will spend the whole wave tapping the wrong one. So
   the hero is separated by shape as well as by colour: it is taller than an
   infantryman, wears a cloak that reaches the ground, and carries a plume
   instead of a conical helm. The militia is deliberately the plainest figure in
   the game — a cap, a tall shield and a club — because it is a temporary body,
   not a character.

   Nothing here decides anything about the game (AGENTS.md §6).
   ========================================================================== */
const SakartveloHeroKit = (() => {
  'use strict';

  const IDS = Object.freeze(['hero', 'militia']);

  const MAX_TRIANGLES = 500;

  /* The two board heights the hero is placed at: open land, and the road.
     tools/kit-test.js asserts both against the terrain kit's heights. */
  const SURFACE = Object.freeze({ ground: 0, roadTop: 0.05 });

  function dataModule() {
    const found = (typeof globalThis !== 'undefined' && globalThis.SakartveloData) || null;
    if (!found) throw Error('SakartveloHeroKit needs js/data.js to be loaded first');
    return found;
  }

  function propsModule() {
    const found = (typeof globalThis !== 'undefined' && globalThis.SakartveloProps) || null;
    if (!found) throw Error('SakartveloHeroKit needs js/3d/props.js to be loaded first');
    return found;
  }

  function meshModule() {
    const found = (typeof globalThis !== 'undefined' && globalThis.SakartveloMesh) || null;
    if (!found) throw Error('SakartveloHeroKit needs js/3d/mesh.js to be loaded first');
    return found;
  }

  /* Tall, cloaked, plumed. The cloak is what makes the silhouette: it widens
     the figure to the ground instead of leaving two legs showing. */
  function hero(m, K, P, props) {
    props.RECIPES.cloak(m, K, P.heroCloth);
    for (const sz of [-0.07, 0.07]) {
      m.box(0, 0.13, sz, 0.08, 0.26, 0.08, P.hideDark, K.DEFAULT);
    }
    m.box(0.01, 0.4, 0, 0.15, 0.28, 0.24, P.clothPale, K.CLOTH);
    m.box(0.01, 0.3, 0, 0.16, 0.04, 0.25, P.gold, K.METAL);
    m.ell(0.02, 0.63, 0, 0.08, 0.085, 0.08, P.skin, K.DEFAULT, 8, 4);
    m.appendPlaced(props.component('helmRound'), 0.02, 0.67, 0, 0);
    m.appendPlaced(props.component('crest'), 0.02, 0.75, 0, 0);
    m.appendPlaced(props.component('roundShield'), 0.03, 0.4, 0.15, 0);
    m.appendPlaced(props.component('spear'), 0.06, 0.44, -0.15, 0);
  }

  /* Short, capped, and behind a shield taller than its own torso. */
  function militia(m, K, P) {
    for (const sz of [-0.055, 0.055]) {
      m.box(0, 0.1, sz, 0.065, 0.2, 0.065, P.hideDark, K.DEFAULT);
    }
    m.box(0, 0.3, 0, 0.13, 0.2, 0.2, P.militiaCloth, K.CLOTH);
    m.ell(0.01, 0.47, 0, 0.07, 0.075, 0.07, P.skin, K.DEFAULT, 8, 4);
    m.ell(0, 0.525, 0, 0.078, 0.04, 0.078, P.hide, K.DEFAULT, 8, 3);
    m.box(0.05, 0.32, 0.13, 0.03, 0.34, 0.2, P.hide, K.DEFAULT);
    m.rod([0.04, 0.3, -0.12], [0.16, 0.5, -0.12], 0.022, 0.03, P.timber, K.GRAIN, 5);
  }

  const cache = new Map();

  function build(id) {
    if (IDS.indexOf(id) === -1) throw Error('Unknown hero id: ' + String(id));
    const hit = cache.get(id);
    if (hit) return hit;

    const { Mesh } = meshModule();
    const K = dataModule().KIND;
    const props = propsModule();
    const P = props.PIGMENT;
    const mesh = new Mesh();

    if (id === 'hero') hero(mesh, K, P, props);
    else militia(mesh, K, P);

    if (mesh.triangleCount > MAX_TRIANGLES) {
      throw Error('Hero model ' + id + ' is ' + mesh.triangleCount + ' triangles, over the ' +
        MAX_TRIANGLES + ' budget');
    }

    cache.set(id, mesh);
    return mesh;
  }

  return Object.freeze({
    IDS,
    MAX_TRIANGLES,
    SURFACE,
    build,
    cacheSize: () => cache.size,
  });
})();

if (typeof window !== 'undefined') window.SakartveloHeroKit = SakartveloHeroKit;
if (typeof globalThis !== 'undefined') globalThis.SakartveloHeroKit = SakartveloHeroKit;
if (typeof module !== 'undefined' && module.exports) module.exports = SakartveloHeroKit;
