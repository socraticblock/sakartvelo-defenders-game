/* =============================================================================
   Sakartvelo Defenders remaster — tower kit
   -----------------------------------------------------------------------------
   Procedural geometry for the three towers the ported ruleset defines: the
   archer tower, the catapult and the wall. Pure: no DOM, no WebGL, no game
   state, no randomness.

   Every model is built once and cached; callers place it with
   Mesh.appendPlaced and must not mutate what they are given.

   Local space: +X forward, +Y up, origin on the ground at the centre of the
   footprint. A tower is authored to stand on a plinth's gold inlay; a wall is
   authored to stand on a wall slot's bronze strip and to span the road along
   its local X, so a wall on a road that runs along X is placed at yaw π/2.

   UPGRADE TIERS ARE GEOMETRY, NOT COLOUR. A player has to be able to tell a
   tier 2 archer tower from a tier 3 one at portrait phone size, and a tier
   difference that exists only in pigment is invisible to a colour-blind player
   and to anyone playing in bright sun. Each tier changes the silhouette: height,
   the material of the base, and a part the tier below does not have.

   WALL INTEGRITY IS GEOMETRY TOO. A wall has hit points in the ruleset, so a
   wall that looks the same at full health and at the point of collapse is a
   picture that lies about the mechanic. Integrity is quantised into three
   bands, and a breached wall really has a gap in it.

   Nothing here decides anything about the game (AGENTS.md §6).
   ========================================================================== */
const SakartveloTowerKit = (() => {
  'use strict';

  const IDS = Object.freeze(['archer', 'catapult', 'wall']);
  const TIERS = Object.freeze([1, 2, 3]);
  const INTEGRITY_BANDS = Object.freeze(['intact', 'worn', 'breached']);

  /* A model may not exceed this many triangles. The bound exists so that a
     full board of towers has a known cost; the test asserts against it rather
     than against whatever the kit happens to emit today. */
  const MAX_TRIANGLES = 700;

  /* The board surfaces each model is authored to stand on. These are the
     terrain kit's heights; tools/kit-test.js asserts they still agree, because
     a tower floating a centimetre above its plinth is a defect nobody sees in
     a screenshot. */
  const SURFACE = Object.freeze({
    plinthInlayTop: 0.175,
    wallStripTop: 0.075,
  });

  /* The wall spans the road between a wall slot's posts. The slot's posts
     stand 0.655 m either side of the centre line at the live path width, so
     0.6 keeps the wall clear of them with a visible gap. */
  const WALL_HALF_SPAN = 0.6;
  const WALL_BREACH_HALF = 0.2;
  const WALL_THICKNESS = 0.22;

  function dataModule() {
    const found = (typeof globalThis !== 'undefined' && globalThis.SakartveloData) || null;
    if (!found) throw Error('SakartveloTowerKit needs js/data.js to be loaded first');
    return found;
  }

  function propsModule() {
    const found = (typeof globalThis !== 'undefined' && globalThis.SakartveloProps) || null;
    if (!found) throw Error('SakartveloTowerKit needs js/3d/props.js to be loaded first');
    return found;
  }

  function meshModule() {
    const found = (typeof globalThis !== 'undefined' && globalThis.SakartveloMesh) || null;
    if (!found) throw Error('SakartveloTowerKit needs js/3d/mesh.js to be loaded first');
    return found;
  }

  function integrityBand(integrity) {
    const value = integrity === undefined ? 1 : integrity;
    if (!Number.isFinite(value) || value < 0 || value > 1) {
      throw Error('wall integrity must be a number between 0 and 1');
    }
    if (value >= 0.66) return 'intact';
    if (value >= 0.33) return 'worn';
    return 'breached';
  }

  /* ---------------------------------------------------------------- archer -- */

  function archer(m, tier, K, P, props) {
    if (tier === 1) {
      /* An open timber platform on four posts. */
      for (const sx of [-0.2, 0.2]) {
        for (const sz of [-0.2, 0.2]) {
          m.box(sx, 0.24, sz, 0.05, 0.48, 0.05, P.timber, K.GRAIN);
        }
      }
      m.box(0, 0.505, 0, 0.5, 0.05, 0.5, P.timberLight, K.GRAIN);
      for (const sz of [-0.235, 0.235]) m.box(0, 0.58, sz, 0.5, 0.1, 0.03, P.timber, K.GRAIN);
      for (const sx of [-0.235, 0.235]) m.box(sx, 0.58, 0, 0.03, 0.1, 0.5, P.timber, K.GRAIN);
      /* A bow rack, so the platform reads as a post for archers and not as a
         table. */
      m.rod([0.06, 0.53, 0.06], [0.06, 0.72, 0.06], 0.014, 0.011, P.timberDark, K.GRAIN, 5);
      return;
    }

    if (tier === 2) {
      /* A masonry base, a timber fighting deck and a banner. */
      m.stone(0, 0.2, 0, 0.46, 0.4, 0.46, P.stone, 0.04);
      m.box(0, 0.43, 0, 0.52, 0.06, 0.52, P.timberLight, K.GRAIN);
      for (const sz of [-0.245, 0.245]) m.box(0, 0.53, sz, 0.52, 0.14, 0.03, P.timber, K.GRAIN);
      for (const sx of [-0.245, 0.245]) m.box(sx, 0.53, 0, 0.03, 0.14, 0.52, P.timber, K.GRAIN);
      m.appendPlaced(props.component('banner'), -0.17, 0.46, -0.17, 0);
      m.rod([0.08, 0.46, 0.08], [0.08, 0.68, 0.08], 0.014, 0.011, P.timberDark, K.GRAIN, 5);
      return;
    }

    /* Tier 3: a stone tower with a cornice, merlons and a roof. */
    m.stone(0, 0.35, 0, 0.44, 0.7, 0.44, P.stone, 0.05);
    m.stone(0, 0.74, 0, 0.54, 0.08, 0.54, P.stoneLight, 0.03);
    for (const sx of [-0.2, 0.2]) {
      for (const sz of [-0.2, 0.2]) {
        m.stone(sx, 0.84, sz, 0.12, 0.12, 0.12, P.stone, 0.02);
        m.box(sx * 0.85, 0.96, sz * 0.85, 0.035, 0.36, 0.035, P.timber, K.GRAIN);
      }
    }
    /* A four-sided pyramid, which is what a rod with four sides is. */
    m.rod([0, 1.14, 0], [0, 1.32, 0], 0.36, 0, P.timberDark, K.GRAIN, 4);
    m.ell(0, 1.35, 0, 0.035, 0.045, 0.035, P.gold, K.METAL, 6, 3);
  }

  /* -------------------------------------------------------------- catapult -- */

  function catapult(m, tier, K, P, props) {
    /* Each tier raises the frame and lengthens the arm, so the throwing line
       climbs: 0.68, 0.80, 0.94. */
    const lift = tier === 1 ? 0 : tier === 2 ? 0.06 : 0.16;
    const pivotY = 0.3 + lift;
    const tipX = -0.22 - (tier - 1) * 0.03;
    const tipY = 0.56 + lift + (tier - 1) * 0.04;

    for (const sz of [-0.18, 0.18]) {
      m.box(0, 0.04 + lift, sz, 0.6 + (tier - 1) * 0.03, 0.06, 0.06, P.timber, K.GRAIN);
      m.box(0.06, 0.2 + lift * 0.5, sz, 0.05, 0.3 + lift, 0.05, P.timber, K.GRAIN);
    }
    for (const sx of [-0.24, 0.24]) {
      m.box(sx, 0.04 + lift, 0, 0.06, 0.06, 0.42, P.timber, K.GRAIN);
    }
    m.rod([0.06, pivotY, -0.22], [0.06, pivotY, 0.22], 0.022, 0.022, P.timberDark, K.GRAIN, 6);

    /* The arm, its cup, and the shot sitting in it. */
    m.rod([0.06, pivotY, 0], [tipX, tipY, 0], 0.024, 0.018, P.timberLight, K.GRAIN, 6);
    m.box(tipX - 0.02, tipY + 0.02, 0, 0.11, 0.05, 0.11, P.timberDark, K.GRAIN);
    m.appendPlaced(props.component('stoneShot'), tipX - 0.02, tipY + 0.07, 0, 0, 0.6);

    /* The short end of the arm and its counterweight. */
    m.rod([0.06, pivotY, 0], [0.17, pivotY - 0.1, 0], 0.022, 0.03, P.timberDark, K.GRAIN, 6);
    m.box(0.18, pivotY - 0.13, 0, 0.09, 0.09, 0.11, P.iron, K.METAL);

    if (tier >= 2) {
      /* Iron corner brackets and diagonal braces. */
      for (const sx of [-0.27, 0.27]) {
        for (const sz of [-0.18, 0.18]) {
          m.box(sx, 0.05 + lift, sz, 0.08, 0.08, 0.08, P.iron, K.METAL);
        }
      }
      for (const sz of [-0.18, 0.18]) {
        m.rod([-0.2, 0.07 + lift, sz], [0.06, pivotY, sz], 0.016, 0.016, P.timberDark, K.GRAIN, 5);
      }
    }

    if (tier === 3) {
      /* Wheels, bronze fittings and a banner: this one moves. */
      for (const sx of [-0.22, 0.22]) {
        for (const sz of [-0.27, 0.27]) {
          m.appendPlaced(props.component('wheel'), sx, 0.16, sz, 0);
        }
      }
      m.box(-0.08, (pivotY + tipY) / 2, 0, 0.06, 0.06, 0.06, P.bronze, K.METAL);
      m.appendPlaced(props.component('banner'), 0.24, 0.24, -0.2, 0);
    }
  }

  /* ------------------------------------------------------------------ wall -- */

  function wallGroups(band) {
    if (band === 'breached') {
      return [[-WALL_HALF_SPAN, -WALL_BREACH_HALF], [WALL_BREACH_HALF, WALL_HALF_SPAN]];
    }
    return [[-WALL_HALF_SPAN, WALL_HALF_SPAN]];
  }

  /* Stakes spread evenly across one group's span, never closer than 0.13 m. */
  function stakePositions(x0, x1) {
    const span = x1 - x0;
    const count = Math.max(2, Math.round(span / 0.14));
    const out = [];
    for (let i = 0; i < count; i++) {
      out.push(x0 + ((i + 0.5) / count) * span);
    }
    return out;
  }

  function wall(m, tier, band, K, P) {
    const worn = band === 'worn';
    for (const [x0, x1] of wallGroups(band)) {
      const centre = (x0 + x1) / 2;
      const span = x1 - x0;

      if (tier === 1) {
        /* A timber palisade. */
        const height = worn ? 0.3 : 0.4;
        for (const x of stakePositions(x0, x1)) {
          m.rod([x, 0, 0], [x, height, 0], 0.055, 0.03, P.timber, K.GRAIN, 6);
          if (!worn) m.rod([x, height, 0], [x, height + 0.08, 0], 0.03, 0, P.timberLight, K.GRAIN, 6);
        }
        if (!worn) m.box(centre, 0.2, -0.07, span, 0.05, 0.04, P.timberDark, K.GRAIN);
        continue;
      }

      if (tier === 2) {
        /* A masonry footing with stakes on top. */
        m.stone(centre, 0.14, 0, span, 0.28, WALL_THICKNESS + 0.02, P.stone, 0.04);
        const height = worn ? 0.42 : 0.58;
        for (const x of stakePositions(x0, x1)) {
          m.rod([x, 0.28, 0], [x, height, 0], 0.05, 0.028, P.timber, K.GRAIN, 6);
          if (!worn) m.rod([x, height, 0], [x, height + 0.08, 0], 0.028, 0, P.timberLight, K.GRAIN, 6);
        }
        if (!worn) m.box(centre, 0.44, -0.075, span - 0.06, 0.05, 0.04, P.timberDark, K.GRAIN);
        continue;
      }

      /* Tier 3: an ashlar wall with a bronze cap and merlons. */
      m.stone(centre, 0.3, 0, span, 0.6, WALL_THICKNESS + 0.04, P.stone, 0.05);
      if (!worn) m.box(centre, 0.615, 0, span + 0.02, 0.03, WALL_THICKNESS + 0.08, P.bronze, K.METAL);
      const merlonCount = worn ? 2 : Math.max(2, Math.round(span / 0.25));
      for (let i = 0; i < merlonCount; i++) {
        const x = x0 + ((i + 0.5) / merlonCount) * span;
        m.stone(x, 0.72, 0, Math.min(0.16, span / merlonCount - 0.04), 0.18, WALL_THICKNESS + 0.04,
          P.stoneLight, 0.03);
      }
    }
  }

  /* ----------------------------------------------------------------- build -- */

  const cache = new Map();

  /* build(id, tier, options) -> a cached Mesh. options.integrity applies to the
     wall only and is quantised into three bands. */
  function build(id, tier, options) {
    const opts = options || {};
    if (IDS.indexOf(id) === -1) throw Error('Unknown tower id: ' + String(id));
    if (TIERS.indexOf(tier) === -1) throw Error('Tower tier must be 1, 2 or 3, not ' + String(tier));
    const band = id === 'wall' ? integrityBand(opts.integrity) : 'intact';
    const key = id + '|' + tier + '|' + band;

    const hit = cache.get(key);
    if (hit) return hit;

    const { Mesh } = meshModule();
    const K = dataModule().KIND;
    const props = propsModule();
    const P = props.PIGMENT;
    const mesh = new Mesh();

    if (id === 'archer') archer(mesh, tier, K, P, props);
    else if (id === 'catapult') catapult(mesh, tier, K, P, props);
    else wall(mesh, tier, band, K, P);

    if (mesh.triangleCount > MAX_TRIANGLES) {
      throw Error('Tower ' + key + ' is ' + mesh.triangleCount + ' triangles, over the ' +
        MAX_TRIANGLES + ' budget');
    }

    cache.set(key, mesh);
    return mesh;
  }

  /* The yaw a wall needs on a road that travels along the given axis. The wall
     spans its local X, and has to span ACROSS the road. */
  function wallYaw(travelAxis) {
    if (travelAxis === 'z') return 0;
    if (travelAxis === 'x') return Math.PI / 2;
    throw Error('travelAxis must be "x" or "z", not ' + String(travelAxis));
  }

  return Object.freeze({
    IDS,
    TIERS,
    INTEGRITY_BANDS,
    MAX_TRIANGLES,
    SURFACE,
    WALL_HALF_SPAN,
    build,
    wallYaw,
    integrityBand,
    cacheSize: () => cache.size,
  });
})();

if (typeof window !== 'undefined') window.SakartveloTowerKit = SakartveloTowerKit;
if (typeof globalThis !== 'undefined') globalThis.SakartveloTowerKit = SakartveloTowerKit;
if (typeof module !== 'undefined' && module.exports) module.exports = SakartveloTowerKit;
