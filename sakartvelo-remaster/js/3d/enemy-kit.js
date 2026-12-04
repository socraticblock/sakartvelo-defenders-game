/* =============================================================================
   Sakartvelo Defenders remaster — enemy kit
   -----------------------------------------------------------------------------
   Procedural geometry for the five enemies the ported ruleset defines. Pure: no
   DOM, no WebGL, no game state, no randomness.

   Every model is built once and cached; callers place it with
   Mesh.appendPlaced and must not mutate what they are given.

   Local space: +X forward, +Y up, origin on the ground at the centre of the
   footprint. A flying enemy is built hovering at FLY_HEIGHT above that origin,
   so the caller places it with the same ground height as everything else and
   the model supplies the altitude.

   THE FIVE MUST BE TELLABLE APART WITHOUT COLOUR. They share one palette and
   one road, and a player has to know at a glance whether the thing coming round
   the bend is infantry or siege, because only one of those can be stopped by a
   wall. So each enemy is separated from the others by SHAPE: the infantry is a
   narrow upright with a spear, the cavalry a long low animal with a rider, the
   siege a boxy wheeled frame with a ram sticking out of the front, the flyer a
   winged shape hanging in the air, and the boss a broad cloaked figure between
   two standards. tools/kit-test.js measures that separation from the geometry
   alone, with pigment ignored.

   The boss is sculpted in its own right. Scaling up an infantry model is what
   the predecessor's bestiary implied and it is exactly what makes a boss look
   like a mistake.
   ========================================================================== */
const SakartveloEnemyKit = (() => {
  'use strict';

  const IDS = Object.freeze(['infantry', 'cavalry', 'siege', 'flying', 'boss']);

  /* No enemy model may exceed this. The five together are what a full wave
     costs, so the bound is what keeps a crowded frame affordable. */
  const MAX_TRIANGLES = 800;

  /* The board surface every enemy is authored to walk on, and the altitude a
     flying enemy hovers at. tools/kit-test.js asserts the first against the
     terrain kit's heights. */
  const SURFACE = Object.freeze({ roadTop: 0.05 });
  const FLY_HEIGHT = 0.62;

  function dataModule() {
    const found = (typeof globalThis !== 'undefined' && globalThis.SakartveloData) || null;
    if (!found) throw Error('SakartveloEnemyKit needs js/data.js to be loaded first');
    return found;
  }

  function propsModule() {
    const found = (typeof globalThis !== 'undefined' && globalThis.SakartveloProps) || null;
    if (!found) throw Error('SakartveloEnemyKit needs js/3d/props.js to be loaded first');
    return found;
  }

  function meshModule() {
    const found = (typeof globalThis !== 'undefined' && globalThis.SakartveloMesh) || null;
    if (!found) throw Error('SakartveloEnemyKit needs js/3d/mesh.js to be loaded first');
    return found;
  }

  /* -------------------------------------------------------------- infantry -- */
  /* Narrow and upright. A conical helm and a spear held level. */
  function infantry(m, K, P, props) {
    for (const sz of [-0.06, 0.06]) {
      m.box(0, 0.11, sz, 0.07, 0.22, 0.07, P.hideDark, K.DEFAULT);
    }
    m.box(0, 0.33, 0, 0.14, 0.24, 0.22, P.enemyCloth, K.CLOTH);
    m.ell(0.01, 0.52, 0, 0.075, 0.08, 0.075, P.skin, K.DEFAULT, 8, 4);
    m.appendPlaced(props.component('helmCone'), 0.01, 0.55, 0, 0);
    m.appendPlaced(props.component('roundShield'), 0.02, 0.33, 0.14, 0);
    m.appendPlaced(props.component('spear'), 0.05, 0.36, -0.14, 0);
  }

  /* -------------------------------------------------------------- cavalry -- */
  /* Long and low: a horse with a rider. The only enemy that is much longer
     than it is tall. */
  function cavalry(m, K, P, props) {
    m.ell(0, 0.42, 0, 0.34, 0.15, 0.13, P.hide, K.DEFAULT, 10, 5);
    m.rod([0.24, 0.48, 0], [0.38, 0.68, 0], 0.075, 0.055, P.hide, K.DEFAULT, 6);
    m.ell(0.44, 0.7, 0, 0.1, 0.065, 0.055, P.hide, K.DEFAULT, 6, 4);
    m.rod([0.2, 0.3, -0.08], [0.22, 0, -0.08], 0.035, 0.028, P.hideDark, K.DEFAULT, 5);
    m.rod([0.2, 0.3, 0.08], [0.18, 0, 0.08], 0.035, 0.028, P.hideDark, K.DEFAULT, 5);
    m.rod([-0.2, 0.3, -0.08], [-0.18, 0, -0.08], 0.035, 0.028, P.hideDark, K.DEFAULT, 5);
    m.rod([-0.2, 0.3, 0.08], [-0.22, 0, 0.08], 0.035, 0.028, P.hideDark, K.DEFAULT, 5);
    m.rod([-0.33, 0.45, 0], [-0.48, 0.22, 0], 0.03, 0.01, P.hideDark, K.DEFAULT, 5);

    m.box(-0.02, 0.66, 0, 0.13, 0.24, 0.2, P.enemyCloth, K.CLOTH);
    m.ell(0, 0.84, 0, 0.07, 0.075, 0.07, P.skin, K.DEFAULT, 8, 4);
    m.appendPlaced(props.component('helmCone'), 0, 0.87, 0, 0);
    m.appendPlaced(props.component('spear'), 0.06, 0.7, -0.13, 0);
  }

  /* ---------------------------------------------------------------- siege -- */
  /* A wheeled frame with a ram protruding from the front. Nothing else in the
     game has wheels or sticks out ahead of itself. */
  function siege(m, K, P, props) {
    m.box(0, 0.2, 0, 0.9, 0.1, 0.42, P.timber, K.GRAIN);
    for (const sx of [-0.3, 0.3]) {
      for (const sz of [-0.26, 0.26]) {
        m.appendPlaced(props.component('wheel'), sx, 0.16, sz, 0);
      }
    }
    for (const sz of [-0.19, 0.19]) {
      m.rod([-0.3, 0.25, sz], [0, 0.55, sz], 0.03, 0.025, P.timberDark, K.GRAIN, 5);
      m.rod([0.3, 0.25, sz], [0, 0.55, sz], 0.03, 0.025, P.timberDark, K.GRAIN, 5);
    }
    m.box(0, 0.56, 0, 0.08, 0.06, 0.44, P.timberDark, K.GRAIN);
    m.box(0, 0.45, 0, 0.5, 0.02, 0.44, P.hide, K.DEFAULT);
    m.rod([-0.35, 0.36, 0], [0.62, 0.36, 0], 0.06, 0.06, P.timberLight, K.GRAIN, 8);
    m.rod([0.62, 0.36, 0], [0.74, 0.36, 0], 0.075, 0.03, P.bronze, K.METAL, 8);
  }

  /* --------------------------------------------------------------- flying -- */
  /* Winged, and off the ground. The altitude is part of the silhouette: a
     flyer is the only enemy whose shape starts well above the road. */
  function flying(m, K, P, props) {
    const h = FLY_HEIGHT;
    m.ell(0, h, 0, 0.2, 0.09, 0.1, P.enemyCloth, K.CLOTH, 8, 4);
    m.ell(0.2, h + 0.03, 0, 0.07, 0.065, 0.065, P.skin, K.DEFAULT, 6, 3);
    m.appendPlaced(props.component('helmCone'), 0.2, h + 0.06, 0, 0);
    m.appendPlaced(props.component('wing'), -0.02, h + 0.02, 0.06, 0);
    m.appendPlaced(props.component('wing'), -0.02, h + 0.02, -0.06, Math.PI);
    m.box(-0.26, h, 0, 0.18, 0.012, 0.14, P.enemyAccent, K.CLOTH);
  }

  /* ----------------------------------------------------------------- boss -- */
  /* Sculpted, not scaled: a cloak to the ground, iron shoulders, a horned helm,
     a mace, and a standard either side. It is the only figure in the game that
     is wider than it is deep. */
  function boss(m, K, P, props, Mesh) {
    props.RECIPES.cloak(m, K, P.enemyAccent);
    for (const sz of [-0.1, 0.1]) {
      m.box(0, 0.14, sz, 0.1, 0.28, 0.1, P.hideDark, K.DEFAULT);
    }
    m.box(0.02, 0.48, 0, 0.2, 0.34, 0.34, P.enemyCloth, K.CLOTH);
    for (const sz of [-0.2, 0.2]) {
      m.ell(0.02, 0.63, sz, 0.09, 0.08, 0.09, P.iron, K.METAL, 8, 4);
    }
    m.ell(0.03, 0.76, 0, 0.09, 0.095, 0.09, P.skin, K.DEFAULT, 8, 4);
    m.appendPlaced(props.component('helmRound'), 0.03, 0.8, 0, 0);
    for (const sz of [-1, 1]) {
      m.rod([0.03, 0.84, sz * 0.07], [0.03, 1.0, sz * 0.17], 0.03, 0.005, P.iron, K.METAL, 6);
    }
    m.box(0.03, 0.93, 0, 0.03, 0.12, 0.03, P.gold, K.METAL);

    m.rod([0.12, 0.35, -0.24], [0.2, 1.05, -0.24], 0.025, 0.025, P.timber, K.GRAIN, 6);
    m.ell(0.21, 1.08, -0.24, 0.09, 0.09, 0.09, P.iron, K.METAL, 7, 4);

    for (const sz of [-0.34, 0.34]) {
      /* A parameterised recipe emits at the origin, so it is built into a
         scratch mesh and then placed. Placing it any other way would leave both
         standards standing on the boss's feet. */
      const pole = new Mesh();
      props.RECIPES.standard(pole, K, 1.2, P.enemyAccent, P.gold);
      m.appendPlaced(pole, -0.1, 0, sz, 0);
    }
  }

  /* ----------------------------------------------------------------- build -- */

  const cache = new Map();

  function build(id) {
    if (IDS.indexOf(id) === -1) throw Error('Unknown enemy id: ' + String(id));
    const hit = cache.get(id);
    if (hit) return hit;

    const { Mesh } = meshModule();
    const K = dataModule().KIND;
    const props = propsModule();
    const P = props.PIGMENT;
    const mesh = new Mesh();

    if (id === 'infantry') infantry(mesh, K, P, props);
    else if (id === 'cavalry') cavalry(mesh, K, P, props);
    else if (id === 'siege') siege(mesh, K, P, props);
    else if (id === 'flying') flying(mesh, K, P, props);
    else boss(mesh, K, P, props, Mesh);

    if (mesh.triangleCount > MAX_TRIANGLES) {
      throw Error('Enemy ' + id + ' is ' + mesh.triangleCount + ' triangles, over the ' +
        MAX_TRIANGLES + ' budget');
    }

    cache.set(id, mesh);
    return mesh;
  }

  return Object.freeze({
    IDS,
    MAX_TRIANGLES,
    SURFACE,
    FLY_HEIGHT,
    build,
    cacheSize: () => cache.size,
  });
})();

if (typeof window !== 'undefined') window.SakartveloEnemyKit = SakartveloEnemyKit;
if (typeof globalThis !== 'undefined') globalThis.SakartveloEnemyKit = SakartveloEnemyKit;
if (typeof module !== 'undefined' && module.exports) module.exports = SakartveloEnemyKit;
