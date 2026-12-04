/* =============================================================================
   Sakartvelo Defenders remaster — application boot
   -----------------------------------------------------------------------------
   Owns: dependency order, the capability decision, the refusal, screen
   attachment, the boot record a test or a developer can read, and the runtime
   handle the scene is observed through.

   Does not own: any game rule. There is no simulation yet, and when there is one
   it will live in js/game.js behind the read-only presentation boundary
   (AGENTS.md §6). Boot must never become a place where rules hide.

   Boot record: window.__SAKARTVELO_BOOT__ is frozen and is the single static
   outcome of this module. Anything that changes over time — frames drawn, pixels
   on screen, whether the context is currently lost — is read through
   window.__SAKARTVELO_RUNTIME__, which is a frozen object of read-only
   functions. A test asserts against those, not against internal helpers.

   Every refusal — whatever its cause — goes through renderRefusal(). A refusal
   that updates the record but not the screen leaves the player looking at a
   loading state that will never resolve, which is a reachability defect
   (AGENTS.md §7, step 6: feedback).

   ---------------------------------------------------------------------------
   TEMPORARY — the frame driver at the bottom of this file.

   There is no engine yet, so this module starts a requestAnimationFrame loop and
   hands the scene one static board per frame. That is a scaffold, not an
   architecture: js/engine.js owns the fixed-step loop and the pointer transport
   when it arrives, and this driver must be DELETED in the same change that
   introduces it. Two live loops is how a game ends up stepping twice.
   ---------------------------------------------------------------------------
   ========================================================================== */
(function () {
  'use strict';

  const BOOT_KEY = '__SAKARTVELO_BOOT__';
  const RUNTIME_KEY = '__SAKARTVELO_RUNTIME__';

  /* Presentation policy, not a game setting. One level, resolved once, so an
     unknown name cannot silently become a default somewhere else. */
  const QUALITY_LEVEL = 'balanced';

  const SENTENCES = Object.freeze({
    moduleMissing:
      'The game could not start because one of its scripts did not load. Reloading the page usually fixes this.',
    rendererFailed:
      'The game could not start because its renderer could not be prepared. Reloading the page usually fixes this.',
    terrainFailed:
      'The game could not start because its board could not be built. Reloading the page usually fixes this.',
    contextLost:
      'The graphics surface was lost and could not be restored. Reloading the page starts again.',
  });

  /* Every global this module depends on, with the file that provides it. A
     script that failed to load is a load error, never a silent second path —
     and it is still a refusal the player must be able to read.

     The five kit modules are listed although nothing draws them yet. They are
     shipped code: a missing one has to be refused here, at boot, rather than
     surfacing as an undefined global the first time a simulation asks for a
     tower. Loading is not drawing, and this list is not a claim that the kits
     are reachable in the game today. */
  const REQUIRED_MODULES = Object.freeze([
    ['SakartveloData', 'js/data.js'],
    ['SakartveloMesh', 'js/3d/mesh.js'],
    ['SakartveloProjection', 'js/3d/projection.js'],
    ['SakartveloQuality', 'js/3d/quality.js'],
    ['SakartveloContextRecovery', 'js/3d/context-recovery.js'],
    ['SakartveloTerrain', 'js/3d/terrain.js'],
    ['SakartveloProps', 'js/3d/props.js'],
    ['SakartveloTowerKit', 'js/3d/tower-kit.js'],
    ['SakartveloEnemyKit', 'js/3d/enemy-kit.js'],
    ['SakartveloHeroKit', 'js/3d/hero-kit.js'],
    ['SakartveloVfx', 'js/3d/vfx.js'],
    ['SakartveloCapability', 'js/3d/capability.js'],
    ['SakartveloPresentation', 'js/3d/native-presentation.js'],
    ['SakartveloScene', 'js/3d/scene.js'],
  ]);

  const $ = (id) => document.getElementById(id);

  function define(key, value) {
    try {
      Object.defineProperty(window, key, {
        value,
        writable: false,
        configurable: false,
        enumerable: true,
      });
    } catch (_) {
      window[key] = value;
    }
    return value;
  }

  function publish(record) {
    return define(BOOT_KEY, Object.freeze(record));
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

  function describe(error) {
    return String((error && error.message) || error || 'no diagnostic');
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
      sceneCreated: false,
      quality: null,
      missingModule: (detail && detail.missingModule) || null,
      scripts: scriptNames(),
    });
  }

  function missingModule() {
    for (const [name, file] of REQUIRED_MODULES) {
      if (typeof globalThis[name] === 'undefined' || !globalThis[name]) return { name, file };
    }
    return null;
  }

  /* TEMPORARY frame driver. See the banner at the top of this file. */
  function startFrameDriver(scene, geometry) {
    let running = true;

    function frame(now) {
      if (!running) return;
      if (scene.failed()) {
        running = false;
        return;
      }
      /* A lost context suspends drawing and resumes it on restore; the loop
         itself keeps its single handle so a restore can never start a second. */
      if (!scene.lost()) {
        try {
          scene.paint(geometry, { time: now / 1000 });
        } catch (error) {
          console.warn('[frame] paint failed: ' + describe(error));
        }
      }
      requestAnimationFrame(frame);
    }

    requestAnimationFrame(frame);
    const onResize = () => scene.resize();
    window.addEventListener('resize', onResize);

    return function halt() {
      running = false;
      window.removeEventListener('resize', onResize);
    };
  }

  function boot() {
    const canvas = $('game-canvas');

    const missing = missingModule();
    if (missing) {
      /* The capability module keeps its own reason: it is the one absence that
         has a dedicated diagnosis, and a test names it. */
      const reason = missing.name === 'SakartveloCapability'
        ? 'capability-module-missing'
        : 'module-missing';
      return refuse(reason, SENTENCES.moduleMissing, { missingModule: missing.file });
    }

    const capability = SakartveloCapability.probe(canvas);
    if (!capability.ok) {
      return refuse(capability.reason, capability.sentence, capability.detail);
    }

    let profile;
    try {
      profile = SakartveloQuality.resolve(QUALITY_LEVEL);
    } catch (error) {
      return refuse('quality-unknown', SENTENCES.rendererFailed, { error: describe(error) });
    }

    const level = SakartveloData.level();

    let geometry;
    try {
      geometry = Object.freeze({
        level,
        staticMesh: SakartveloTerrain.build(level, {
          unitsPerMetre: SakartveloData.UNITS_PER_METRE,
          decor: profile.decor,
        }),
      });
    } catch (error) {
      return refuse('terrain-failed', SENTENCES.terrainFailed, { error: describe(error) });
    }

    let halt = null;
    let scene;
    try {
      scene = SakartveloScene.create(canvas, {
        gl: capability.context,
        quality: QUALITY_LEVEL,
        unitsPerMetre: SakartveloData.UNITS_PER_METRE,
        onNotice(text) { console.info('[scene] ' + text); },
        /* When the context cannot be restored the player is told, rather than
           left looking at a frozen board. */
        onFail() {
          if (halt) halt();
          renderRefusal('graphics-context-lost', SENTENCES.contextLost);
        },
      });
    } catch (error) {
      return refuse('renderer-failed', SENTENCES.rendererFailed, { error: describe(error) });
    }

    define(RUNTIME_KEY, Object.freeze({
      frames: () => scene.frames,
      probe: (grid) => scene.probe(grid),
      readPixels: (points) => scene.readPixels(points),
      renderAt: (seconds) => scene.renderAt(seconds),
      ground: (px, py) => scene.ground(px, py),
      toScreen: (x, y, height) => scene.toScreen(x, y, height),
      projector: () => scene.projector(),
      stats: () => scene.stats(),
      recovery: () => scene.recovery(),
      lost: () => scene.lost(),
      failed: () => scene.failed(),
      quality: () => QUALITY_LEVEL,
      unitsPerMetre: () => SakartveloData.UNITS_PER_METRE,
      level: () => level,
      geometry: () => geometry,
    }));

    const game = $('screen-game');
    const refusal = $('screen-refusal');
    const loading = $('screen-boot');
    show(refusal, false);
    show(loading, false);
    show(game, true);

    halt = startFrameDriver(scene, geometry);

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
      sceneCreated: true,
      quality: QUALITY_LEVEL,
      missingModule: null,
      scripts: scriptNames(),
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
