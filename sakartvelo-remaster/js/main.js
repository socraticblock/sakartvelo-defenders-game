/* =============================================================================
   Sakartvelo Defenders remaster — application boot
   -----------------------------------------------------------------------------
   Owns: dependency order, the capability decision, the refusal, screen
   attachment, and the boot record a test or a developer can read.

   Does not own: any game rule. There is no simulation yet, and when there is
   one it will live in js/game.js behind the read-only presentation boundary
   (AGENTS.md §6). Boot must never become a place where rules hide.

   Boot record: window.__SAKARTVELO_BOOT__ is frozen and is the single
   observable outcome of this module. A test asserts against the record, not
   against internal helpers.

   Every refusal — whatever its cause — goes through renderRefusal(). A refusal
   that updates the record but not the screen leaves the player looking at a
   loading state that will never resolve, which is a reachability defect
   (AGENTS.md §7, step 6: feedback).
   ========================================================================== */
(function () {
  'use strict';

  const BOOT_KEY = '__SAKARTVELO_BOOT__';

  const MISSING_MODULE_REASON = 'capability-module-missing';
  const MISSING_MODULE_SENTENCE =
    'The game could not start because one of its scripts did not load. Reloading the page usually fixes this.';

  const $ = (id) => document.getElementById(id);

  function publish(record) {
    const frozen = Object.freeze(record);
    try {
      Object.defineProperty(window, BOOT_KEY, {
        value: frozen,
        writable: false,
        configurable: false,
        enumerable: true,
      });
    } catch (_) {
      window[BOOT_KEY] = frozen;
    }
    return frozen;
  }

  function show(el, visible) {
    if (!el) return;
    if (visible) el.removeAttribute('hidden');
    else el.setAttribute('hidden', '');
  }

  function scriptNames() {
    return Array.prototype.map.call(
      document.querySelectorAll('script[src]'),
      (s) => s.getAttribute('src')
    );
  }

  /* The one place the refusal reaches the player. The sentence is what a person
     reads; the reason is a diagnostic for the console and the boot record. */
  function renderRefusal(reason, sentence) {
    const game = $('screen-game');
    const refusal = $('screen-refusal');
    const message = $('refusal-message');
    const loading = $('screen-boot');

    if (message) message.textContent = sentence;
    show(game, false);
    show(loading, false);
    show(refusal, true);
    if (refusal) refusal.setAttribute('data-reason', String(reason));
  }

  function refuse(reason, sentence, detail) {
    renderRefusal(reason, sentence);
    console.warn(
      '[boot] refused: ' + reason + (detail && detail.error ? ' — ' + detail.error : '')
    );

    return publish({
      ready: true,
      refused: true,
      reason,
      sentence,
      webgl2: false,
      contextAcquired: false,
      renderer: null,
      vendor: null,
      version: null,
      canvas: null,
      scripts: scriptNames(),
    });
  }

  function attach(capability, canvas) {
    const game = $('screen-game');
    const refusal = $('screen-refusal');
    const loading = $('screen-boot');

    show(refusal, false);
    show(loading, false);
    show(game, true);

    return publish({
      ready: true,
      refused: false,
      reason: null,
      sentence: null,
      webgl2: true,
      contextAcquired: Boolean(capability.context),
      renderer: capability.detail.renderer,
      vendor: capability.detail.vendor,
      version: capability.detail.version,
      canvas: canvas ? canvas.id : null,
      scripts: scriptNames(),
    });
  }

  function boot() {
    const canvas = $('game-canvas');

    /* A missing module is a load error, never a silent second path — and it is
       still a refusal the player must be able to read. */
    if (typeof SakartveloCapability === 'undefined' || !SakartveloCapability) {
      return refuse(MISSING_MODULE_REASON, MISSING_MODULE_SENTENCE, null);
    }

    const capability = SakartveloCapability.probe(canvas);
    if (!capability.ok) {
      return refuse(capability.reason, capability.sentence, capability.detail);
    }
    return attach(capability, canvas);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
