/* =============================================================================
   Sakartvelo Defenders remaster — graphics-context recovery gate
   -----------------------------------------------------------------------------
   Presentation only. This module never simulates, never starts a loop and never
   replays a transaction. It is the single authority on whether drawing is
   allowed, so that:

     - a lost context suspends drawing exactly once, however many times the
       browser fires the event;
     - a restored context resumes exactly once, so two draw loops can never run;
     - a context that keeps dying FAILS once and stays failed, instead of
       crash-looping through rebuilds until the tab dies.

   Host contract
     lost()      suspend drawing, once per loss
     restored()  rebuild resources and resume, once per loss, up to maxRestores
     fail(why)   give up explicitly; never a claimed recovery

   The state machine is deliberately boring: every transition is guarded by the
   current state, and every callback is isolated so a throwing host callback
   cannot wedge the gate.
   ========================================================================== */
const SakartveloContextRecovery = (() => {
  'use strict';

  const DEFAULT_MAX_RESTORES = 2;

  function create(options) {
    const opts = options || {};
    const maxRestores = Number.isFinite(opts.maxRestores)
      ? Math.max(0, Math.floor(opts.maxRestores))
      : DEFAULT_MAX_RESTORES;

    let state = 'live'; // live | lost | failed
    let restores = 0;
    let suspensions = 0;
    let resumes = 0;
    let failures = 0;
    let epoch = 0;
    let reason = null;

    function call(fn, argument) {
      if (typeof fn !== 'function') return;
      try { fn(argument); } catch (_) { /* a host callback must not wedge the gate */ }
    }

    function lost() {
      if (state !== 'live') return false;
      state = 'lost';
      suspensions++;
      call(opts.onSuspend, { epoch, suspensions });
      return true;
    }

    function restored() {
      if (state !== 'lost') return false;
      if (restores >= maxRestores) {
        state = 'failed';
        failures++;
        reason = 'restore-limit';
        call(opts.onFail, { reason, restores });
        return false;
      }
      restores++;
      epoch++;
      resumes++;
      state = 'live';
      call(opts.onResume, { epoch, restore: restores });
      return true;
    }

    function fail(why) {
      if (state === 'failed') return false;
      state = 'failed';
      failures++;
      reason = why || 'renderer-failure';
      call(opts.onFail, { reason, restores });
      return true;
    }

    function snapshot() {
      return Object.freeze({
        state,
        maxRestores,
        restores,
        suspensions,
        resumes,
        failures,
        epoch,
        reason,
      });
    }

    return Object.freeze({
      lost,
      restored,
      fail,
      snapshot,
      live: () => state === 'live',
      failed: () => state === 'failed',
    });
  }

  return Object.freeze({ create, DEFAULT_MAX_RESTORES });
})();

if (typeof window !== 'undefined') window.SakartveloContextRecovery = SakartveloContextRecovery;
if (typeof globalThis !== 'undefined') globalThis.SakartveloContextRecovery = SakartveloContextRecovery;
if (typeof module !== 'undefined' && module.exports) module.exports = SakartveloContextRecovery;
