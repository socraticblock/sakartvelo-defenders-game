#!/usr/bin/env node
/* =============================================================================
   Sakartvelo Defenders remaster — the gate
   -----------------------------------------------------------------------------
   Runs every check this project has, and reports three numbers: checks,
   failures and SKIPS. Skips are not passes. A run with zero failures and one
   skip is RED.

   That rule exists because of the project this one was ported from. Its CI ran
   `npm run lint` and `npm test` — neither of which existed — and swallowed both
   with `|| echo`, with typecheck marked continue-on-error. Its pipeline's real
   contract was "it bundles". This gate must never degrade into that, so a check
   that did not run cannot be reported as a pass.

   Usage
     node tools/verify.js              structure, dependency ban, docs, boot lints
     node tools/verify.js --browser    also run the browser suites (required for green)
     SAKARTVELO_BROWSER_REQUIRED=1 node tools/verify.js    equivalent

   Exit: 0 only when failures === 0 AND skips === 0.
   ========================================================================== */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const BROWSER_REQUIRED =
  process.env.SAKARTVELO_BROWSER_REQUIRED === '1' ||
  process.argv.includes('--browser');

/* ------------------------------------------------------------- recording -- */

const checks = [];
function record(category, name, ok, detail, kind) {
  checks.push({ category, name, ok: !!ok, detail: detail || '', kind: kind || 'check' });
}
function pass(category, name, detail) { record(category, name, true, detail); }
function fail(category, name, detail) { record(category, name, false, detail); }
function skip(category, name, detail) { record(category, name, false, detail, 'skip'); }
function expect(category, name, condition, detail) {
  if (condition) pass(category, name, detail); else fail(category, name, detail || 'condition was false');
}

/* ------------------------------------------------------------------ utils -- */

const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');
const exists = (p) => { try { fs.statSync(p); return true; } catch (_) { return false; } };
const read = (p) => fs.readFileSync(p, 'utf8');

function walk(dir, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

function scriptsIn(html) {
  const out = [];
  const re = /<script\b([^>]*)>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const attrs = m[1];
    const src = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(attrs);
    const type = /\btype\s*=\s*["']([^"']+)["']/i.exec(attrs);
    out.push({ src: src ? src[1] : null, type: type ? type[1] : null, raw: attrs });
  }
  return out;
}

/* ================================================================= checks === */

function checkStructure() {
  const C = 'structure';

  const [major, minor] = process.versions.node.split('.').map((n) => parseInt(n, 10));
  expect(C, 'node version satisfies the engine requirement (>= 22.5)',
    major > 22 || (major === 22 && minor >= 5), 'running ' + process.versions.node);

  const required = [
    'AGENTS.md',
    'docs/INDEX.md',
    'docs/UNIFIED-3D-BASELINE.md',
    'docs/engineering/VERIFICATION.md',
    'tools/docs-check.js',
    'tools/verify.js',
    'tools/serve.js',
    'tools/check.js',
    'tools/boot-browser-test.js',
    'tools/render-browser-test.js',
    'tools/mesh-test.js',
    'tools/projection-test.js',
    'tools/data-test.js',
    'tools/terrain-test.js',
    'game.html',
    'js/data.js',
    'js/main.js',
    'js/3d/capability.js',
    'js/3d/mesh.js',
    'js/3d/projection.js',
    'js/3d/quality.js',
    'js/3d/context-recovery.js',
    'js/3d/terrain.js',
    'js/3d/native-presentation.js',
    'js/3d/scene.js',
  ];
  for (const file of required) {
    const full = path.join(ROOT, file);
    expect(C, 'required file exists: ' + file, exists(full), exists(full) ? '' : 'missing');
  }

  expect(C, 'no dist/ directory exists (this project has no build output)',
    !exists(path.join(ROOT, 'dist')),
    exists(path.join(ROOT, 'dist')) ? 'dist/ exists — a build step was introduced' : '');
}

function checkDependencyBan() {
  const C = 'dependency-ban';

  /* Import or require of a rendering/engine library, or use of a library global.
     `pc` is deliberately absent from the global list: PlayCanvas exposes `pc` as
     a global, but a ban on `pc.` would fire on any variable named `pc` — and a
     gate that cries wolf is a gate someone eventually weakens. PlayCanvas is
     still banned as an import, which is how it would actually arrive. */
  const bannedModule = /(?:from|import|require)\s*\(?\s*['"][^'"]*\b(three|babylonjs|babylon|playcanvas|regl|ogl|gl-matrix|glmatrix|pixi|phaser)\b[^'"]*['"]/i;
  const bannedGlobal = /\b(THREE|BABYLON|PIXI|Phaser)\s*\./;

  const jsDir = path.join(ROOT, 'js');
  const files = exists(jsDir) ? walk(jsDir, []).filter((f) => f.endsWith('.js')) : [];

  for (const file of files) {
    const text = read(file);
    const m1 = bannedModule.exec(text);
    expect(C, 'no engine library imported in ' + rel(file), !m1, m1 ? 'matched: ' + m1[0] : '');
    const m2 = bannedGlobal.exec(text);
    expect(C, 'no engine library global used in ' + rel(file), !m2, m2 ? 'matched: ' + m2[0] : '');
  }

  /* game.html: every script is a relative path inside this repository. */
  const htmlPath = path.join(ROOT, 'game.html');
  if (exists(htmlPath)) {
    const html = read(htmlPath);
    const scripts = scriptsIn(html);

    expect(C, 'game.html declares at least one script', scripts.length > 0, scripts.length + ' script tags');

    for (const script of scripts) {
      if (!script.src) {
        fail(C, 'game.html has an inline script', 'inline scripts are not declared owners: ' + script.raw.trim());
        continue;
      }
      const remote = /^[a-z][a-z0-9+.-]*:/i.test(script.src) || script.src.startsWith('//');
      expect(C, 'script is not remote: ' + script.src, !remote, remote ? 'remote script' : '');
      const resolved = path.resolve(ROOT, script.src.split('?')[0].split('#')[0]);
      const inside = resolved.startsWith(ROOT + path.sep);
      expect(C, 'script resolves inside the repository: ' + script.src, inside, rel(resolved));
      expect(C, 'script file exists: ' + script.src, exists(resolved), exists(resolved) ? '' : 'missing');
    }

    expect(C, 'game.html has no import map',
      !/<script[^>]+type\s*=\s*["']importmap["']/i.test(html), '');
    expect(C, 'game.html has no module script',
      !/<script[^>]+type\s*=\s*["']module["']/i.test(html), '');
    expect(C, 'game.html has no remote stylesheet',
      !/<link[^>]+rel\s*=\s*["']stylesheet["'][^>]+href\s*=\s*["'](?:[a-z]+:)?\/\//i.test(html), '');
    expect(C, 'game.html has no remote image or font',
      !/<(?:img|link)[^>]+(?:src|href)\s*=\s*["'](?:[a-z]+:)?\/\//i.test(html), '');
  }

  /* package.json: no runtime dependency at all; dev tooling only, and never
     referenced by anything the browser loads. */
  const pkgPath = path.join(ROOT, 'package.json');
  if (!exists(pkgPath)) {
    pass(C, 'no package.json (nothing to depend on)', '');
  } else {
    const pkg = JSON.parse(read(pkgPath));
    const runtime = Object.keys(pkg.dependencies || {});
    expect(C, 'package.json declares no runtime dependencies',
      runtime.length === 0, runtime.join(', '));
    const peer = Object.keys(pkg.peerDependencies || {});
    expect(C, 'package.json declares no peer dependencies', peer.length === 0, peer.join(', '));

    const dev = Object.keys(pkg.devDependencies || {});
    for (const name of dev) {
      const referenced = files.some((f) => read(f).includes("'" + name + "'") || read(f).includes('"' + name + '"'));
      expect(C, 'dev dependency is not referenced by shipped code: ' + name, !referenced, '');
    }
  }
}

function checkDocs() {
  const C = 'documentation';
  const result = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'docs-check.js')], {
    cwd: ROOT, encoding: 'utf8',
  });
  const out = String(result.stdout || '') + String(result.stderr || '');
  expect(C, 'tools/docs-check.js passes', result.status === 0,
    result.status === 0 ? '' : out.trim().split('\n').slice(0, 12).join(' / '));
}

function checkBootLints() {
  const C = 'boot-lints';

  const htmlPath = path.join(ROOT, 'game.html');
  const mainPath = path.join(ROOT, 'js', 'main.js');
  const capPath = path.join(ROOT, 'js', '3d', 'capability.js');
  if (!exists(htmlPath) || !exists(mainPath) || !exists(capPath)) {
    fail(C, 'boot files are present for linting', 'game.html, js/main.js or js/3d/capability.js is missing');
    return;
  }

  const html = read(htmlPath);
  const main = read(mainPath);
  const cap = read(capPath);

  /* Declared dependency order: the probe before the boot that asks it. */
  const order = scriptsIn(html).filter((s) => s.src).map((s) => s.src);
  const capIndex = order.indexOf('js/3d/capability.js');
  const mainIndex = order.indexOf('js/main.js');
  expect(C, 'lint: capability script is declared before main',
    capIndex !== -1 && mainIndex !== -1 && capIndex < mainIndex,
    order.join(' -> '));

  /* The elements the boot and refusal paths depend on. */
  for (const id of ['screen-boot', 'screen-game', 'game-canvas', 'screen-refusal', 'refusal-message']) {
    expect(C, 'lint: game.html declares #' + id,
      new RegExp('id\\s*=\\s*["\']' + id + '["\']').test(html), '');
  }

  /* The probe exists and can refuse. */
  expect(C, 'lint: capability module exposes probe()', /\bprobe\s*\(/.test(cap), '');
  expect(C, 'lint: capability module can refuse', /ok:\s*false/.test(cap), '');
  expect(C, 'lint: capability module produces a player sentence', /sentence/.test(cap), '');

  /* Boot consumes the probe, hides the game surface on refusal, and publishes a record. */
  expect(C, 'lint: main.js consumes the capability module',
    /SakartveloCapability/.test(main), '');
  expect(C, 'lint: main.js hides the game surface when refusing',
    /show\(game,\s*false\)/.test(main), '');
  expect(C, 'lint: main.js publishes a boot record',
    /__SAKARTVELO_BOOT__/.test(main), '');
  expect(C, 'lint: boot record is frozen',
    /Object\.freeze\(record\)/.test(main), '');

  /* A regex proves a string is present, not that a player reaches the refusal.
     The browser suite is the evidence; these are lints and are labelled so. */
  pass(C, 'note: the checks in this section are lints, not reachability evidence', 'see tools/boot-browser-test.js');
}

/* The pure suites. Each returns { checks, failures } so its result is folded
   into this run rather than trusted from a separate green report — a suite that
   passed on its own and failed in the tree would otherwise look fine. */
const NODE_SUITES = [
  ['tools/mesh-test.js', 'mesh'],
  ['tools/projection-test.js', 'projection'],
  ['tools/data-test.js', 'content'],
  ['tools/terrain-test.js', 'terrain'],
];

function checkNodeSuites() {
  const C = 'node-suites';
  for (const [file, label] of NODE_SUITES) {
    let suite;
    try {
      suite = require(path.join(ROOT, file));
    } catch (error) {
      fail(C, label + ' suite could not be loaded', String((error && error.message) || error));
      continue;
    }
    let result;
    try {
      result = suite.run();
    } catch (error) {
      fail(C, label + ' suite crashed', String((error && error.stack) || error));
      continue;
    }
    for (const check of result.checks) {
      record(C, label + ': ' + check.name, check.ok, check.detail);
    }
  }
}

/* Rules about how the modules are allowed to be wired together. A regex over our
   own source is a LINT, not proof that a player reaches anything (AGENTS.md §3);
   these are labelled as such. The behaviour they stand in for is exercised by the
   browser suites. */
function checkArchitectureLints() {
  const C = 'architecture-lints';

  const htmlPath = path.join(ROOT, 'game.html');
  if (!exists(htmlPath)) {
    fail(C, 'game.html is present for linting', 'missing');
    return;
  }
  const order = scriptsIn(read(htmlPath)).filter((s) => s.src).map((s) => s.src);

  /* Declared dependency order. A module that reads another must be declared
     after it, or the first frame throws on an undefined global. */
  const dependencies = [
    ['js/data.js', 'js/3d/terrain.js', 'terrain reads the content authority'],
    ['js/3d/mesh.js', 'js/3d/terrain.js', 'terrain builds through the mesh builder'],
    ['js/3d/projection.js', 'js/3d/native-presentation.js', 'the renderer frames through the projection'],
    ['js/3d/quality.js', 'js/3d/native-presentation.js', 'the renderer sizes through the quality table'],
    ['js/3d/native-presentation.js', 'js/3d/scene.js', 'the scene owns the renderer'],
    ['js/3d/context-recovery.js', 'js/3d/scene.js', 'the scene gates recovery'],
    ['js/3d/capability.js', 'js/main.js', 'boot asks the capability module, never the reverse'],
    ['js/3d/scene.js', 'js/main.js', 'boot attaches the scene last'],
  ];
  for (const [before, after, why] of dependencies) {
    const a = order.indexOf(before);
    const b = order.indexOf(after);
    expect(C, 'lint: ' + before + ' is declared before ' + after,
      a !== -1 && b !== -1 && a < b,
      a === -1 ? before + ' is not declared' : b === -1 ? after + ' is not declared' : why);
  }

  /* One context, acquired once. The renderer is handed the context the probe
     acquired; a renderer that could create its own could create a second one
     with different attributes, and the capability answer would stop describing
     what the player sees. */
  const jsDir = path.join(ROOT, 'js');
  const files = exists(jsDir) ? walk(jsDir, []).filter((f) => f.endsWith('.js')) : [];
  const callers = files.filter((f) => /\.getContext\s*\(/.test(read(f))).map(rel);
  expect(C, 'lint: exactly one module acquires a WebGL context, and it is the capability probe',
    callers.length === 1 && callers[0] === 'js/3d/capability.js',
    'callers: ' + (callers.join(', ') || 'none'));

  /* The temporary frame driver must stay visible until it is deleted. */
  const main = read(path.join(ROOT, 'js', 'main.js'));
  expect(C, 'lint: the temporary frame driver in main.js is still marked temporary',
    /TEMPORARY/.test(main), 'js/engine.js must delete it in the same change that replaces it');

  pass(C, 'note: the checks in this section are lints, not reachability evidence',
    'see tools/boot-browser-test.js and tools/render-browser-test.js');
}

async function checkBrowser() {
  if (!BROWSER_REQUIRED) {
    skip('browser', 'boot browser suite',
      'browser suites were not requested. Run with --browser or SAKARTVELO_BROWSER_REQUIRED=1. ' +
      'A skip is not a pass: this run is RED.');
    skip('browser', 'render browser suite',
      'browser suites were not requested. Run with --browser or SAKARTVELO_BROWSER_REQUIRED=1. ' +
      'A skip is not a pass: this run is RED.');
    return;
  }

  const suites = [
    ['./boot-browser-test.js', 'browser-boot'],
    ['./render-browser-test.js', 'browser-render'],
  ];

  for (const [file, C] of suites) {
    let suite;
    try {
      suite = require(file);
    } catch (error) {
      fail(C, 'suite could not be loaded', String((error && error.message) || error));
      continue;
    }

    let result;
    try {
      result = await suite.run();
    } catch (error) {
      fail(C, 'suite crashed', String((error && error.stack) || error));
      continue;
    }

    if (!result.available) {
      /* With browser suites required, a missing browser is a FAILURE, never a
         quiet skip. A machine with no browser is a red build. */
      fail(C, 'browser is available',
        result.reason + ' — browser suites are required for a green run');
      continue;
    }

    pass(C, 'browser is available', '');
    for (const check of result.checks) {
      record(C, check.name, check.ok, check.detail);
    }
  }
}

/* ================================================================= report === */

function report() {
  const width = 78;
  const failures = checks.filter((c) => !c.ok && c.kind !== 'skip');
  const skips = checks.filter((c) => c.kind === 'skip');

  console.log('='.repeat(width));
  console.log('verify — the gate');
  console.log('='.repeat(width));
  console.log('browser suites: ' + (BROWSER_REQUIRED ? 'REQUIRED' : 'not requested'));
  console.log('');

  let category = null;
  for (const check of checks) {
    if (check.category !== category) {
      category = check.category;
      console.log('[' + category + ']');
    }
    const mark = check.kind === 'skip' ? 'SKIP' : (check.ok ? ' ok ' : 'FAIL');
    console.log('  ' + mark + '  ' + check.name + (check.detail && !check.ok ? '  — ' + check.detail : ''));
  }

  console.log('');
  console.log('-'.repeat(width));
  console.log('checks   : ' + checks.length);
  console.log('failures : ' + failures.length);
  console.log('skips    : ' + skips.length);
  console.log('-'.repeat(width));

  if (failures.length === 0 && skips.length === 0) {
    console.log('GREEN — every check ran and passed.');
    console.log('');
    console.log('This is evidence about the checks that ran, not proof that they encode');
    console.log('the right requirement. See docs/engineering/VERIFICATION.md for what a');
    console.log('green run does and does not establish.');
    return 0;
  }

  if (failures.length > 0) {
    console.log('RED — ' + failures.length + ' failure(s).');
    console.log('Fix the code or the document. Never weaken, skip or delete a check to');
    console.log('reach green (AGENTS.md §3).');
  }
  if (skips.length > 0) {
    console.log('RED — ' + skips.length + ' check(s) did not run.');
    console.log('A skip is not a pass. A machine with no browser is a red build.');
  }
  return 1;
}

/* =================================================================== main === */

(async function main() {
  checkStructure();
  checkDependencyBan();
  checkDocs();
  checkBootLints();
  checkArchitectureLints();
  checkNodeSuites();
  await checkBrowser();
  process.exit(report());
})().catch((error) => {
  console.error('verify crashed: ' + String((error && error.stack) || error));
  process.exit(1);
});
