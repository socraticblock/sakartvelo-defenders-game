#!/usr/bin/env node
/* =============================================================================
   Sakartvelo Defenders remaster — boot browser suite
   -----------------------------------------------------------------------------
   The checks that turn the boot lints in tools/verify.js into evidence.

   A regex over our own source proves a string is present. It does not prove a
   player reaches the refusal. This suite loads the real page in real Chromium
   and asserts the observable outcome: the boot record, the DOM, and — for the
   refusal — that the fault was actually REACHED by defeating the probe rather
   than by asserting a flag.

   Scenarios
     A  normal boot            WebGL2 available -> context acquired, canvas sized
     B  WebGL2 denied          getContext('webgl2') returns null -> plain refusal
     C  capability unavailable the probe script does not load -> load-error refusal

   Usage:  node tools/boot-browser-test.js
   Requires: playwright + chromium. See tools/verify.js for the skip/fail policy.
   ========================================================================== */
'use strict';

const path = require('node:path');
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

async function readState(page) {
  return page.evaluate(() => {
    const boot = window.__SAKARTVELO_BOOT__ || null;
    const canvas = document.getElementById('game-canvas');
    const game = document.getElementById('screen-game');
    const refusal = document.getElementById('screen-refusal');
    const message = document.getElementById('refusal-message');
    const visible = (el) => !!el && !el.hasAttribute('hidden');
    const rect = canvas ? canvas.getBoundingClientRect() : null;
    return {
      boot,
      canvasPresent: !!canvas,
      canvasWidth: rect ? Math.round(rect.width) : 0,
      canvasHeight: rect ? Math.round(rect.height) : 0,
      gameVisible: visible(game),
      refusalVisible: visible(refusal),
      refusalMessage: message ? message.textContent : '',
      refusalRole: refusal ? refusal.getAttribute('role') : null,
      refusalReasonAttr: refusal ? refusal.getAttribute('data-reason') : null,
      // What the document itself declares, so the boot record's claim about the
      // script order can be checked against the markup rather than against a
      // literal copied into this file.
      domScripts: Array.prototype.map.call(
        document.querySelectorAll('script[src]'),
        (s) => s.getAttribute('src')
      ),
      // An independent witness that a webgl2 context really exists on the
      // canvas, rather than trusting the boot record's own claim.
      contextWitness: canvas ? canvas.getContext('webgl2') !== null : false,
    };
  });
}

async function run() {
  const pw = loadPlaywright();
  if (!pw) {
    return {
      available: false,
      reason: 'playwright is not installed',
      checks: [],
      failures: [],
    };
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
    /* ---------------------------------------------------------- scenario A */
    {
      const context = await browser.newContext({ viewport: { width: 412, height: 892 } });
      const page = await context.newPage();
      const sink = { consoleErrors: [], failedRequests: [], badResponses: [] };
      attachDiagnostics(page, sink);

      await page.goto(base, { waitUntil: 'load' });
      await page.waitForFunction(() => !!window.__SAKARTVELO_BOOT__, null, { timeout: 10000 });
      const state = await readState(page);

      recorder.expect('A: page loads with no console errors',
        sink.consoleErrors.length === 0, sink.consoleErrors.join(' | '));
      recorder.expect('A: no failed requests',
        sink.failedRequests.length === 0, sink.failedRequests.join(' | '));
      recorder.expect('A: no 4xx/5xx responses',
        sink.badResponses.length === 0, sink.badResponses.join(' | '));
      recorder.expect('A: boot record is published and ready',
        !!state.boot && state.boot.ready === true, JSON.stringify(state.boot));
      recorder.expect('A: boot was not refused',
        !!state.boot && state.boot.refused === false, state.boot ? String(state.boot.reason) : 'no boot record');
      recorder.expect('A: canvas is present',
        state.canvasPresent === true, '');
      recorder.expect('A: canvas has a non-zero box',
        state.canvasWidth > 2 && state.canvasHeight > 2,
        state.canvasWidth + 'x' + state.canvasHeight);
      recorder.expect('A: canvas is taller than wide in a portrait viewport',
        state.canvasHeight > state.canvasWidth,
        state.canvasWidth + 'x' + state.canvasHeight);
      recorder.expect('A: game surface is visible',
        state.gameVisible === true, '');
      recorder.expect('A: refusal surface is hidden',
        state.refusalVisible === false, '');
      recorder.expect('A: boot record reports a WebGL2 context',
        !!state.boot && state.boot.webgl2 === true && state.boot.contextAcquired === true,
        state.boot ? 'webgl2=' + state.boot.webgl2 + ' acquired=' + state.boot.contextAcquired : 'no boot record');
      recorder.expect('A: independent witness confirms a webgl2 context on the canvas',
        state.contextWitness === true, '');
      recorder.expect('A: boot record names the renderer or reports null honestly',
        !!state.boot && (state.boot.renderer === null || typeof state.boot.renderer === 'string'),
        state.boot ? String(state.boot.renderer) : 'no boot record');
      recorder.expect('A: boot record lists the declared scripts in order',
        !!state.boot && Array.isArray(state.boot.scripts) &&
        state.boot.scripts.join(',') === state.domScripts.join(','),
        state.boot ? JSON.stringify(state.boot.scripts) : 'no boot record');

      await context.close();
    }

    /* ---------------------------------------------------------- scenario B */
    {
      const context = await browser.newContext({ viewport: { width: 412, height: 892 } });
      const page = await context.newPage();
      const sink = { consoleErrors: [], failedRequests: [], badResponses: [] };
      attachDiagnostics(page, sink);

      /* Defeat the probe before any script runs, so the refusal path is
         genuinely reached rather than merely declared. */
      await page.addInitScript(() => {
        const original = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
          if (String(type) === 'webgl2') return null;
          return original.call(this, type, ...rest);
        };
      });

      await page.goto(base, { waitUntil: 'load' });
      await page.waitForFunction(() => !!window.__SAKARTVELO_BOOT__, null, { timeout: 10000 });
      const state = await readState(page);

      recorder.expect('B: boot record is published and ready',
        !!state.boot && state.boot.ready === true, JSON.stringify(state.boot));
      recorder.expect('B: boot was refused',
        !!state.boot && state.boot.refused === true, '');
      recorder.expect('B: refusal reason is webgl2-unsupported',
        !!state.boot && state.boot.reason === 'webgl2-unsupported',
        state.boot ? String(state.boot.reason) : 'no boot record');
      recorder.expect('B: no context was claimed',
        !!state.boot && state.boot.contextAcquired === false, '');
      recorder.expect('B: game surface is hidden',
        state.gameVisible === false, 'game surface must not be reachable without WebGL2');
      recorder.expect('B: refusal surface is visible',
        state.refusalVisible === true, '');
      recorder.expect('B: refusal is announced to assistive technology',
        state.refusalRole === 'alert', String(state.refusalRole));
      recorder.expect('B: refusal sentence is present and non-empty',
        state.refusalMessage.trim().length > 0, JSON.stringify(state.refusalMessage));
      recorder.expect('B: refusal sentence matches the boot record',
        !!state.boot && state.refusalMessage === state.boot.sentence,
        JSON.stringify(state.refusalMessage));
      recorder.expect('B: refusal sentence names WebGL 2 and does not leak a stack trace',
        /WebGL 2/.test(state.refusalMessage) && !/at\s+\w+\s*\(/.test(state.refusalMessage),
        JSON.stringify(state.refusalMessage));
      recorder.expect('B: refusal surface records the reason for diagnosis',
        state.refusalReasonAttr === 'webgl2-unsupported', String(state.refusalReasonAttr));
      recorder.expect('B: the probe failure produced no page error',
        sink.consoleErrors.filter((e) => e.startsWith('pageerror')).length === 0,
        sink.consoleErrors.join(' | '));

      await context.close();
    }

    /* ---------------------------------------------------------- scenario C */
    {
      const context = await browser.newContext({ viewport: { width: 412, height: 892 } });
      const page = await context.newPage();
      const sink = { consoleErrors: [], failedRequests: [], badResponses: [] };
      attachDiagnostics(page, sink);

      /* A missing module is a load error, never a silent second path. */
      await page.route('**/js/3d/capability.js', (route) => route.abort());

      await page.goto(base, { waitUntil: 'load' });
      await page.waitForFunction(() => !!window.__SAKARTVELO_BOOT__, null, { timeout: 10000 });
      const state = await readState(page);

      recorder.expect('C: boot record is published and ready',
        !!state.boot && state.boot.ready === true, JSON.stringify(state.boot));
      recorder.expect('C: boot was refused',
        !!state.boot && state.boot.refused === true, '');
      recorder.expect('C: refusal reason is capability-module-missing',
        !!state.boot && state.boot.reason === 'capability-module-missing',
        state.boot ? String(state.boot.reason) : 'no boot record');
      recorder.expect('C: game surface is hidden',
        state.gameVisible === false, '');
      recorder.expect('C: refusal surface is visible with a sentence',
        state.refusalVisible === true && state.refusalMessage.trim().length > 0,
        JSON.stringify(state.refusalMessage));
      recorder.expect('C: a missing module did not produce an uncaught page error',
        sink.consoleErrors.filter((e) => e.startsWith('pageerror')).length === 0,
        sink.consoleErrors.join(' | '));

      await context.close();
    }

    /* ---------------------------------------------------------- scenario D */
    {
      const context = await browser.newContext({ viewport: { width: 412, height: 892 } });
      const page = await context.newPage();
      const sink = { consoleErrors: [], failedRequests: [], badResponses: [] };
      attachDiagnostics(page, sink);

      /* Boot depends on nine modules now, not one. Any of them failing to load
         must reach the player as a refusal rather than as a blank canvas or a
         half-built board — so a different module is defeated here, to show the
         check is general and not a special case for the capability probe. */
      await page.route('**/js/3d/terrain.js', (route) => route.abort());

      await page.goto(base, { waitUntil: 'load' });
      await page.waitForFunction(() => !!window.__SAKARTVELO_BOOT__, null, { timeout: 10000 });
      const state = await readState(page);

      recorder.expect('D: boot was refused',
        !!state.boot && state.boot.refused === true, '');
      recorder.expect('D: refusal reason is module-missing',
        !!state.boot && state.boot.reason === 'module-missing',
        state.boot ? String(state.boot.reason) : 'no boot record');
      recorder.expect('D: the record names the module that failed to load',
        !!state.boot && state.boot.missingModule === 'js/3d/terrain.js',
        state.boot ? String(state.boot.missingModule) : 'no boot record');
      recorder.expect('D: game surface is hidden',
        state.gameVisible === false, '');
      recorder.expect('D: refusal surface is visible with a sentence',
        state.refusalVisible === true && state.refusalMessage.trim().length > 0,
        JSON.stringify(state.refusalMessage));
      recorder.expect('D: no scene was claimed',
        !!state.boot && state.boot.sceneCreated === false, '');
      recorder.expect('D: a missing module did not produce an uncaught page error',
        sink.consoleErrors.filter((e) => e.startsWith('pageerror')).length === 0,
        sink.consoleErrors.join(' | '));

      await context.close();
    }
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
      console.error('browser suite unavailable: ' + result.reason);
      process.exit(1);
    }
    for (const check of result.checks) {
      console.log((check.ok ? '  ok   ' : '  FAIL ') + check.name + (check.detail ? '  — ' + check.detail : ''));
    }
    console.log('');
    console.log(result.failures.length === 0
      ? 'OK — ' + result.checks.length + ' browser checks passed'
      : 'FAILED — ' + result.failures.length + ' of ' + result.checks.length + ' browser checks');
    process.exit(result.failures.length === 0 ? 0 : 1);
  }).catch((error) => {
    console.error('browser suite crashed: ' + String((error && error.stack) || error));
    process.exit(1);
  });
}
