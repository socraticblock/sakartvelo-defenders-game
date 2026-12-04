/* =============================================================================
   Sakartvelo Defenders remaster — scene
   -----------------------------------------------------------------------------
   One place owns the board's WebGL presentation: the canvas, the presentation
   object, the framing, the projection used for input, and graphics-context
   recovery. It is deliberately not a game loop and not a bootstrap: the
   application owns the frame, and this module answers five questions.

     what do I draw          paint(geometry, frame)
     where is the ground     ground(px, py)        canvas pixels -> sim metres
     where is that on screen toScreen(x, y, h)    sim metres -> canvas pixels
     where is a drag going   projector()          world point + screen delta
     did the GPU go away     recovery              suspend / rebuild / fail once

   It never reads or writes game state. There is no simulation in this slice; when
   one exists it will hand this module read-only snapshots, and this module will
   still only look at them (AGENTS.md §6).

   Screen coordinates are CSS pixels relative to the canvas's top-left corner,
   because that is what a pointer event and a DOM rect both speak.

   The framing is re-derived from the geometry's own bounds whenever the mesh or
   the backing store changes. Nothing here hard-codes the size of the board, so a
   level with a different grid frames itself.
   ========================================================================== */
const SakartveloScene = (() => {
  'use strict';

  function moduleOrThrow(name, file) {
    const found = (typeof globalThis !== 'undefined' && globalThis[name]) || null;
    if (!found) throw Error('SakartveloScene needs ' + file + ' to be loaded first');
    return found;
  }

  /* options
       gl                 the WebGL2 context from the capability probe. Required,
                          and the only context this module will ever use.
       quality            quality level name, default 'balanced'
       unitsPerMetre      render units per metre, default from js/data.js
       tilt               camera tilt in radians, default from the projection
       maxRestores        context restores allowed before failing, default 2
       onNotice/onSuspend/onResume/onFail   host callbacks */
  function create(canvas, options) {
    const opts = options || {};
    if (!canvas) throw Error('SakartveloScene.create needs a canvas');

    const Presentation = moduleOrThrow('SakartveloPresentation', 'js/3d/native-presentation.js');
    const Projection = moduleOrThrow('SakartveloProjection', 'js/3d/projection.js');
    const Recovery = moduleOrThrow('SakartveloContextRecovery', 'js/3d/context-recovery.js');
    const data = (typeof globalThis !== 'undefined' && globalThis.SakartveloData) || null;

    const unitsPerMetre = opts.unitsPerMetre === undefined
      ? (data ? data.UNITS_PER_METRE : 1)
      : opts.unitsPerMetre;
    if (!Number.isFinite(unitsPerMetre) || !(unitsPerMetre > 0)) {
      throw Error('unitsPerMetre must be a positive number');
    }
    const qualityLevel = opts.quality || 'balanced';
    const tilt = opts.tilt;
    const notice = typeof opts.onNotice === 'function' ? opts.onNotice : () => {};

    let present = null;
    let currentMesh = null;
    let currentBounds = null;
    let backing = { width: 0, height: 0 };
    let lost = false;
    let failed = false;
    let destroyed = false;
    let frames = 0;

    /* The canvas's CSS box, unrounded. The input seam must use the same numbers
       the layout does, or a tap lands half a pixel away from the picture. */
    function rect() {
      const box = canvas.getBoundingClientRect();
      return { width: box.width, height: box.height };
    }

    if (!opts.gl) throw Error('SakartveloScene.create needs the WebGL2 context the probe acquired');
    present = Presentation.create(canvas, { gl: opts.gl, quality: qualityLevel });

    function failRenderer(why, error) {
      failed = true;
      lost = true;
      notice('The renderer stopped: ' + String((error && error.message) || error));
      if (recovery) recovery.fail(why);
    }

    /* One frame. The canvas is sized by CSS and can be laid out after the
       presentation was built, so the box is checked on every frame rather than
       only on resize events: a stale backing store draws the whole board into a
       single texel and the player sees one flat colour.

       geometry.staticMesh   the board, uploaded once and then left alone
       geometry.dynamicMesh  the actors and effects for THIS frame, or absent */
    function paint(geometry, frame) {
      if (destroyed || lost || failed || !present) return false;

      const box = canvas.getBoundingClientRect();
      if (!(box.width > 0) || !(box.height > 0)) return false;

      let size;
      try {
        size = present.resize(box);
      } catch (error) {
        failRenderer('resize', error);
        return false;
      }
      if (canvas.width <= 2 || canvas.height <= 2) return false;

      const mesh = geometry && geometry.staticMesh ? geometry.staticMesh : null;
      let reframed = false;
      if (mesh && mesh !== currentMesh) {
        try {
          present.setStatic(mesh);
        } catch (error) {
          failRenderer('static-upload', error);
          return false;
        }
        currentMesh = mesh;
        currentBounds = mesh.bounds();
        reframed = true;
      }
      if (currentBounds &&
          (reframed || size.width !== backing.width || size.height !== backing.height)) {
        try {
          present.fit(currentBounds, tilt === undefined ? undefined : { tilt });
        } catch (error) {
          failRenderer('framing', error);
          return false;
        }
        backing = { width: size.width, height: size.height };
      }

      /* Everything that moves is staged here, on every frame it is present.
         There is deliberately no identity check: a dynamic mesh is normally the
         same object refilled each frame, so "the same object" would mean "the
         same picture" and the actors would freeze. Passing no dynamicMesh is how
         a caller says "nothing is moving". */
      try {
        present.setDynamic(geometry && geometry.dynamicMesh ? geometry.dynamicMesh : null);
      } catch (error) {
        failRenderer('dynamic-stage', error);
        return false;
      }

      if (!present.draw(frame)) return false;
      frames++;
      return true;
    }

    /* Draw the geometry already uploaded, at an exact time. The frame loop uses
       the clock; this exists so that a test can compare two moments without
       depending on how fast the machine happens to be. */
    function renderAt(seconds) {
      if (destroyed || lost || failed || !present) return false;
      if (!Number.isFinite(seconds)) throw Error('renderAt needs a finite time in seconds');
      return present.draw({ time: seconds });
    }

    function probe(grid) {
      if (destroyed || lost || failed || !present) return null;
      return present.probe(grid);
    }

    /* What is drawn at specific canvas pixels: [[x, y], ...] in CSS pixels from
       the canvas's top-left, the same coordinates ground() and toScreen() use. */
    function readPixels(points) {
      if (destroyed || lost || failed || !present) return null;
      const box = rect();
      const scaleX = canvas.width / box.width;
      const scaleY = canvas.height / box.height;
      return present.readPixels(points.map((p) => [p[0] * scaleX, p[1] * scaleY]));
    }

    function camera() {
      if (destroyed || lost || failed || !present) return null;
      return present.camera();
    }

    /* Canvas pixels -> the sim point on the ground under them, in metres. */
    function ground(px, py) {
      const vp = camera();
      if (!vp) return null;
      const box = rect();
      const point = Projection.ground(vp, box.width, box.height, px, py);
      return { x: point.x / unitsPerMetre, y: point.z / unitsPerMetre };
    }

    /* A sim point, optionally at a height in metres, -> canvas pixels. */
    function toScreen(x, y, height) {
      const vp = camera();
      if (!vp) return null;
      const box = rect();
      const h = height === undefined ? 0 : height;
      const point = Projection.screen(
        vp, box.width, box.height,
        x * unitsPerMetre, y * unitsPerMetre, h * unitsPerMetre
      );
      return { x: point.x, y: point.y };
    }

    /* The projector a future input layer asks for once per pointer event. */
    function projector() {
      const vp = camera();
      if (!vp) return null;
      const box = rect();
      return Object.freeze({
        toWorld(px, py) { return ground(px, py); },
        drag(start, dx, dy) {
          const moved = Projection.delta(vp, box.width, box.height, dx, dy);
          return { x: start.x + moved.x / unitsPerMetre, y: start.y + moved.z / unitsPerMetre };
        },
      });
    }

    function resize() {
      /* Nothing to do but let the next paint notice. The box is re-read on every
         frame, so a resize event cannot leave a stale backing store behind. */
      return true;
    }

    /* Context loss: suspend drawing, rebuild the presentation on restore, and
       fail once rather than crash-loop. Nothing about the game is touched. */
    const recovery = Recovery.create({
      maxRestores: typeof opts.maxRestores === 'number' ? opts.maxRestores : 2,
      onSuspend() {
        lost = true;
        notice('Graphics context lost — waiting for the browser to restore it.');
        if (typeof opts.onSuspend === 'function') opts.onSuspend();
      },
      onResume() {
        /* The context handle survives a restore — the same object becomes usable
           again, with every resource it owned gone. Re-acquiring it here would
           work, but it would also mean this module could ask for a context, and
           the rule that only the capability probe does so is what keeps the
           capability answer describing what the player actually sees. */
        try {
          if (!opts.gl) throw Error('no WebGL2 context was handed to the scene');
          present = Presentation.create(canvas, { gl: opts.gl, quality: qualityLevel });
        } catch (error) {
          notice('The renderer could not be rebuilt: ' + String((error && error.message) || error));
          recovery.fail('renderer-recreate');
          return;
        }
        /* Every GL object died with the old context, so the next paint must
           upload and frame again rather than trust what is in the closure. */
        currentMesh = null;
        currentBounds = null;
        backing = { width: 0, height: 0 };
        lost = false;
        notice('Graphics restored.');
        if (typeof opts.onResume === 'function') opts.onResume();
      },
      onFail(info) {
        lost = true;
        failed = true;
        notice('The graphics context could not be restored safely.');
        if (typeof opts.onFail === 'function') opts.onFail(info);
      },
    });

    function onLost(event) {
      event.preventDefault();
      recovery.lost();
    }
    function onRestored() {
      recovery.restored();
    }
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onRestored);

    function stats() {
      return present ? present.stats() : null;
    }

    function destroy() {
      if (destroyed) return;
      destroyed = true;
      lost = true;
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      if (present) {
        try { present.dispose(); } catch (_) { /* the context may already be gone */ }
      }
      present = null;
    }

    return Object.freeze({
      paint,
      renderAt,
      probe,
      readPixels,
      ground,
      toScreen,
      projector,
      camera,
      resize,
      stats,
      destroy,
      recovery: () => recovery.snapshot(),
      lost: () => lost,
      failed: () => failed,
      get frames() { return frames; },
      unitsPerMetre,
      quality: () => qualityLevel,
    });
  }

  return Object.freeze({ create });
})();

if (typeof window !== 'undefined') window.SakartveloScene = SakartveloScene;
if (typeof globalThis !== 'undefined') globalThis.SakartveloScene = SakartveloScene;
if (typeof module !== 'undefined' && module.exports) module.exports = SakartveloScene;
