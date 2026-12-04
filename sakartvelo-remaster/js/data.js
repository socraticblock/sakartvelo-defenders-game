/* =============================================================================
   Sakartvelo Defenders remaster — content definitions
   -----------------------------------------------------------------------------
   The single content authority. Stable content IDs, distinct from display names
   and file paths: renaming a label must never erase a save or a discovery
   (AGENTS.md §9).

   This file holds the live level's layout and the world scale. Tower, enemy,
   wave and reward definitions arrive with the simulation in a later slice; they
   belong here, not in a second registry.

   Coordinates are SIMULATION coordinates, in metres:
     x  increases to the right of the screen
     y  increases DOWN the screen (row 0 is the top row)

   The presentation maps sim x/y to render x/z and treats render y as height.
   Because render z increases toward the viewer, sim y increasing downward on
   screen is the arrangement that keeps x increasing to the right without
   mirroring the world. The path therefore ENTERS at the bottom of the screen
   and EXITS at the top.

   Nothing here knows how anything is drawn.
   ========================================================================== */
const SakartveloData = (() => {
  'use strict';

  /* One world unit is one metre. The presentation derives geometry from this and
     never from viewport pixels (docs/UNIFIED-3D-BASELINE.md). */
  const UNITS_PER_METRE = 1;

  /* Material kinds, shared with the mesh builder and the fragment shader. The
     numbers are part of the geometry contract: they travel per vertex, so
     changing one is a change to shipped geometry, not a local rename. */
  const KIND = Object.freeze({
    DEFAULT: 0,
    MASONRY: 1,
    GRAIN: 2,
    METAL: 3,
    GLOSSY: 4,
    UNLIT: 5,
    CLOTH: 6,
  });

  const LEVELS = Object.freeze({
    'rioni-gold-streams': Object.freeze({
      id: 'rioni-gold-streams',
      name: 'Gold Streams of the Rioni',
      era: 0,
      level: 1,
      theme: 'river',

      /* Playable grid, in cells. One cell is one metre. */
      grid: Object.freeze({ cols: 10, rows: 16 }),
      /* Non-playable margin around the grid, drawn as terrain. */
      skirt: 1,
      pathWidth: 1.25,

      /* Waypoints are cell indices [col, row]. Ordered from ENTRY to EXIT, so
         the path runs from the bottom of the screen to the top. Consecutive
         waypoints are axis-aligned. */
      path: Object.freeze([
        Object.freeze([2, 15]),
        Object.freeze([2, 11]),
        Object.freeze([7, 11]),
        Object.freeze([7, 7]),
        Object.freeze([3, 7]),
        Object.freeze([3, 3]),
        Object.freeze([6, 3]),
        Object.freeze([6, 0]),
      ]),

      /* Build sites. Off the path, beside the bends. */
      plinths: Object.freeze([
        Object.freeze([1, 13]),
        Object.freeze([3, 12]),
        Object.freeze([8, 9]),
        Object.freeze([4, 8]),
        Object.freeze([2, 5]),
        Object.freeze([4, 2]),
      ]),

      /* Wall slots sit ON the path, because a wall slows and blocks what walks
         it. */
      wallSlots: Object.freeze([
        Object.freeze([4, 11]),
        Object.freeze([5, 7]),
      ]),

      /* The Rioni runs along the right-hand bank, occupying the last playable
         column and the skirt beyond it. */
      river: Object.freeze({ x0: 9, x1: 11 }),
    }),
  });

  const LIVE_LEVEL_ID = 'rioni-gold-streams';

  function level(id) {
    /* "No id" means the live level. An id that was supplied but is empty or
       unknown is a mistake, and must not quietly become the live level: a
       falsy check here would turn a typo into the wrong level being loaded. */
    const wanted = (id === undefined || id === null) ? LIVE_LEVEL_ID : id;
    const found = LEVELS[wanted];
    if (!found) throw Error('Unknown level id: ' + String(wanted));
    return found;
  }

  /* Every cell the path occupies, as "col,row" keys. Used by validation and by
     anything that must not place a structure on the road. */
  function pathCells(lvl) {
    const cells = new Set();
    const p = lvl.path;
    for (let i = 0; i < p.length - 1; i++) {
      const [ax, ay] = p[i];
      const [bx, by] = p[i + 1];
      if (ax !== bx && ay !== by) {
        throw Error('Level ' + lvl.id + ': path segment ' + i + ' is not axis-aligned');
      }
      if (ax === bx && ay === by) {
        throw Error('Level ' + lvl.id + ': path segment ' + i + ' has zero length');
      }
      const dx = Math.sign(bx - ax);
      const dy = Math.sign(by - ay);
      let x = ax;
      let y = ay;
      cells.add(x + ',' + y);
      while (x !== bx || y !== by) {
        x += dx;
        y += dy;
        cells.add(x + ',' + y);
      }
    }
    return cells;
  }

  return Object.freeze({
    UNITS_PER_METRE,
    KIND,
    LEVELS,
    LIVE_LEVEL_ID,
    level,
    pathCells,
  });
})();

if (typeof window !== 'undefined') window.SakartveloData = SakartveloData;
if (typeof globalThis !== 'undefined') globalThis.SakartveloData = SakartveloData;
if (typeof module !== 'undefined' && module.exports) module.exports = SakartveloData;
