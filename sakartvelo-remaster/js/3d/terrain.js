/* =============================================================================
   Sakartvelo Defenders remaster — terrain kit
   -----------------------------------------------------------------------------
   Builds the board's static geometry from a level definition. Pure: no DOM, no
   WebGL, no game state, and no randomness that is not seeded — the same level
   and the same seed always produce the same vertices, byte for byte.

   The level definition is the authority. This module never invents a cell, a
   bend or a build site: it reads `level.grid`, `level.path`, `level.plinths`,
   `level.wallSlots` and `level.river`, and refuses a definition whose parts
   cannot physically coexist. A level whose plinth would intersect the road is
   a defect in the level, and it is better to fail loudly here than to draw two
   objects inside each other and let a player find it.

   Layout, in metres, render space (X right, Y height, Z toward the viewer).
   Sim x/y maps to render X/Z, so a cell [col, row] spans X in [col, col + 1]
   and Z in [row, row + 1]. One cell is one metre.

   Heights are chosen so that nothing that should be distinguishable shares a
   plane with anything else:

     ground          0.00   the playable land
     road            0.05   sits proud of the land, and is a real box, not a decal
     wall-slot strip 0.075  on the road, and proud of it
     plinth          0.16
     plinth inlay    0.175  gold, metal kind — never classified by its colour
     river          -0.14   sunk below the bank
     bedrock        -0.30   the underside of the world

   Every face that faces up is emitted with an exact +Y normal, so a test can
   find coplanar overlaps without guessing at float drift.

   Material kinds come from js/data.js, so the numbers in the geometry contract
   have exactly one home.
   ========================================================================== */
const SakartveloTerrain = (() => {
  'use strict';

  const DEFAULT_SEED = 0x5a17;

  /* Decorative scatter at decor = 1. Structural geometry is never scaled by a
     quality profile; only this is. */
  const SCATTER_AT_FULL = 40;

  const EPSILON = 1e-9;

  /* Era 0 palette. Gold and parchment are the project's own; the rest is
     chosen to keep the road, the build sites and the water distinguishable at
     portrait phone size. */
  const PIGMENT = Object.freeze({
    bedrock: 0x2a2419,
    landLight: 0x7d8a52,
    landDark: 0x6f7c49,
    path: 0xd9c9a3,
    river: 0x3d7f8f,
    bank: 0x8a7a5c,
    cliffLight: 0x9a8f7a,
    cliffDark: 0x8d826e,
    plinth: 0xb3a78c,
    gold: 0xd4a017,
    bronze: 0xb07a3a,
    gatePost: 0xa89c84,
    timber: 0x6b4a2a,
    pebble: 0x8f8776,
    tuft: 0x4f6a34,
  });

  const HEIGHT = Object.freeze({
    bedrockBottom: -0.9,
    bedrockTop: -0.3,
    river: -0.14,
    ground: 0,
    roadBottom: -0.02,
    roadTop: 0.05,
    stripBottom: 0.04,
    stripTop: 0.075,
    plinthBottom: -0.02,
    plinthTop: 0.16,
    inlayBottom: 0.15,
    inlayTop: 0.175,
    slotPostTop: 0.34,
    gateTop: 1.05,
    lintelHeight: 0.18,
  });

  /* A plinth must fit inside its own cell with this much air between it and a
     road that spills into the neighbouring cell. */
  const PLINTH_CLEARANCE = 0.02;
  const PLINTH_MAX_SIZE = 0.86;
  const CLIFF_INSET = 0.03;
  const WALL_POST_OFFSET = 0.14;
  const WALL_POST_SIZE = 0.22;
  const WALL_STRIP_THICKNESS = 0.22;
  const GATE_INSET = 0.35;
  const GATE_POST_OFFSET = 0.2;
  const GATE_POST_SIZE = 0.34;

  /* ----------------------------------------------------------- neighbours -- */

  function dataModule() {
    const found = (typeof globalThis !== 'undefined' && globalThis.SakartveloData) || null;
    if (!found) throw Error('SakartveloTerrain needs js/data.js to be loaded first');
    return found;
  }

  function meshModule() {
    const found = (typeof globalThis !== 'undefined' && globalThis.SakartveloMesh) || null;
    if (!found) throw Error('SakartveloTerrain needs js/3d/mesh.js to be loaded first');
    return found;
  }

  /* --------------------------------------------------------------- prng --- */

  /* mulberry32: small, fast, and identical on every engine, which matters more
     here than statistical quality. Geometry must not change between browsers. */
  function mulberry32(seed) {
    let state = seed >>> 0;
    return function next() {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* --------------------------------------------------------------- rects -- */

  function rect(x0, z0, x1, z1) {
    return Object.freeze({ x0, z0, x1, z1 });
  }

  function overlaps(a, b) {
    return (
      a.x0 < b.x1 - EPSILON && b.x0 < a.x1 - EPSILON &&
      a.z0 < b.z1 - EPSILON && b.z0 < a.z1 - EPSILON
    );
  }

  function contains(r, x, z) {
    return x >= r.x0 - EPSILON && x <= r.x1 + EPSILON && z >= r.z0 - EPSILON && z <= r.z1 + EPSILON;
  }

  /* --------------------------------------------------------------- faces -- */
  /* Winding is counter-clockwise seen from outside. The normal is passed in
     rather than derived, so an up-facing face is exactly (0, 1, 0) and a test
     can identify one without a tolerance. */

  function topFace(mesh, x0, z0, x1, z1, y, colour, kind) {
    mesh.quad([x0, y, z0], [x0, y, z1], [x1, y, z1], [x1, y, z0], colour, kind, [0, 1, 0]);
  }

  function wallFacingX(mesh, x, z0, z1, y0, y1, colour, kind, positive) {
    if (positive) mesh.quad([x, y0, z1], [x, y0, z0], [x, y1, z0], [x, y1, z1], colour, kind, [1, 0, 0]);
    else mesh.quad([x, y0, z0], [x, y0, z1], [x, y1, z1], [x, y1, z0], colour, kind, [-1, 0, 0]);
  }

  function wallFacingZ(mesh, z, x0, x1, y0, y1, colour, kind, positive) {
    if (positive) mesh.quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], colour, kind, [0, 0, 1]);
    else mesh.quad([x1, y0, z], [x0, y0, z], [x0, y1, z], [x1, y1, z], colour, kind, [0, 0, -1]);
  }

  /* ------------------------------------------------------------ validation */

  function validate(level) {
    if (!level || typeof level !== 'object') throw Error('A level is required');
    const id = String(level.id || 'unnamed');
    const grid = level.grid;

    if (!grid || !Number.isInteger(grid.cols) || !Number.isInteger(grid.rows) ||
        grid.cols < 2 || grid.rows < 2) {
      throw Error('Level ' + id + ': grid must be at least 2x2 cells');
    }
    if (!Number.isInteger(level.skirt) || level.skirt < 0) {
      throw Error('Level ' + id + ': skirt must be a non-negative integer');
    }
    /* A road wider than a cell spills into its neighbours, which is allowed:
       layout() narrows the plinths to match. The ceiling here is the point at
       which a road would reach past the cell beside it, where the plinth that
       has to fit can no longer be seen. */
    if (!Number.isFinite(level.pathWidth) || !(level.pathWidth > 0) || !(level.pathWidth <= 1.5)) {
      throw Error('Level ' + id + ': pathWidth must be greater than 0 and at most one and a half cells');
    }

    const path = level.path;
    if (!Array.isArray(path) || path.length < 2) {
      throw Error('Level ' + id + ': a path needs at least two waypoints');
    }
    const inGrid = (cell) =>
      Array.isArray(cell) && cell.length === 2 &&
      Number.isInteger(cell[0]) && Number.isInteger(cell[1]) &&
      cell[0] >= 0 && cell[0] < grid.cols && cell[1] >= 0 && cell[1] < grid.rows;

    path.forEach((cell, i) => {
      if (!inGrid(cell)) throw Error('Level ' + id + ': waypoint ' + i + ' is not a cell inside the grid');
    });
    for (let i = 0; i < path.length - 1; i++) {
      const a = path[i];
      const b = path[i + 1];
      if (a[0] !== b[0] && a[1] !== b[1]) {
        throw Error('Level ' + id + ': path segment ' + i + ' is not axis-aligned');
      }
      if (a[0] === b[0] && a[1] === b[1]) {
        throw Error('Level ' + id + ': path segment ' + i + ' has zero length');
      }
    }

    const river = level.river;
    if (!river || !Number.isFinite(river.x0) || !Number.isFinite(river.x1)) {
      throw Error('Level ' + id + ': river needs numeric x0 and x1');
    }
    if (!(river.x0 >= 1) || !(river.x0 < grid.cols) || river.x1 !== grid.cols + level.skirt) {
      throw Error('Level ' + id + ': the river must start inside the grid and run to the ' +
        'right-hand edge of the world');
    }

    const data = dataModule();
    const road = data.pathCells(level);
    const key = (cell) => cell[0] + ',' + cell[1];
    const seen = new Set();

    const claim = (cell, what) => {
      if (!inGrid(cell)) throw Error('Level ' + id + ': ' + what + ' ' + key(cell) + ' is outside the grid');
      if (cell[0] >= river.x0) throw Error('Level ' + id + ': ' + what + ' ' + key(cell) + ' is in the river');
      if (seen.has(key(cell))) throw Error('Level ' + id + ': ' + key(cell) + ' is claimed twice');
      seen.add(key(cell));
    };

    for (const cell of level.plinths || []) {
      claim(cell, 'plinth');
      if (road.has(key(cell))) throw Error('Level ' + id + ': plinth ' + key(cell) + ' is on the road');
    }
    for (const cell of level.wallSlots || []) {
      claim(cell, 'wall slot');
      if (!road.has(key(cell))) {
        throw Error('Level ' + id + ': wall slot ' + key(cell) + ' is not on the road');
      }
    }
  }

  /* ---------------------------------------------------------------- path -- */

  /* The path as centre-line points in render X/Z, with both ends carried out to
     the edge of the world so the road visibly arrives from somewhere and leaves
     somewhere. */
  function pathPoints(level, outer) {
    const raw = level.path.map(([col, row]) => [col + 0.5, row + 0.5]);
    const first = extendToBoundary(raw[0], raw[1], outer);
    const last = extendToBoundary(raw[raw.length - 1], raw[raw.length - 2], outer);
    const points = [first].concat(raw.slice(1, -1), [last]);
    return Object.freeze(points.map((p) => Object.freeze(p)));
  }

  function extendToBoundary(point, towards, outer) {
    const dx = point[0] - towards[0];
    const dz = point[1] - towards[1];
    if (dx !== 0 && dz !== 0) throw Error('Path segment is not axis-aligned');
    if (dx !== 0) return [dx > 0 ? outer.maxX : outer.minX, point[1]];
    if (dz !== 0) return [point[0], dz > 0 ? outer.maxZ : outer.minZ];
    throw Error('Path segment has zero length');
  }

  /* One rectangle per segment, widened to the road's width and extended by half
     a width at both ends so a corner is filled rather than notched. Rectangles
     are clamped to the world, so the road ends flush with the edge. */
  function pathRects(points, halfWidth, outer) {
    const rects = [];
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      const x0 = Math.max(outer.minX, Math.min(a[0], b[0]) - halfWidth);
      const x1 = Math.min(outer.maxX, Math.max(a[0], b[0]) + halfWidth);
      const z0 = Math.max(outer.minZ, Math.min(a[1], b[1]) - halfWidth);
      const z1 = Math.min(outer.maxZ, Math.max(a[1], b[1]) + halfWidth);
      if (x1 - x0 > EPSILON && z1 - z0 > EPSILON) rects.push(rect(x0, z0, x1, z1));
    }
    return Object.freeze(rects);
  }

  /* Which way the road runs at a point: 'x', 'z', or null when the point is
     not on the centre line. */
  function travelAxisAt(points, x, z) {
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      if (Math.abs(a[0] - b[0]) < EPSILON) {
        const low = Math.min(a[1], b[1]) - EPSILON;
        const high = Math.max(a[1], b[1]) + EPSILON;
        if (Math.abs(x - a[0]) < EPSILON && z >= low && z <= high) return 'z';
      } else {
        const low = Math.min(a[0], b[0]) - EPSILON;
        const high = Math.max(a[0], b[0]) + EPSILON;
        if (Math.abs(z - a[1]) < EPSILON && x >= low && x <= high) return 'x';
      }
    }
    return null;
  }

  function unit(from, to) {
    const dx = to[0] - from[0];
    const dz = to[1] - from[1];
    const length = Math.sqrt(dx * dx + dz * dz);
    if (!(length > 0)) throw Error('Path segment has zero length');
    return [dx / length, dz / length];
  }

  /* --------------------------------------------------------------- layout -- */

  /* Everything the board's geometry needs, derived once from the level. build()
     draws from this; a test asserts against this. Two consumers, one
     derivation: a test that re-derived the layout itself would be testing its
     own arithmetic rather than the board. */
  function layout(level) {
    validate(level);

    const grid = level.grid;
    const skirt = level.skirt;
    const outer = Object.freeze({
      minX: -skirt,
      maxX: grid.cols + skirt,
      minZ: -skirt,
      maxZ: grid.rows + skirt,
    });
    const halfWidth = level.pathWidth / 2;
    const landColumns = Math.min(grid.cols, Math.floor(level.river.x0));
    const points = pathPoints(level, outer);
    const road = pathRects(points, halfWidth, outer);

    /* A road wider than a cell spills into its neighbours, so a plinth beside
       the road has to be narrower than a cell to stay clear of it. The widest
       road validate() allows is one and a half cells, which leaves a plinth of
       about half a cell — small, but a real build site. There is deliberately no
       further guard here: a check that cannot fire is a protection the code
       appears to offer and does not. */
    const plinthSize = Math.min(PLINTH_MAX_SIZE, 2 * (1 - halfWidth - PLINTH_CLEARANCE));

    const plinths = Object.freeze((level.plinths || []).map(([col, row]) => {
      const x = col + 0.5;
      const z = row + 0.5;
      const half = plinthSize / 2;
      return Object.freeze({
        col, row, x, z, size: plinthSize,
        rect: rect(x - half, z - half, x + half, z + half),
      });
    }));

    const wallSlots = Object.freeze((level.wallSlots || []).map(([col, row]) => {
      const x = col + 0.5;
      const z = row + 0.5;
      const axis = travelAxisAt(points, x, z);
      if (!axis) {
        throw Error('Level ' + String(level.id) + ': wall slot ' + col + ',' + row +
          ' is not on the centre line of the road');
      }
      const reach = halfWidth + WALL_POST_OFFSET + WALL_POST_SIZE / 2;
      const footprint = axis === 'x'
        ? rect(x - 0.5, z - reach, x + 0.5, z + reach)
        : rect(x - reach, z - 0.5, x + reach, z + 0.5);
      return Object.freeze({ col, row, x, z, axis, reach, rect: footprint });
    }));

    const gateFor = (anchor, inward) => {
      const alongZ = Math.abs(inward[0]) < EPSILON;
      const x = anchor[0] + inward[0] * GATE_INSET;
      const z = anchor[1] + inward[1] * GATE_INSET;
      const reach = halfWidth + GATE_POST_OFFSET + GATE_POST_SIZE / 2;
      const footprint = alongZ
        ? rect(x - reach, z - GATE_POST_SIZE / 2, x + reach, z + GATE_POST_SIZE / 2)
        : rect(x - GATE_POST_SIZE / 2, z - reach, x + GATE_POST_SIZE / 2, z + reach);
      return Object.freeze({ x, z, alongZ, reach, rect: footprint });
    };
    const last = points.length - 1;
    const gates = Object.freeze([
      gateFor(points[0], unit(points[0], points[1])),
      gateFor(points[last], unit(points[last], points[last - 1])),
    ]);

    /* Physical coexistence. These are the checks that turn "two things drawn in
       the same place" from a visual glitch into a build failure. */
    const id = String(level.id || 'unnamed');
    for (const plinth of plinths) {
      for (const piece of road) {
        if (overlaps(plinth.rect, piece)) {
          throw Error('Level ' + id + ': plinth ' + plinth.col + ',' + plinth.row + ' overlaps the road');
        }
      }
      for (const slot of wallSlots) {
        if (overlaps(plinth.rect, slot.rect)) {
          throw Error('Level ' + id + ': plinth ' + plinth.col + ',' + plinth.row +
            ' overlaps the posts of wall slot ' + slot.col + ',' + slot.row);
        }
      }
      for (const gate of gates) {
        if (overlaps(plinth.rect, gate.rect)) {
          throw Error('Level ' + id + ': plinth ' + plinth.col + ',' + plinth.row + ' overlaps a gate');
        }
      }
    }
    for (const gate of gates) {
      if (!contains(rect(outer.minX, outer.minZ, outer.maxX, outer.maxZ), gate.x, gate.z)) {
        throw Error('Level ' + id + ': a gate fell outside the world');
      }
    }

    return Object.freeze({
      outer,
      halfWidth,
      landColumns,
      plinthSize,
      points,
      road,
      plinths,
      wallSlots,
      gates,
    });
  }

  /* ---------------------------------------------------------------- build -- */

  function scalePositions(mesh, stride, factor) {
    const a = mesh.a;
    for (let i = 0; i < a.length; i += stride) {
      a[i] *= factor;
      a[i + 1] *= factor;
      a[i + 2] *= factor;
    }
  }

  /* The whole board, as one mesh of non-indexed triangles.

     options
       unitsPerMetre  render units per metre; defaults to the authoritative
                      value in js/data.js. Geometry is derived from this and
                      never from viewport pixels.
       seed           integer seed for the scatter and tone variation
       decor          0..1 multiplier on decorative scatter only */
  function build(level, options) {
    const opts = options || {};
    const data = dataModule();
    const { Mesh, STRIDE, shade } = meshModule();
    const KIND = data.KIND;

    const unitsPerMetre = opts.unitsPerMetre === undefined ? data.UNITS_PER_METRE : opts.unitsPerMetre;
    if (!Number.isFinite(unitsPerMetre) || !(unitsPerMetre > 0)) {
      throw Error('unitsPerMetre must be a positive number');
    }
    const seed = Number.isFinite(opts.seed) ? Math.floor(opts.seed) : DEFAULT_SEED;
    const decor = opts.decor === undefined ? 1 : opts.decor;
    if (!Number.isFinite(decor) || decor < 0 || decor > 1) {
      throw Error('decor must be between 0 and 1');
    }

    const plan = layout(level);
    const grid = level.grid;
    const rows = grid.rows;
    const outer = plan.outer;
    const random = mulberry32(seed);
    const mesh = new Mesh();

    /* -- the underside of the world -------------------------------------- */
    mesh.box(
      (outer.minX + outer.maxX) / 2,
      (HEIGHT.bedrockBottom + HEIGHT.bedrockTop) / 2,
      (outer.minZ + outer.maxZ) / 2,
      outer.maxX - outer.minX,
      HEIGHT.bedrockTop - HEIGHT.bedrockBottom,
      outer.maxZ - outer.minZ,
      PIGMENT.bedrock,
      KIND.DEFAULT
    );

    /* -- playable land ---------------------------------------------------- */
    /* A two-tone checker, because a player counting cells to judge a tower's
       range needs to be able to count them. The variation is subtle enough not
       to read as a chessboard. */
    for (let col = 0; col < plan.landColumns; col++) {
      for (let row = 0; row < rows; row++) {
        const base = (col + row) % 2 === 0 ? PIGMENT.landLight : PIGMENT.landDark;
        topFace(mesh, col, row, col + 1, row + 1, HEIGHT.ground, shade(base, 0.96 + random() * 0.08), KIND.DEFAULT);
      }
    }

    /* -- the river -------------------------------------------------------- */
    /* The surface starts a little under the bank so that no gap can open
       between the water and the cliff blocks that stand on the skirt. */
    topFace(mesh, level.river.x0 - 0.1, outer.minZ, level.river.x1, outer.maxZ, HEIGHT.river, PIGMENT.river, KIND.GLOSSY);
    wallFacingX(mesh, level.river.x0, outer.minZ, outer.maxZ, HEIGHT.river, HEIGHT.ground, PIGMENT.bank, KIND.MASONRY, true);
    wallFacingX(mesh, level.river.x1, outer.minZ, outer.maxZ, HEIGHT.bedrockTop, HEIGHT.river, PIGMENT.bank, KIND.MASONRY, true);
    wallFacingZ(mesh, outer.minZ, level.river.x0, level.river.x1, HEIGHT.bedrockTop, HEIGHT.river, PIGMENT.bank, KIND.MASONRY, false);
    wallFacingZ(mesh, outer.maxZ, level.river.x0, level.river.x1, HEIGHT.bedrockTop, HEIGHT.river, PIGMENT.bank, KIND.MASONRY, true);

    /* -- the road --------------------------------------------------------- */
    for (const piece of plan.road) {
      mesh.box(
        (piece.x0 + piece.x1) / 2,
        (HEIGHT.roadBottom + HEIGHT.roadTop) / 2,
        (piece.z0 + piece.z1) / 2,
        piece.x1 - piece.x0,
        HEIGHT.roadTop - HEIGHT.roadBottom,
        piece.z1 - piece.z0,
        PIGMENT.path,
        KIND.MASONRY
      );
    }

    /* -- the cliff ring --------------------------------------------------- */
    /* Raised stone around the playable land, with the road's corridor left
       open. The far edge is tall, the near edge low: with a tilted camera the
       near edge would otherwise cover part of the first row of cells. */
    const cliff = (col, row, low, high) => {
      const x0 = col + CLIFF_INSET;
      const x1 = col + 1 - CLIFF_INSET;
      const z0 = row + CLIFF_INSET;
      const z1 = row + 1 - CLIFF_INSET;
      if (plan.road.some((piece) => contains(piece, (x0 + x1) / 2, (z0 + z1) / 2))) return;
      const top = low + random() * (high - low);
      const tone = random() < 0.5 ? PIGMENT.cliffLight : PIGMENT.cliffDark;
      mesh.stone(
        (x0 + x1) / 2,
        (HEIGHT.bedrockTop + top) / 2,
        (z0 + z1) / 2,
        x1 - x0,
        top - HEIGHT.bedrockTop,
        z1 - z0,
        shade(tone, 0.94 + random() * 0.12),
        0.05
      );
    };
    const skirt = level.skirt;
    for (let col = -skirt; col < 0; col++) {
      for (let row = -skirt; row < rows + skirt; row++) cliff(col, row, 0.2, 0.32);
    }
    for (let col = 0; col < plan.landColumns; col++) {
      for (let row = -skirt; row < 0; row++) cliff(col, row, 0.42, 0.62);
      for (let row = rows; row < rows + skirt; row++) cliff(col, row, 0.12, 0.18);
    }

    /* -- build sites ------------------------------------------------------ */
    for (const plinth of plan.plinths) {
      mesh.stone(
        plinth.x,
        (HEIGHT.plinthBottom + HEIGHT.plinthTop) / 2,
        plinth.z,
        plinth.size,
        HEIGHT.plinthTop - HEIGHT.plinthBottom,
        plinth.size,
        PIGMENT.plinth,
        0.05
      );
      /* Gold inlay, metal by kind and not by colour. */
      mesh.box(
        plinth.x,
        (HEIGHT.inlayBottom + HEIGHT.inlayTop) / 2,
        plinth.z,
        plinth.size * 0.55,
        HEIGHT.inlayTop - HEIGHT.inlayBottom,
        plinth.size * 0.55,
        PIGMENT.gold,
        KIND.METAL
      );
    }

    /* -- wall slots ------------------------------------------------------- */
    /* A bronze threshold across the road and a post either side. The strip is
       thin along the direction of travel, so it reads as a gate line and not as
       an obstacle. */
    for (const slot of plan.wallSlots) {
      const across = level.pathWidth * 0.92;
      const along = WALL_STRIP_THICKNESS;
      mesh.box(
        slot.x,
        (HEIGHT.stripBottom + HEIGHT.stripTop) / 2,
        slot.z,
        slot.axis === 'x' ? along : across,
        HEIGHT.stripTop - HEIGHT.stripBottom,
        slot.axis === 'x' ? across : along,
        PIGMENT.bronze,
        KIND.METAL
      );
      const offset = plan.halfWidth + WALL_POST_OFFSET;
      for (const sign of [-1, 1]) {
        const x = slot.axis === 'x' ? slot.x : slot.x + sign * offset;
        const z = slot.axis === 'x' ? slot.z + sign * offset : slot.z;
        mesh.stone(
          x,
          (HEIGHT.plinthBottom + HEIGHT.slotPostTop) / 2,
          z,
          WALL_POST_SIZE,
          HEIGHT.slotPostTop - HEIGHT.plinthBottom,
          WALL_POST_SIZE,
          PIGMENT.cliffLight,
          0.03
        );
      }
    }

    /* -- gates ------------------------------------------------------------ */
    /* The road arrives and leaves under a timber lintel. The posts stand clear
       of the road's width, so nothing here blocks it. */
    for (const gate of plan.gates) {
      const offset = plan.halfWidth + GATE_POST_OFFSET;
      for (const sign of [-1, 1]) {
        const x = gate.alongZ ? gate.x + sign * offset : gate.x;
        const z = gate.alongZ ? gate.z : gate.z + sign * offset;
        mesh.stone(
          x,
          (HEIGHT.bedrockTop + HEIGHT.gateTop) / 2,
          z,
          GATE_POST_SIZE,
          HEIGHT.gateTop - HEIGHT.bedrockTop,
          GATE_POST_SIZE,
          PIGMENT.gatePost,
          0.05
        );
      }
      const span = offset * 2 + 0.5;
      mesh.box(
        gate.x,
        HEIGHT.gateTop + HEIGHT.lintelHeight / 2,
        gate.z,
        gate.alongZ ? span : GATE_POST_SIZE,
        HEIGHT.lintelHeight,
        gate.alongZ ? GATE_POST_SIZE : span,
        PIGMENT.timber,
        KIND.GRAIN
      );
    }

    /* -- decorative scatter ----------------------------------------------- */
    /* Never on the road, never on a structure, never on itself. Bounded
       attempts, so a crowded board costs a bounded amount of work. */
    const occupied = [];
    for (const plinth of plan.plinths) occupied.push(plinth.rect);
    for (const slot of plan.wallSlots) occupied.push(slot.rect);
    for (const gate of plan.gates) occupied.push(gate.rect);

    const wanted = Math.round(decor * SCATTER_AT_FULL);
    let placed = 0;
    for (let attempt = 0; attempt < wanted * 12 && placed < wanted; attempt++) {
      const col = Math.floor(random() * plan.landColumns);
      const row = Math.floor(random() * rows);
      const x = col + 0.15 + random() * 0.7;
      const z = row + 0.15 + random() * 0.7;
      const size = 0.1 + random() * 0.08;
      const footprint = rect(x - size / 2 - 0.02, z - size / 2 - 0.02, x + size / 2 + 0.02, z + size / 2 + 0.02);
      if (plan.road.some((piece) => overlaps(piece, footprint))) continue;
      if (occupied.some((taken) => overlaps(taken, footprint))) continue;
      occupied.push(footprint);

      if (placed % 3 === 2) {
        /* A tuft: three thin rods leaning outward. Heights are spread by index
           so no two tufts share a tip plane. */
        const height = 0.12 + (placed % 7) * 0.012;
        for (let k = 0; k < 3; k++) {
          const angle = (k / 3) * Math.PI * 2 + placed;
          mesh.rod(
            [x, HEIGHT.ground - 0.02, z],
            [x + Math.cos(angle) * 0.05, height, z + Math.sin(angle) * 0.05],
            0.02, 0.004, PIGMENT.tuft, KIND.DEFAULT, 5
          );
        }
      } else {
        const top = 0.05 + random() * 0.05;
        mesh.stone(
          x,
          (HEIGHT.plinthBottom + top) / 2,
          z,
          size,
          top - HEIGHT.plinthBottom,
          size,
          shade(PIGMENT.pebble, 0.9 + random() * 0.2),
          0.02
        );
      }
      placed++;
    }

    if (unitsPerMetre !== 1) scalePositions(mesh, STRIDE, unitsPerMetre);
    return mesh;
  }

  return Object.freeze({
    build,
    layout,
    validate,
    DEFAULT_SEED,
    PIGMENT,
    HEIGHT,
  });
})();

if (typeof window !== 'undefined') window.SakartveloTerrain = SakartveloTerrain;
if (typeof globalThis !== 'undefined') globalThis.SakartveloTerrain = SakartveloTerrain;
if (typeof module !== 'undefined' && module.exports) module.exports = SakartveloTerrain;
