/* =============================================================================
   Sakartvelo Defenders remaster — quality profiles
   -----------------------------------------------------------------------------
   One table, one resolver. Everything here is presentation only: how large the
   backing store may get, and how much decorative scatter the terrain emits.

   Nothing in this file may read or write simulation state — no damage, no
   range, no loot, no RNG, no input. A profile changes how the game looks and
   how much work the GPU does; it must never change what happens.

   A profile deliberately carries no field that could hide something a player
   needs to see. When hostile telegraphs arrive they must stay visible at every
   level, including Low (docs/UNIFIED-3D-BASELINE.md); a resolution field that
   could blur a telegraph away is exactly the kind of field that must not be
   added here.

   resolve() throws on an unknown level rather than falling back to a default.
   A silent default is how a profile stops being the one that was chosen.
   ========================================================================== */
const SakartveloQuality = (() => {
  'use strict';

  const LEVELS = Object.freeze(['low', 'balanced', 'high']);

  /* dprCap   — the largest device pixel ratio the backing store may use.
     decor    — multiplier on decorative scatter (pebbles, tufts). Structural
                geometry is never scaled by a profile: a plinth or a wall slot
                that disappears at Low would be a gameplay change. */
  const TABLE = Object.freeze({
    low: Object.freeze({ level: 'low', rank: 0, dprCap: 1.25, decor: 0.5 }),
    balanced: Object.freeze({ level: 'balanced', rank: 1, dprCap: 1.75, decor: 0.8 }),
    high: Object.freeze({ level: 'high', rank: 2, dprCap: 2, decor: 1 }),
  });

  function resolve(level) {
    if (!LEVELS.includes(level)) throw Error('Unknown quality level: ' + String(level));
    return TABLE[level];
  }

  /* Backing-store size for a profile. The CSS box is never changed: the canvas
     keeps its layout size and only the pixel buffer behind it is capped. */
  function backingSize(profile, cssWidth, cssHeight, devicePixelRatio) {
    const p = typeof profile === 'string' ? resolve(profile) : profile;
    if (!p || !Number.isFinite(p.dprCap)) throw Error('A resolved quality profile is required');
    if (!Number.isFinite(cssWidth) || !Number.isFinite(cssHeight) || cssWidth < 0 || cssHeight < 0) {
      throw Error('Expected a non-negative CSS box');
    }
    const dpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
    const ratio = Math.min(Math.max(1, dpr), p.dprCap);
    return Object.freeze({
      width: Math.max(1, Math.round(cssWidth * ratio)),
      height: Math.max(1, Math.round(cssHeight * ratio)),
      dpr: ratio,
    });
  }

  return Object.freeze({ LEVELS, TABLE, resolve, backingSize });
})();

if (typeof window !== 'undefined') window.SakartveloQuality = SakartveloQuality;
if (typeof globalThis !== 'undefined') globalThis.SakartveloQuality = SakartveloQuality;
if (typeof module !== 'undefined' && module.exports) module.exports = SakartveloQuality;
