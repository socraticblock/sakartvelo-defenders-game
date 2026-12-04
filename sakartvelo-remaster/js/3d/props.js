/* =============================================================================
   Sakartvelo Defenders remaster — component recipes
   -----------------------------------------------------------------------------
   The parts the actor kits are assembled from: a spear, a shield, a wheel, a
   helm, a banner. Pure: no DOM, no WebGL, no game state, no randomness.

   Two kinds of recipe live here, and the difference matters.

     component(name)   a FIXED part, built once and cached. Every caller gets the
                       same Mesh object, so a part used by three kits is built
                       once and copied by Mesh.appendPlaced when it is placed.
                       The cache is bounded by the number of recipes, so it
                       cannot grow during play.
     recipes.name      a PARAMETERISED part, called with the caller's pigment
                       because the same shape appears in two colours — a hero's
                       cloak and a warlord's are the same cut of cloth.

   A cached component must not be mutated. Anything that needs a moved, turned or
   recoloured copy appends it into a mesh of its own; the kits do exactly that.

   Local space convention, shared by every kit: +X is the model's FORWARD
   direction, +Y is up, and +Z is the model's right-hand side. The origin is the
   point the part is held or mounted at.

   Nothing here decides anything about the game. A spear is a shape; whether it
   hits is js/game.js's business (AGENTS.md §6).
   ========================================================================== */
const SakartveloProps = (() => {
  'use strict';

  function dataModule() {
    const found = (typeof globalThis !== 'undefined' && globalThis.SakartveloData) || null;
    if (!found) throw Error('SakartveloProps needs js/data.js to be loaded first');
    return found;
  }

  function meshModule() {
    const found = (typeof globalThis !== 'undefined' && globalThis.SakartveloMesh) || null;
    if (!found) throw Error('SakartveloProps needs js/3d/mesh.js to be loaded first');
    return found;
  }

  /* The actor palette. Where a material already appears on the board the value
     matches js/3d/terrain.js, so timber on a tower is the timber of the gate
     lintel rather than a near miss. The effect colours are the only saturated
     values in the project: an effect has to be findable in a busy frame. */
  const PIGMENT = Object.freeze({
    timber: 0x6b4a2a,
    timberDark: 0x4e3520,
    timberLight: 0x8a6238,
    stone: 0xa89c84,
    stoneDark: 0x8d826e,
    stoneLight: 0xbdb29a,
    bronze: 0xb07a3a,
    gold: 0xd4a017,
    iron: 0x5c5f66,
    hide: 0x7a5c3e,
    hideDark: 0x5a432c,
    skin: 0xc69a72,

    bannerRed: 0x8f2f2a,
    clothPale: 0xd9c9a3,
    enemyCloth: 0x3b4a5a,
    enemyAccent: 0x7d2f2f,
    heroCloth: 0x1f5d4a,
    militiaCloth: 0x6f7c49,

    fxWarm: 0xffc65c,
    fxHot: 0xff7a3c,
    fxRing: 0xffe9a8,
    fxHostile: 0xe0483a,
    fxSelect: 0x9be7ff,
    fxDust: 0xb9ad94,
  });

  /* ------------------------------------------------------ fixed components -- */
  /* Each recipe receives (mesh, KIND, PIGMENT) and emits at the origin. */

  const COMPONENTS = Object.freeze({
    /* Held at the origin, pointing forward. */
    spear(m, K, P) {
      m.rod([-0.14, 0, 0], [0.46, 0, 0], 0.014, 0.012, P.timber, K.GRAIN, 5);
      m.rod([0.46, 0, 0], [0.58, 0, 0], 0.024, 0, P.bronze, K.METAL, 5);
    },

    /* A disc facing +Z, boss outward. Origin at its centre. */
    roundShield(m, K, P) {
      m.ell(0, 0, 0, 0.13, 0.13, 0.026, P.hide, K.DEFAULT, 8, 4);
      m.ell(0, 0, 0.028, 0.045, 0.045, 0.02, P.bronze, K.METAL, 6, 3);
    },

    /* A wheel whose axle runs along Z. Origin at its centre. */
    wheel(m, K, P) {
      m.rod([0, 0, -0.028], [0, 0, 0.028], 0.16, 0.16, P.timber, K.GRAIN, 10);
      m.rod([0, 0, -0.045], [0, 0, 0.045], 0.04, 0.04, P.bronze, K.METAL, 6);
    },

    /* A short banner on a pole. Origin at the foot of the pole; the cloth flies
       towards +X. */
    banner(m, K, P) {
      m.rod([0, 0, 0], [0, 0.52, 0], 0.013, 0.011, P.timber, K.GRAIN, 5);
      m.box(0.085, 0.38, 0, 0.15, 0.2, 0.012, P.bannerRed, K.CLOTH);
      m.ell(0, 0.53, 0, 0.025, 0.025, 0.025, P.gold, K.METAL, 6, 3);
    },

    /* A conical helm. Origin at the centre of the head it sits on. */
    helmCone(m, K, P) {
      m.rod([0, 0, 0], [0, 0.15, 0], 0.088, 0, P.iron, K.METAL, 8);
    },

    helmRound(m, K, P) {
      m.ell(0, 0.01, 0, 0.092, 0.085, 0.092, P.iron, K.METAL, 8, 4);
    },

    /* A plume on a short stem. Origin at the top of the head. */
    crest(m, K, P) {
      m.rod([0, 0, 0], [0, 0.1, 0], 0.022, 0.012, P.gold, K.METAL, 5);
      m.ell(0, 0.16, 0, 0.022, 0.075, 0.07, P.heroCloth, K.CLOTH, 6, 3);
    },

    /* An arrow in flight. Origin at its tail, pointing forward. */
    arrow(m, K, P) {
      m.rod([0, 0, 0], [0.24, 0, 0], 0.008, 0.008, P.timber, K.GRAIN, 5);
      m.rod([0.24, 0, 0], [0.3, 0, 0], 0.017, 0, P.iron, K.METAL, 5);
      m.box(0.035, 0, 0, 0.07, 0.004, 0.028, P.clothPale, K.CLOTH);
    },

    /* A catapult's shot. Origin at its centre. */
    stoneShot(m, K, P) {
      m.ell(0, 0, 0, 0.085, 0.085, 0.085, P.stoneDark, K.DEFAULT, 7, 4);
    },

    /* One wing reaching towards +Z from a shoulder at the origin. The other
       wing is this one placed at yaw π, which turns +Z into −Z without
       mirroring the winding. */
    wing(m, K, P) {
      m.box(0, 0, 0.19, 0.2, 0.014, 0.38, P.enemyCloth, K.CLOTH);
      m.box(-0.07, 0, 0.34, 0.12, 0.014, 0.14, P.enemyAccent, K.CLOTH);
    },
  });

  /* -------------------------------------------------- parameterised recipes -- */
  /* Called with the mesh to emit into and the pigments the caller needs. */

  const RECIPES = Object.freeze({
    /* A cloak hanging behind the shoulders down to the ground. Origin on the
       ground at the wearer's centre; the cloth sits on the −X side. */
    cloak(m, K, pigment) {
      m.box(-0.06, 0.44, 0, 0.08, 0.26, 0.32, pigment, K.CLOTH);
      m.box(-0.09, 0.15, 0, 0.1, 0.3, 0.4, pigment, K.CLOTH);
    },

    /* A tall standard: pole, cloth, finial. Origin at the foot of the pole. */
    standard(m, K, height, clothPigment, finialPigment) {
      m.rod([0, 0, 0], [0, height, 0], 0.016, 0.013, PIGMENT.timber, K.GRAIN, 5);
      m.box(0.1, height - 0.16, 0, 0.18, 0.24, 0.014, clothPigment, K.CLOTH);
      m.ell(0, height + 0.02, 0, 0.03, 0.03, 0.03, finialPigment, K.METAL, 6, 3);
    },
  });

  const cache = new Map();

  function component(name) {
    const hit = cache.get(name);
    if (hit) return hit;
    const recipe = COMPONENTS[name];
    if (!recipe) throw Error('Unknown component: ' + String(name));
    const { Mesh } = meshModule();
    const mesh = new Mesh();
    recipe(mesh, dataModule().KIND, PIGMENT);
    cache.set(name, mesh);
    return mesh;
  }

  function names() {
    return Object.keys(COMPONENTS);
  }

  function recipeNames() {
    return Object.keys(RECIPES);
  }

  return Object.freeze({
    PIGMENT,
    RECIPES,
    component,
    names,
    recipeNames,
    cacheSize: () => cache.size,
  });
})();

if (typeof window !== 'undefined') window.SakartveloProps = SakartveloProps;
if (typeof globalThis !== 'undefined') globalThis.SakartveloProps = SakartveloProps;
if (typeof module !== 'undefined' && module.exports) module.exports = SakartveloProps;
