#!/usr/bin/env node
/* =============================================================================
   Sakartvelo Defenders remaster — render browser suite
   -----------------------------------------------------------------------------
   The checks that turn "the board renders" from a claim into evidence.

   A frame counter proves a function was called. This suite does not count
   frames to decide whether anything was drawn: it reads pixels back from the
   framebuffer and asks where they are. The board's silhouette is computed from
   the same projection the renderer drew with, so "the picture is where the
   projection says it is" is asserted rather than assumed.

   Scenarios
     A  portrait 412x892   pixels, framing, projection round trip, orientation,
                           build sites on screen, one static upload, river motion
     B  landscape 892x412  the same framing and reachability claims at the other
                           aspect, because portrait-first is not portrait-only
     C  context loss       lose and restore twice, then a third loss fails once
                           and the player is told

   Usage:  node tools/render-browser-test.js
   Requires: playwright + chromium.
   ========================================================================== */
'use strict';

const { listen } = require('./serve.js');

function loadPlaywright() {
  try {
    return require('playwright');
  } catch (_) {
    return null;
  }
}

function makeRecorder() {
  const checks = [];
  return {
    checks,
    ok(name, detail) { checks.push({ name, ok: true, detail: detail || '' }); },
    bad(name, detail) { checks.push({ name, ok: false, detail: detail || '' }); },
    expect(name, condition, detail) {
      if (condition) this.ok(name, detail);
      else this.bad(name, detail || 'condition was false');
    },
  };
}

function attachDiagnostics(page, sink) {
  page.on('console', (msg) => {
    if (msg.type() === 'error') sink.consoleErrors.push(msg.text());
  });
  page.on('pageerror', (error) => {
    sink.consoleErrors.push('pageerror: ' + String((error && error.message) || error));
  });
  page.on('requestfailed', (request) => {
    sink.failedRequests.push(request.url() + ' — ' + String((request.failure() || {}).errorText || 'failed'));
  });
  page.on('response', (response) => {
    if (response.status() >= 400) sink.badResponses.push(response.status() + ' ' + response.url());
  });
}

async function openPage(browser, base, viewport, sink) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  attachDiagnostics(page, sink);
  await page.goto(base, { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__SAKARTVELO_BOOT__, null, { timeout: 15000 });
  return { context, page };
}

async function readState(page) {
  return page.evaluate(() => {
    const boot = window.__SAKARTVELO_BOOT__ || null;
    const runtime = window.__SAKARTVELO_RUNTIME__ || null;
    const canvas = document.getElementById('game-canvas');
    const rect = canvas.getBoundingClientRect();
    const game = document.getElementById('screen-game');
    const refusal = document.getElementById('screen-refusal');
    const message = document.getElementById('refusal-message');
    const visible = (el) => !!el && !el.hasAttribute('hidden');
    return {
      boot,
      hasRuntime: !!runtime,
      cssWidth: rect.width,
      cssHeight: rect.height,
      backingWidth: canvas.width,
      backingHeight: canvas.height,
      dpr: window.devicePixelRatio || 1,
      frames: runtime ? runtime.frames() : 0,
      stats: runtime ? runtime.stats() : null,
      lost: runtime ? runtime.lost() : null,
      failed: runtime ? runtime.failed() : null,
      recovery: runtime ? runtime.recovery() : null,
      quality: runtime ? runtime.quality() : null,
      unitsPerMetre: runtime ? runtime.unitsPerMetre() : null,
      gameVisible: visible(game),
      refusalVisible: visible(refusal),
      refusalMessage: message ? message.textContent : '',
      refusalReason: refusal ? refusal.getAttribute('data-reason') : null,
    };
  });
}

/* Read the framebuffer and classify every sample against the board's outline,
   computed through the same projection the renderer used.

   The outline is taken from the geometry's own vertices, NOT from the
   axis-aligned box that contains them. The tallest point on this board is one
   gate lintel, so the box's silhouette reaches above anything that is actually
   drawn; asserting that the box is filled would be asserting something the
   geometry never promised. */
async function analyseProbe(page, grid) {
  return page.evaluate((g) => {
    const runtime = window.__SAKARTVELO_RUNTIME__;
    const canvas = document.getElementById('game-canvas');
    const rect = canvas.getBoundingClientRect();
    const probe = runtime.probe(g);
    if (!probe) return { probe: null };

    const mesh = runtime.geometry().staticMesh;
    const bounds = mesh.bounds();
    const u = runtime.unitsPerMetre();

    let boxMinX = Infinity, boxMaxX = -Infinity, boxMinY = Infinity, boxMaxY = -Infinity;
    for (const x of [bounds.minX, bounds.maxX]) {
      for (const y of [bounds.minY, bounds.maxY]) {
        for (const z of [bounds.minZ, bounds.maxZ]) {
          const p = runtime.toScreen(x / u, z / u, y / u);
          if (p.x < boxMinX) boxMinX = p.x;
          if (p.x > boxMaxX) boxMaxX = p.x;
          if (p.y < boxMinY) boxMinY = p.y;
          if (p.y > boxMaxY) boxMaxY = p.y;
        }
      }
    }

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    const a = mesh.a;
    for (let i = 0; i < a.length; i += 10) {
      const p = runtime.toScreen(a[i] / u, a[i + 2] / u, a[i + 1] / u);
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }

    const scaleX = rect.width / probe.width;
    const scaleY = rect.height / probe.height;
    let inside = 0, insideBackground = 0, outside = 0, outsideNonBackground = 0;
    let nonBackground = 0;
    let worldInside = 0;
    let worldInsideBackground = 0;
    const colours = new Set();

    /* A sample whose ground-plane point lies inside the world, a little way in
       from its edge, must be drawn. That is the claim that the board is present
       where the level says there is board.

       The margin is not decoration: the river is sunk below the ground plane, so
       a view ray through the very far edge of the world can pass over the water
       and out of the far side without touching anything. The empty corner that
       leaves is real, and this check is written to expect it rather than to
       pretend the board fills a rectangle. */
    const margin = 0.3;

    for (const s of probe.samples) {
      if (!s.background) {
        nonBackground++;
        colours.add(s.rgb.join(','));
      }
      const cx = (s.px + 0.5) * scaleX;
      const cy = (s.top + 0.5) * scaleY;
      const strictlyInside = cx > minX + 2 && cx < maxX - 2 && cy > minY + 2 && cy < maxY - 2;
      const clearlyOutside = cx < minX - 4 || cx > maxX + 4 || cy < minY - 4 || cy > maxY + 4;
      if (strictlyInside) {
        inside++;
        if (s.background) insideBackground++;
      } else if (clearlyOutside) {
        outside++;
        if (!s.background) outsideNonBackground++;
      }

      const world = runtime.ground(cx, cy);
      const inWorld =
        world.x > bounds.minX / u + margin && world.x < bounds.maxX / u - margin &&
        world.y > bounds.minZ / u + margin && world.y < bounds.maxZ / u - margin;
      if (inWorld) {
        worldInside++;
        if (s.background) worldInsideBackground++;
      }
    }

    return {
      probe: {
        width: probe.width,
        height: probe.height,
        grid: probe.grid,
        distinct: probe.distinct,
        nonBackground: probe.nonBackground,
      },
      cssWidth: rect.width,
      cssHeight: rect.height,
      silhouette: { minX, maxX, minY, maxY },
      boxSilhouette: { minX: boxMinX, maxX: boxMaxX, minY: boxMinY, maxY: boxMaxY },
      inside,
      insideBackground,
      outside,
      outsideNonBackground,
      worldInside,
      worldInsideBackground,
      nonBackground,
      distinctNonBackground: colours.size,
      /* On the axis the viewport constrains, the board should reach nearly from
         edge to edge: that is what "framed to fit" means. */
      constrainedFraction: Math.max((maxX - minX) / rect.width, (maxY - minY) / rect.height),
    };
  }, grid);
}

/* Ask what is drawn at coordinates the level itself names: every road cell, every
   build site, the middle of the river, and one plain land cell. This is the
   check that the picture and the content agree, rather than merely that the
   picture is not blank. */
async function readSurfaces(page) {
  return page.evaluate(() => {
    const runtime = window.__SAKARTVELO_RUNTIME__;
    const data = window.SakartveloData;
    const level = runtime.level();

    const road = Array.from(data.pathCells(level)).map((key) => key.split(',').map(Number));
    const points = [];
    const labels = [];
    for (const [c, r] of road) {
      points.push(runtime.toScreen(c + 0.5, r + 0.5));
      labels.push('road ' + c + ',' + r);
    }
    for (const [c, r] of level.plinths) {
      points.push(runtime.toScreen(c + 0.5, r + 0.5));
      labels.push('plinth ' + c + ',' + r);
    }
    points.push(runtime.toScreen((level.river.x0 + level.river.x1) / 2, level.grid.rows / 2));
    labels.push('river');
    points.push(runtime.toScreen(5.5, 9.5));
    labels.push('land 5,9');

    const rgb = runtime.readPixels(points.map((p) => [p.x, p.y]));
    if (!rgb) return null;

    const background = [20, 17, 12];
    const samples = labels.map((label, i) => ({
      label,
      rgb: rgb[i],
      background: rgb[i][0] === background[0] && rgb[i][1] === background[1] && rgb[i][2] === background[2],
    }));
    const roadCount = road.length;
    const plinthCount = level.plinths.length;
    return {
      samples,
      road: rgb.slice(0, roadCount),
      river: rgb[roadCount + plinthCount],
      land: rgb[roadCount + plinthCount + 1],
    };
  });
}

async function readProjection(page) {
  return page.evaluate(() => {
    const runtime = window.__SAKARTVELO_RUNTIME__;
    const canvas = document.getElementById('game-canvas');
    const rect = canvas.getBoundingClientRect();

    const points = [[0.25, 0.3], [0.5, 0.5], [0.75, 0.7], [0.1, 0.9], [0.9, 0.1]];
    let worst = 0;
    for (const [fx, fy] of points) {
      const px = rect.width * fx;
      const py = rect.height * fy;
      const world = runtime.ground(px, py);
      const back = runtime.toScreen(world.x, world.y);
      worst = Math.max(worst, Math.hypot(back.x - px, back.y - py));
    }

    const bounds = runtime.geometry().staticMesh.bounds();
    const u = runtime.unitsPerMetre();
    const centre = runtime.toScreen(
      (bounds.minX + bounds.maxX) / 2 / u,
      (bounds.minZ + bounds.maxZ) / 2 / u,
      (bounds.minY + bounds.maxY) / 2 / u
    );

    const level = runtime.level();
    return {
      worst,
      centre,
      cssWidth: rect.width,
      cssHeight: rect.height,
      /* Sim x must increase to the right, sim y must increase DOWN the screen,
         and height must rise. These three are the coordinate contract. */
      right: runtime.toScreen(1, 5).x - runtime.toScreen(0, 5).x,
      down: runtime.toScreen(5, 6).y - runtime.toScreen(5, 5).y,
      up: runtime.toScreen(5, 5, 0).y - runtime.toScreen(5, 5, 1).y,
      plinths: level.plinths.map(([c, r]) => {
        const p = runtime.toScreen(c + 0.5, r + 0.5);
        return { col: c, row: r, x: p.x, y: p.y };
      }),
    };
  });
}

async function readRiverMotion(page) {
  return page.evaluate(() => {
    const runtime = window.__SAKARTVELO_RUNTIME__;
    const canvas = document.getElementById('game-canvas');
    const rect = canvas.getBoundingClientRect();
    const level = runtime.level();

    runtime.renderAt(0);
    const a = runtime.probe(16);
    runtime.renderAt(2.5);
    const b = runtime.probe(16);
    if (!a || !b) return null;

    const scaleX = rect.width / a.width;
    const scaleY = rect.height / a.height;
    const changed = [];
    for (let i = 0; i < a.samples.length; i++) {
      const sa = a.samples[i];
      const sb = b.samples[i];
      if (sa.rgb.join(',') !== sb.rgb.join(',')) {
        const world = runtime.ground((sa.px + 0.5) * scaleX, (sa.top + 0.5) * scaleY);
        changed.push({ x: world.x, y: world.y });
      }
    }
    return { total: a.samples.length, changed, riverX0: level.river.x0, riverX1: level.river.x1 };
  });
}

/* ------------------------------------------------------------- scenarios -- */

async function runAspectScenario(browser, base, recorder, label, viewport) {
  const sink = { consoleErrors: [], failedRequests: [], badResponses: [] };
  const { context, page } = await openPage(browser, base, viewport, sink);

  try {
    const state = await readState(page);

    recorder.expect(label + ': page loads with no console errors',
      sink.consoleErrors.length === 0, sink.consoleErrors.join(' | '));
    recorder.expect(label + ': no failed requests',
      sink.failedRequests.length === 0, sink.failedRequests.join(' | '));
    recorder.expect(label + ': no 4xx/5xx responses',
      sink.badResponses.length === 0, sink.badResponses.join(' | '));
    recorder.expect(label + ': boot was not refused',
      !!state.boot && state.boot.refused === false, state.boot ? String(state.boot.reason) : 'no record');
    recorder.expect(label + ': a scene was created',
      !!state.boot && state.boot.sceneCreated === true, '');
    recorder.expect(label + ': the runtime handle is published',
      state.hasRuntime === true, '');
    recorder.expect(label + ': game surface is visible',
      state.gameVisible === true, '');
    recorder.expect(label + ': refusal surface is hidden',
      state.refusalVisible === false, '');

    /* The backing store must be the quality table's answer, not whatever the
       canvas happened to be left at. */
    const expected = await page.evaluate(() => {
      const canvas = document.getElementById('game-canvas');
      const rect = canvas.getBoundingClientRect();
      const profile = window.SakartveloQuality.resolve(window.__SAKARTVELO_RUNTIME__.quality());
      return window.SakartveloQuality.backingSize(profile, rect.width, rect.height, window.devicePixelRatio || 1);
    });
    recorder.expect(label + ': backing store matches the quality profile',
      state.backingWidth === expected.width && state.backingHeight === expected.height,
      'canvas ' + state.backingWidth + 'x' + state.backingHeight + ', profile ' + expected.width + 'x' + expected.height);
    recorder.expect(label + ': backing store keeps the CSS aspect (no stretching)',
      Math.abs((state.backingWidth / state.backingHeight) - (state.cssWidth / state.cssHeight)) < 0.02,
      state.backingWidth + 'x' + state.backingHeight + ' vs css ' + state.cssWidth + 'x' + state.cssHeight);

    await page.waitForFunction(() => window.__SAKARTVELO_RUNTIME__.frames() >= 3, null, { timeout: 15000 });
    const after = await readState(page);
    recorder.expect(label + ': frames are being painted',
      after.frames >= 3, 'frames=' + after.frames);
    recorder.expect(label + ': static geometry was uploaded exactly once',
      !!after.stats && after.stats.staticUploads === 1,
      after.stats ? 'uploads=' + after.stats.staticUploads : 'no stats');
    recorder.expect(label + ': the board has geometry',
      !!after.stats && after.stats.staticVertices > 0,
      after.stats ? 'vertices=' + after.stats.staticVertices : 'no stats');

    /* ---- pixels ---- */
    const shot = await analyseProbe(page, 16);
    recorder.expect(label + ': a framebuffer read succeeded',
      !!shot.probe, shot.probe ? '' : 'probe returned null');
    if (!shot.probe) return;

    recorder.expect(label + ': nothing is drawn outside the outline',
      shot.outside > 0 && shot.outsideNonBackground === 0,
      'outside=' + shot.outside + ' nonBackgroundOutside=' + shot.outsideNonBackground);
    recorder.expect(label + ': the board is drawn everywhere the world says there is board',
      shot.worldInside > 0 && shot.worldInsideBackground === 0,
      'inWorld=' + shot.worldInside + ' backgroundInWorld=' + shot.worldInsideBackground);
    /* The outline's bounding rectangle is NOT completely covered, and that is
       expected rather than tolerated: the river is sunk below the cliffs, so the
       corner above its far end is empty. The bound below is what keeps that
       corner from quietly growing into a missing chunk of board. */
    recorder.expect(label + ': the board covers nearly all of its own outline',
      shot.inside > 0 && shot.insideBackground / shot.inside <= 0.15,
      'covered ' + (shot.inside - shot.insideBackground) + ' of ' + shot.inside +
      ' samples inside the outline');
    recorder.expect(label + ': the board is not one flat colour',
      shot.distinctNonBackground >= 6,
      'distinct drawn colours=' + shot.distinctNonBackground);
    recorder.expect(label + ': the outline is inside the viewport',
      shot.silhouette.minX >= -0.5 && shot.silhouette.maxX <= shot.cssWidth + 0.5 &&
      shot.silhouette.minY >= -0.5 && shot.silhouette.maxY <= shot.cssHeight + 0.5,
      'outline ' + JSON.stringify(shot.silhouette) + ' in ' + shot.cssWidth + 'x' + shot.cssHeight);
    recorder.expect(label + ': the board is framed to fit — it reaches across the constrained axis',
      shot.constrainedFraction >= 0.9,
      'constrained axis fraction=' + shot.constrainedFraction.toFixed(3));

    /* ---- the picture and the content agree ---- */
    const surfaces = await readSurfaces(page);
    recorder.expect(label + ': authoritative points could be read back',
      !!surfaces, surfaces ? '' : 'readPixels returned null');
    if (surfaces) {
      const blank = surfaces.samples.filter((s) => s.background);
      recorder.expect(label + ': road, build sites, river and land are drawn where the level says',
        blank.length === 0,
        blank.length === 0
          ? surfaces.samples.length + ' points checked'
          : 'blank at: ' + JSON.stringify(blank.map((s) => s.label)));
      const land = surfaces.land.join(',');
      recorder.expect(label + ': the river is distinguishable from the land around it',
        surfaces.river.join(',') !== land,
        'river ' + surfaces.river.join(',') + ' vs land ' + land);
      recorder.expect(label + ': the road is distinguishable from the land around it',
        surfaces.road.some((rgb) => rgb.join(',') !== land),
        'road samples=' + surfaces.road.length);
    }

    /* ---- projection ---- */
    const projection = await readProjection(page);
    recorder.expect(label + ': screen to world to screen round-trips within half a pixel',
      projection.worst < 0.5, 'worst error=' + projection.worst.toFixed(6) + 'px');
    recorder.expect(label + ': the board centre projects to the canvas centre',
      Math.abs(projection.centre.x - projection.cssWidth / 2) < 1 &&
      Math.abs(projection.centre.y - projection.cssHeight / 2) < 1,
      'centre ' + projection.centre.x.toFixed(2) + ',' + projection.centre.y.toFixed(2) +
      ' vs ' + (projection.cssWidth / 2).toFixed(2) + ',' + (projection.cssHeight / 2).toFixed(2));
    recorder.expect(label + ': sim x increases to the right',
      projection.right > 0, 'dx=' + projection.right.toFixed(3));
    recorder.expect(label + ': sim y increases down the screen',
      projection.down > 0, 'dy=' + projection.down.toFixed(3));
    recorder.expect(label + ': height rises up the screen',
      projection.up > 0, 'dy=' + projection.up.toFixed(3));

    /* ---- reachability of the build sites ---- */
    const offScreen = projection.plinths.filter((p) =>
      p.x < 8 || p.x > projection.cssWidth - 8 || p.y < 8 || p.y > projection.cssHeight - 8);
    recorder.expect(label + ': every build site is on screen',
      projection.plinths.length > 0 && offScreen.length === 0,
      offScreen.length === 0
        ? projection.plinths.length + ' plinths on screen'
        : 'off screen: ' + JSON.stringify(offScreen));

    /* ---- the only moving surface ---- */
    const motion = await readRiverMotion(page);
    recorder.expect(label + ': the river animates between two moments',
      !!motion && motion.changed.length > 0,
      motion ? 'changed=' + motion.changed.length + ' of ' + motion.total : 'no probe');
    if (motion) {
      recorder.expect(label + ': motion is bounded — not the whole frame',
        motion.changed.length < motion.total,
        'changed=' + motion.changed.length + ' of ' + motion.total);
      /* The river surface starts a little under the bank, so the corridor is
         slightly wider than the level's own river extent. */
      const strays = motion.changed.filter((p) =>
        p.x < motion.riverX0 - 0.15 || p.x > motion.riverX1 + 0.05);
      recorder.expect(label + ': only the river moves — nothing else reads the clock',
        strays.length === 0,
        strays.length === 0 ? '' : 'changed outside the river: ' + JSON.stringify(strays.slice(0, 6)));
    }
  } finally {
    await context.close();
  }
}

async function runContextLossScenario(browser, base, recorder) {
  const sink = { consoleErrors: [], failedRequests: [], badResponses: [] };
  const { context, page } = await openPage(browser, base, { width: 412, height: 892 }, sink);

  try {
    await page.waitForFunction(() => window.__SAKARTVELO_RUNTIME__.frames() >= 3, null, { timeout: 15000 });

    const hasExtension = await page.evaluate(() => {
      const gl = document.getElementById('game-canvas').getContext('webgl2');
      const extension = gl && gl.getExtension('WEBGL_lose_context');
      if (!extension) return false;
      window.__sakartveloLose = extension;
      return true;
    });
    recorder.expect('C: the browser can simulate a lost context',
      hasExtension === true, hasExtension ? '' : 'WEBGL_lose_context is unavailable');

    if (!hasExtension) return;

    async function lose() {
      await page.evaluate(() => window.__sakartveloLose.loseContext());
      await page.waitForFunction(() => window.__SAKARTVELO_RUNTIME__.lost() === true, null, { timeout: 10000 });
    }
    async function restore() {
      await page.evaluate(() => window.__sakartveloLose.restoreContext());
      await page.waitForFunction(() => window.__SAKARTVELO_RUNTIME__.lost() === false, null, { timeout: 10000 });
    }

    /* Wait for a frame painted AFTER the restore, with geometry uploaded.

       The baseline is read once the context is live again. Reading it before the
       loss would be a race: a frame painted in the gap between the read and the
       loss would satisfy the wait without anything having been redrawn, and the
       probe would then read an empty buffer. */
    async function settleAfterRestore() {
      const baseline = (await readState(page)).frames;
      await page.waitForFunction(
        (before) => {
          const runtime = window.__SAKARTVELO_RUNTIME__;
          const stats = runtime.stats();
          return runtime.frames() > before && !!stats && stats.staticVertices > 0;
        },
        baseline,
        { timeout: 15000 }
      );
    }

    /* ---- first loss ---- */
    await lose();
    let state = await readState(page);
    recorder.expect('C: a lost context is reported as lost',
      state.lost === true && state.recovery.state === 'lost', JSON.stringify(state.recovery));
    recorder.expect('C: the loss suspended drawing exactly once',
      state.recovery.suspensions === 1, 'suspensions=' + state.recovery.suspensions);

    const framesAtLoss = state.frames;
    await page.waitForTimeout(250);
    state = await readState(page);
    recorder.expect('C: no frame is painted while the context is lost',
      state.frames === framesAtLoss, 'frames ' + framesAtLoss + ' -> ' + state.frames);

    await restore();
    await settleAfterRestore();
    state = await readState(page);
    recorder.expect('C: the first restore resumes drawing',
      state.lost === false && state.recovery.restores === 1, JSON.stringify(state.recovery));
    /* The counter belongs to a presentation object, and a restore builds a new
       one — every GL object died with the old context. So the claim being made
       is "this fresh presentation uploaded the board exactly once", which is
       what proves the geometry was re-sent rather than left pointing at dead
       buffers. */
    recorder.expect('C: geometry is uploaded again after a restore',
      !!state.stats && state.stats.staticUploads === 1 && state.stats.staticVertices > 0,
      state.stats
        ? 'uploads=' + state.stats.staticUploads + ' vertices=' + state.stats.staticVertices
        : 'no stats');

    let shot = await analyseProbe(page, 12);
    recorder.expect('C: the board still renders after the first restore',
      !!shot.probe && shot.worldInside > 0 && shot.worldInsideBackground === 0 &&
      shot.outsideNonBackground === 0,
      shot.probe
        ? 'inWorld=' + shot.worldInside + ' backgroundInWorld=' + shot.worldInsideBackground +
          ' nonBackgroundOutside=' + shot.outsideNonBackground
        : 'probe null');

    /* ---- second loss ---- */
    await lose();
    await restore();
    await settleAfterRestore();
    state = await readState(page);
    recorder.expect('C: the second restore resumes drawing',
      state.lost === false && state.recovery.restores === 2, JSON.stringify(state.recovery));

    shot = await analyseProbe(page, 12);
    recorder.expect('C: the board still renders after the second restore',
      !!shot.probe && shot.worldInside > 0 && shot.worldInsideBackground === 0 &&
      shot.outsideNonBackground === 0,
      shot.probe
        ? 'inWorld=' + shot.worldInside + ' backgroundInWorld=' + shot.worldInsideBackground +
          ' nonBackgroundOutside=' + shot.outsideNonBackground
        : 'probe null');

    /* ---- third loss: the limit ---- */
    await lose();
    await page.evaluate(() => window.__sakartveloLose.restoreContext());
    await page.waitForFunction(() => window.__SAKARTVELO_RUNTIME__.failed() === true, null, { timeout: 10000 });
    state = await readState(page);

    recorder.expect('C: a third restore is refused rather than looped',
      state.failed === true && state.recovery.state === 'failed' &&
      state.recovery.reason === 'restore-limit', JSON.stringify(state.recovery));
    recorder.expect('C: the restore count stopped at the limit',
      state.recovery.restores === 2, 'restores=' + state.recovery.restores);
    recorder.expect('C: the failure reached the player — refusal surface is visible',
      state.refusalVisible === true, '');
    recorder.expect('C: the game surface is hidden after the failure',
      state.gameVisible === false, '');
    recorder.expect('C: the failure sentence is present and says what to do',
      /reloa/i.test(state.refusalMessage) && state.refusalMessage.trim().length > 0,
      JSON.stringify(state.refusalMessage));
    recorder.expect('C: the refusal records its reason for diagnosis',
      state.refusalReason === 'graphics-context-lost', String(state.refusalReason));
    recorder.expect('C: no frame is painted after the failure',
      (await page.evaluate(() => window.__SAKARTVELO_RUNTIME__.probe(4))) === null,
      'probe must refuse once the renderer has failed');
    recorder.expect('C: no uncaught page error was thrown on the way',
      sink.consoleErrors.filter((e) => e.startsWith('pageerror')).length === 0,
      sink.consoleErrors.join(' | '));
  } finally {
    await context.close();
  }
}

/* Every material kind, drawn with the SAME pigment, on a throwaway surface.

   If the shader chose a surface by its colour, all seven would come out
   identical. If it honours the kind that travels per vertex — the geometry
   contract's central promise — they will not. This is the one place that promise
   is checked by execution rather than by reading the GLSL.

   The probe surface is a second context, created here and never by shipped code:
   it exists so the board's own context is not disturbed. */
async function runMaterialKindScenario(browser, base, recorder) {
  const sink = { consoleErrors: [], failedRequests: [], badResponses: [] };
  const { context, page } = await openPage(browser, base, { width: 412, height: 892 }, sink);

  try {
    const result = await page.evaluate(() => {
      const Mesh = window.SakartveloMesh.Mesh;
      const KIND = window.SakartveloData.KIND;
      const canvas = document.createElement('canvas');
      const gl = canvas.getContext('webgl2', window.SakartveloCapability.CONTEXT_ATTRIBUTES);
      if (!gl) return { error: 'the browser would not create a probe context' };

      const present = window.SakartveloPresentation.create(canvas, { gl, quality: 'high' });
      const pigment = [0.5, 0.5, 0.5];
      const names = Object.keys(KIND);
      const mesh = new Mesh();
      const centres = [];
      names.forEach((name, i) => {
        const x0 = -3.5 + i;
        mesh.quad(
          [x0, 0, -0.5], [x0, 0, 0.5], [x0 + 1, 0, 0.5], [x0 + 1, 0, -0.5],
          pigment, KIND[name], [0, 1, 0]
        );
        centres.push([x0 + 0.5, 0]);
      });

      present.setStatic(mesh);
      present.resize({ width: 64, height: 64 });
      present.fit(mesh.bounds(), { tilt: 0 });
      const vp = present.camera();
      const points = centres.map(([x, z]) => {
        const p = window.SakartveloProjection.screen(vp, 64, 64, x, z);
        return [p.x, p.y];
      });
      const rgb = present.readPixels(points);
      if (!rgb) return { error: 'the probe context would not read back' };
      return { names, rgb, pigment, error: null };
    });

    recorder.expect('E: a probe surface could be created', !result.error, result.error || '');
    if (result.error) return;

    const byName = {};
    result.names.forEach((name, i) => { byName[name] = result.rgb[i]; });
    const key = (rgb) => rgb.join(',');
    const distinct = new Set(result.rgb.map(key));

    recorder.expect('E: one pigment under seven kinds is not seven identical surfaces',
      distinct.size >= 5, 'distinct=' + distinct.size + ' of ' + result.rgb.length);
    recorder.expect('E: metal is not shaded as a default surface',
      key(byName.METAL) !== key(byName.DEFAULT),
      'metal ' + key(byName.METAL) + ' vs default ' + key(byName.DEFAULT));
    recorder.expect('E: an unlit surface ignores the light and returns its pigment',
      key(byName.UNLIT) !== key(byName.DEFAULT) &&
      byName.UNLIT[0] === byName.UNLIT[1] && byName.UNLIT[1] === byName.UNLIT[2] &&
      Math.abs(byName.UNLIT[0] - 128) <= 2,
      'unlit ' + key(byName.UNLIT) + ' for a pigment of 0.5');
    recorder.expect('E: cloth wraps its light rather than stopping at the terminator',
      key(byName.CLOTH) !== key(byName.DEFAULT),
      'cloth ' + key(byName.CLOTH) + ' vs default ' + key(byName.DEFAULT));
    recorder.expect('E: no page error was raised while probing the shader',
      sink.consoleErrors.filter((e) => e.startsWith('pageerror')).length === 0,
      sink.consoleErrors.join(' | '));
  } finally {
    await context.close();
  }
}

async function run() {
  const pw = loadPlaywright();
  if (!pw) {
    return { available: false, reason: 'playwright is not installed', checks: [], failures: [] };
  }

  const recorder = makeRecorder();
  const { server, port } = await listen(0);
  const base = 'http://127.0.0.1:' + port + '/game.html';

  let browser = null;
  try {
    browser = await pw.chromium.launch({
      headless: true,
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    });
  } catch (error) {
    server.close();
    return {
      available: false,
      reason: 'chromium could not launch: ' + String((error && error.message) || error),
      checks: [],
      failures: [],
    };
  }

  try {
    await runAspectScenario(browser, base, recorder, 'A portrait', { width: 412, height: 892 });
    await runAspectScenario(browser, base, recorder, 'B landscape', { width: 892, height: 412 });
    await runContextLossScenario(browser, base, recorder);
    await runMaterialKindScenario(browser, base, recorder);
  } finally {
    await browser.close();
    server.close();
  }

  return {
    available: true,
    reason: null,
    checks: recorder.checks,
    failures: recorder.checks.filter((c) => !c.ok),
  };
}

module.exports = { run };

if (require.main === module) {
  run().then((result) => {
    if (!result.available) {
      console.error('render suite unavailable: ' + result.reason);
      process.exit(1);
    }
    for (const check of result.checks) {
      console.log((check.ok ? '  ok   ' : '  FAIL ') + check.name + (check.detail ? '  — ' + check.detail : ''));
    }
    console.log('');
    console.log(result.failures.length === 0
      ? 'OK — ' + result.checks.length + ' render checks passed'
      : 'FAILED — ' + result.failures.length + ' of ' + result.checks.length + ' render checks');
    process.exit(result.failures.length === 0 ? 0 : 1);
  }).catch((error) => {
    console.error('render suite crashed: ' + String((error && error.stack) || error));
    process.exit(1);
  });
}
