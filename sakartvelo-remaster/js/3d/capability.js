/* =============================================================================
   Sakartvelo Defenders remaster — WebGL2 capability probe
   -----------------------------------------------------------------------------
   One question, asked once, answered plainly: can this browser render the game?

     SakartveloCapability.probe(canvas) -> { ok, reason, context, detail }

   This module owns the capability decision and the sentence a player reads when
   the answer is no. It owns nothing else. It does not draw, does not hold game
   state, and does not decide what happens next — js/main.js does that.

   There is deliberately no Canvas2D fallback and no degraded mode. A second
   production renderer is exactly what this architecture exists to prevent
   (docs/UNIFIED-3D-BASELINE.md), so an unavailable WebGL2 is refused, not
   worked around.

   The context is acquired here, on the real canvas, and handed to boot. A later
   renderer receives it rather than creating a second one; calling getContext
   again with the same type returns the same context, so nothing is consumed.
   ========================================================================== */
const SakartveloCapability = (() => {
  'use strict';

  /* The attributes the presentation layer will want. Declared once, here, so
     that the context this probe validates is the context the game runs on —
     probing on a throwaway canvas with different attributes would prove
     nothing about the real one. */
  const CONTEXT_ATTRIBUTES = Object.freeze({
    antialias: false,
    alpha: false,
    depth: true,
    stencil: false,
    premultipliedAlpha: true,
    preserveDrawingBuffer: false,
    powerPreference: 'high-performance',
  });

  const REASONS = Object.freeze({
    NO_CANVAS: 'no-canvas',
    GET_CONTEXT_THREW: 'get-context-threw',
    UNSUPPORTED: 'webgl2-unsupported',
    CONTEXT_LOST: 'context-lost-at-boot',
  });

  /* One sentence, for a player, with no jargon beyond the name of the thing
     they are missing and what to do about it. */
  const SENTENCES = Object.freeze({
    [REASONS.NO_CANVAS]:
      'The game could not start because its drawing surface is missing. Reloading the page usually fixes this.',
    [REASONS.GET_CONTEXT_THREW]:
      'The game could not start because this browser refused to create a WebGL 2 drawing surface. Try a current version of Chrome, Firefox, Safari or Edge.',
    [REASONS.UNSUPPORTED]:
      'This game needs WebGL 2, which this browser does not provide. Try a current version of Chrome, Firefox, Safari or Edge.',
    [REASONS.CONTEXT_LOST]:
      'The game could not start because the graphics surface was lost immediately. Reloading the page usually fixes this.',
  });

  function sentenceFor(reason) {
    return SENTENCES[reason] || SENTENCES[REASONS.UNSUPPORTED];
  }

  /* A small, honest description of what we got. Never used to make a
     capability decision — only to make a failure diagnosable. */
  function describe(gl) {
    const detail = { version: null, renderer: null, vendor: null };
    try {
      detail.version = gl.getParameter(gl.VERSION) || null;
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      detail.renderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || null : null;
      detail.vendor = dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) || null : null;
    } catch (_) {
      /* A driver that will not answer is not a reason to refuse the game. */
    }
    return Object.freeze(detail);
  }

  function refuse(reason, detail) {
    return Object.freeze({
      ok: false,
      reason,
      context: null,
      detail: Object.freeze(detail || {}),
      sentence: sentenceFor(reason),
    });
  }

  function probe(canvas) {
    if (!canvas || typeof canvas.getContext !== 'function') {
      return refuse(REASONS.NO_CANVAS, {});
    }

    let gl = null;
    try {
      gl = canvas.getContext('webgl2', CONTEXT_ATTRIBUTES);
    } catch (error) {
      return refuse(REASONS.GET_CONTEXT_THREW, {
        error: String((error && error.message) || error),
      });
    }

    if (!gl) {
      return refuse(REASONS.UNSUPPORTED, {});
    }

    if (typeof gl.isContextLost === 'function' && gl.isContextLost()) {
      return refuse(REASONS.CONTEXT_LOST, {});
    }

    return Object.freeze({
      ok: true,
      reason: null,
      context: gl,
      detail: describe(gl),
      sentence: null,
    });
  }

  return Object.freeze({
    probe,
    sentenceFor,
    REASONS,
    CONTEXT_ATTRIBUTES,
  });
})();

if (typeof window !== 'undefined') window.SakartveloCapability = SakartveloCapability;
if (typeof globalThis !== 'undefined') globalThis.SakartveloCapability = SakartveloCapability;
if (typeof module !== 'undefined' && module.exports) module.exports = SakartveloCapability;
