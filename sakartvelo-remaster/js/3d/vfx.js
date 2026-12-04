/* =============================================================================
   Sakartvelo Defenders remaster — effect recipes
   -----------------------------------------------------------------------------
   Geometry for the things that are not actors: projectiles in flight, impact
   flashes, the catapult's splash, the Stonefall telegraph, the militia muster
   ring, and the rings that show a tower's range or a selected build site.

   Pure and stateless. An effect is a plain record and a recipe is a function of
   that record and the clock; nothing here remembers anything between frames, so
   an effect that is never drawn again costs nothing and cannot leak.

   An effect record is
     { kind, x, y, z }                 position, in render metres
     t0                                when a timed effect began, in seconds
     radius                            for the ring effects
     dx, dz                            heading, for a projectile

   THREE RULES SHAPE THIS FILE.

   1. EVERY TIMED EFFECT HAS A BOUNDED LIFETIME. Past its life a recipe emits
      nothing at all — not a faded copy, nothing. A game that runs for an hour
      must not accumulate geometry, and a test proves the bound rather than
      trusting it.

   2. THERE IS NO BLENDING. Every effect is opaque, and most are UNLIT (kind 5),
      so a telegraph is exactly its pigment whatever the light is doing. The
      price of opacity is that each layer needs its own height: two coplanar
      up-facing surfaces of different colour flicker, and a flicker survives
      review because every single screenshot looks fine. OVERLAY gives every
      layer its own plane and a test checks that no two coincide and that none
      coincides with a board surface.

   3. A QUALITY PROFILE MAY THIN AN EFFECT BUT NEVER HIDE ONE. Decor scales the
      secondary particles and the ring's tessellation. The primary shape — the
      ring, the falling stones, the projectile — is emitted at every profile,
      including Low, because a hostile telegraph the player cannot see is a
      mechanic the player cannot respond to.

   Nothing here decides anything about the game. A ring is drawn where the
   simulation says a radius is; it never decides what is inside it (AGENTS.md §6).
   ========================================================================== */
const SakartveloVfx = (() => {
  'use strict';

  const TAU = Math.PI * 2;

  /* One height per overlay layer. Distinct from each other and from every
     board surface; tools/kit-test.js checks both. */
  const OVERLAY = Object.freeze({
    select: 0.185,
    range: 0.195,
    build: 0.205,
    slow: 0.215,
    splash: 0.225,
    muster: 0.235,
    stonefall: 0.245,
    impact: 0.255,
    dust: 0.265,
  });

  /* No single effect may cost more than this at its busiest moment. */
  const MAX_TRIANGLES = 400;

  const ARROW_SCALE = 1.6;
  const SHOT_SCALE = 1.3;
  const RING_THICKNESS = 0.05;
  const SMALL_RING_THICKNESS = 0.035;

  function dataModule() {
    const found = (typeof globalThis !== 'undefined' && globalThis.SakartveloData) || null;
    if (!found) throw Error('SakartveloVfx needs js/data.js to be loaded first');
    return found;
  }

  function propsModule() {
    const found = (typeof globalThis !== 'undefined' && globalThis.SakartveloProps) || null;
    if (!found) throw Error('SakartveloVfx needs js/3d/props.js to be loaded first');
    return found;
  }

  function meshModule() {
    const found = (typeof globalThis !== 'undefined' && globalThis.SakartveloMesh) || null;
    if (!found) throw Error('SakartveloVfx needs js/3d/mesh.js to be loaded first');
    return found;
  }

  /* ----------------------------------------------------------------- rings -- */

  /* Tessellation falls with decor but never below a ring that still reads as a
     ring. The thickness never changes: a thinner ring is a less visible one. */
  function segments(base, decor) {
    return Math.max(10, Math.round(base * (0.4 + 0.6 * decor)));
  }

  function ring(m, cx, y, cz, inner, outer, count, pigment, kind) {
    if (!(outer > inner)) return;
    for (let i = 0; i < count; i++) {
      const a0 = (i / count) * TAU;
      const a1 = ((i + 1) / count) * TAU;
      const at = (r, a) => [cx + r * Math.cos(a), y, cz + r * Math.sin(a)];
      m.up(at(inner, a0), at(inner, a1), at(outer, a1), at(outer, a0), pigment, kind);
    }
  }

  function solidDisc(m, cx, y, cz, radius, count, pigment, kind) {
    if (!(radius > 0) || count < 3) return;
    const centre = [cx, y, cz];
    const at = (a) => [cx + radius * Math.cos(a), y, cz + radius * Math.sin(a)];
    /* Every triangle in the fan turns the same way, so one probe decides the
       winding for all of them. The normal is supplied rather than derived, so
       nothing in the stored data would reveal a mistake. */
    const probe = meshModule().faceNormal(centre, at(0), at(TAU / count));
    const flip = probe[1] < 0;
    for (let i = 0; i < count; i++) {
      const p0 = at((i / count) * TAU);
      const p1 = at(((i + 1) / count) * TAU);
      if (flip) m.tri(centre, p1, p0, pigment, kind, [0, 1, 0]);
      else m.tri(centre, p0, p1, pigment, kind, [0, 1, 0]);
    }
  }

  /* -------------------------------------------------------------- catalogue -- */
  /* Each recipe draws into `m` at progress `t` in 0..1, or at any time for a
     persistent effect. `life` is in seconds; a persistent effect has none. */

  const EFFECTS = Object.freeze({
    /* An arrow in flight. The simulation owns its position; this only draws
       it. */
    arrow: Object.freeze({
      persistent: true,
      draw(m, e, ctx) {
        const yaw = ctx.mesh.yawToward(e.dx, e.dz);
        m.appendPlaced(ctx.props.component('arrow'), e.x, e.y, e.z, yaw, ARROW_SCALE);
      },
    }),

    /* A catapult's shot in flight. */
    shot: Object.freeze({
      persistent: true,
      draw(m, e, ctx) {
        m.appendPlaced(ctx.props.component('stoneShot'), e.x, e.y, e.z, 0, SHOT_SCALE);
      },
    }),

    /* Something was hit. A flash the size of a coin, and a few sparks. */
    impact: Object.freeze({
      life: 0.18,
      draw(m, e, t, ctx) {
        const K = ctx.K;
        const P = ctx.P;
        const size = 0.06 + 0.05 * t;
        m.ell(e.x, e.y, e.z, size, size, size, P.fxWarm, K.UNLIT, 6, 3);
        const sparks = Math.round(5 * ctx.decor);
        for (let i = 0; i < sparks; i++) {
          const a = (i / sparks) * TAU + 0.4;
          const reach = 0.08 + 0.14 * t;
          m.box(e.x + Math.cos(a) * reach, e.y + 0.02, e.z + Math.sin(a) * reach,
            0.025, 0.025, 0.025, P.fxHot, K.UNLIT);
        }
      },
    }),

    /* The catapult's splash. The ring opens to the radius the ruleset says the
       splash covers, so the picture and the mechanic are the same size. */
    splash: Object.freeze({
      life: 0.35,
      draw(m, e, t, ctx) {
        const outer = e.radius * (0.35 + 0.65 * t);
        const inner = Math.max(0, outer - RING_THICKNESS);
        ring(m, e.x, OVERLAY.splash, e.z, inner, outer, segments(24, ctx.decor),
          ctx.P.fxRing, ctx.K.UNLIT);
        const puffs = Math.round(6 * ctx.decor);
        for (let i = 0; i < puffs; i++) {
          const a = (i / puffs) * TAU;
          const reach = e.radius * 0.5 * t;
          const size = 0.05 * (1 - t) + 0.02;
          m.ell(e.x + Math.cos(a) * reach, OVERLAY.dust + 0.03, e.z + Math.sin(a) * reach,
            size, size, size, ctx.P.fxDust, ctx.K.UNLIT, 6, 3);
        }
      },
    }),

    /* Stonefall. The ring is drawn at its FULL radius from the first instant
       and stays for the whole life, because that ring is the telegraph: it is
       what tells the player where the stones will land. The stones are primary
       too — they are the effect. */
    stonefall: Object.freeze({
      life: 0.9,
      hostile: true,
      draw(m, e, t, ctx) {
        const K = ctx.K;
        const P = ctx.P;
        ring(m, e.x, OVERLAY.stonefall, e.z,
          Math.max(0, e.radius - RING_THICKNESS), e.radius,
          segments(32, ctx.decor), P.fxHostile, K.UNLIT);
        /* A second, thinner inner ring gives the telegraph a target shape that
           a plain circle does not have. */
        ring(m, e.x, OVERLAY.stonefall, e.z,
          Math.max(0, e.radius * 0.5 - SMALL_RING_THICKNESS), e.radius * 0.5,
          segments(20, ctx.decor), P.fxHostile, K.UNLIT);

        /* The stones fall during the first half and lie where they land for the
           second. */
        const fall = Math.min(1, t / 0.5);
        const stones = 5;
        for (let i = 0; i < stones; i++) {
          const a = (i / stones) * TAU + 0.3;
          const reach = e.radius * (i === 0 ? 0 : 0.55);
          const sx = e.x + Math.cos(a) * reach;
          const sz = e.z + Math.sin(a) * reach;
          const sy = OVERLAY.stonefall + 0.06 + (1 - fall) * 1.4;
          m.appendPlaced(ctx.props.component('stoneShot'), sx, sy, sz, i, 1.1);
        }
        const dust = Math.round(6 * ctx.decor);
        if (t > 0.5) {
          const settle = (t - 0.5) / 0.5;
          for (let i = 0; i < dust; i++) {
            const a = (i / dust) * TAU + 0.9;
            const reach = e.radius * 0.7 * settle;
            const size = 0.07 * (1 - settle) + 0.02;
            m.ell(e.x + Math.cos(a) * reach, OVERLAY.dust + 0.03, e.z + Math.sin(a) * reach,
              size, size, size, P.fxDust, K.UNLIT, 6, 3);
          }
        }
      },
    }),

    /* Call Militia: a ring where the militia will appear. */
    muster: Object.freeze({
      life: 0.6,
      draw(m, e, t, ctx) {
        ring(m, e.x, OVERLAY.muster, e.z, Math.max(0, e.radius - RING_THICKNESS), e.radius,
          segments(20, ctx.decor), ctx.P.fxSelect, ctx.K.UNLIT);
        const marks = Math.round(6 * ctx.decor);
        for (let i = 0; i < marks; i++) {
          const a = (i / marks) * TAU;
          const reach = e.radius * 0.6;
          m.box(e.x + Math.cos(a) * reach, OVERLAY.muster + 0.05 + 0.3 * t,
            e.z + Math.sin(a) * reach, 0.03, 0.1 * (1 - t) + 0.02, 0.03,
            ctx.P.fxSelect, ctx.K.UNLIT);
        }
      },
    }),

    /* A tower's reach. Persistent: it is drawn for as long as the simulation
       says a range is being shown. */
    rangeRing: Object.freeze({
      persistent: true,
      draw(m, e, ctx) {
        ring(m, e.x, OVERLAY.range, e.z, Math.max(0, e.radius - RING_THICKNESS), e.radius,
          segments(40, ctx.decor), ctx.P.fxRing, ctx.K.UNLIT);
      },
    }),

    /* The selected build site or actor. */
    selectRing: Object.freeze({
      persistent: true,
      draw(m, e, ctx) {
        ring(m, e.x, OVERLAY.select, e.z, Math.max(0, e.radius - RING_THICKNESS), e.radius,
          segments(24, ctx.decor), ctx.P.fxSelect, ctx.K.UNLIT);
        /* A centre mark, so a selection ring is not mistaken for a range ring
           of the same colour family. */
        solidDisc(m, e.x, OVERLAY.select, e.z, Math.min(0.07, e.radius * 0.3),
          segments(10, ctx.decor), ctx.P.fxSelect, ctx.K.UNLIT);
      },
    }),

    /* How far the hero can build. */
    buildCircle: Object.freeze({
      persistent: true,
      draw(m, e, ctx) {
        ring(m, e.x, OVERLAY.build, e.z, Math.max(0, e.radius - RING_THICKNESS), e.radius,
          segments(36, ctx.decor), ctx.P.fxWarm, ctx.K.UNLIT);
      },
    }),

    /* An enemy a wall is slowing. Small, and at its feet. */
    slowMark: Object.freeze({
      persistent: true,
      draw(m, e, ctx) {
        const r = e.radius === undefined ? 0.22 : e.radius;
        ring(m, e.x, OVERLAY.slow, e.z, Math.max(0, r - SMALL_RING_THICKNESS), r,
          segments(16, ctx.decor), ctx.P.fxSelect, ctx.K.UNLIT);
      },
    }),
  });

  const KINDS = Object.freeze(Object.keys(EFFECTS));

  function life(kind) {
    const effect = EFFECTS[kind];
    if (!effect) throw Error('Unknown effect kind: ' + String(kind));
    return effect.persistent ? Infinity : effect.life;
  }

  function isPersistent(kind) {
    const effect = EFFECTS[kind];
    if (!effect) throw Error('Unknown effect kind: ' + String(kind));
    return effect.persistent === true;
  }

  function isHostile(kind) {
    const effect = EFFECTS[kind];
    if (!effect) throw Error('Unknown effect kind: ' + String(kind));
    return effect.hostile === true;
  }

  /* Which effects need a radius. Declared rather than inferred, so a new recipe
     cannot quietly skip the check. slowMark has a default and is not listed. */
  const NEEDS_RADIUS = Object.freeze([
    'splash', 'stonefall', 'muster', 'rangeRing', 'selectRing', 'buildCircle',
  ]);

  function validate(effect) {
    if (!effect || typeof effect !== 'object') throw Error('An effect record is required');
    const recipe = EFFECTS[effect.kind];
    if (!recipe) throw Error('Unknown effect kind: ' + String(effect.kind));
    if (!Number.isFinite(effect.x) || !Number.isFinite(effect.y) || !Number.isFinite(effect.z)) {
      throw Error('Effect ' + effect.kind + ' needs a finite x, y and z');
    }
    if (!recipe.persistent && !Number.isFinite(effect.t0)) {
      throw Error('Effect ' + effect.kind + ' needs the time it began, t0');
    }
    if (NEEDS_RADIUS.indexOf(effect.kind) !== -1 &&
        (!Number.isFinite(effect.radius) || !(effect.radius > 0))) {
      throw Error('Effect ' + effect.kind + ' needs a positive radius');
    }
    if (effect.kind === 'arrow' &&
        (!Number.isFinite(effect.dx) || !Number.isFinite(effect.dz) ||
         (effect.dx === 0 && effect.dz === 0))) {
      throw Error('An arrow effect needs a heading, dx and dz');
    }
    return recipe;
  }

  /* Append the geometry of every live effect into `mesh`.

     now      the clock, in seconds
     profile  a quality profile; only its decor field is read, defaulting to 1

     A timed effect is live while t0 <= now < t0 + life. Outside that window it
     emits nothing, which is what bounds the geometry a long game can
     accumulate. */
  function build(mesh, effects, now, profile) {
    if (!mesh || !Array.isArray(mesh.a)) throw Error('build needs a mesh to draw into');
    if (!Array.isArray(effects)) throw Error('build needs an array of effect records');
    if (!Number.isFinite(now)) throw Error('build needs a finite clock');
    const decor = profile && Number.isFinite(profile.decor) ? profile.decor : 1;
    if (decor < 0 || decor > 1) throw Error('decor must be between 0 and 1');

    const K = dataModule().KIND;
    const props = propsModule();
    const ctx = { K, P: props.PIGMENT, props, mesh: meshModule(), decor };

    for (const effect of effects) {
      const recipe = validate(effect);
      if (recipe.persistent) {
        recipe.draw(mesh, effect, ctx);
        continue;
      }
      const elapsed = now - effect.t0;
      if (elapsed < 0 || elapsed >= recipe.life) continue;
      recipe.draw(mesh, effect, elapsed / recipe.life, ctx);
    }
    return mesh;
  }

  return Object.freeze({
    OVERLAY,
    MAX_TRIANGLES,
    KINDS,
    NEEDS_RADIUS,
    EFFECTS,
    build,
    life,
    isPersistent,
    isHostile,
    validate,
  });
})();

if (typeof window !== 'undefined') window.SakartveloVfx = SakartveloVfx;
if (typeof globalThis !== 'undefined') globalThis.SakartveloVfx = SakartveloVfx;
if (typeof module !== 'undefined' && module.exports) module.exports = SakartveloVfx;
