#!/usr/bin/env node
/* =============================================================================
   Sakartvelo Defenders remaster — projection suite
   -----------------------------------------------------------------------------
   The camera maths and the input seam, exercised without a GPU.

   The claim this suite exists to protect: the matrix that draws a frame and the
   matrix that turns a tap into a world position are ONE matrix. If they ever
   drift apart, a tap lands somewhere the picture does not show — and nothing
   else in the project would notice.

   It also checks the guard that keeps a perspective camera from being used for
   input, because that failure is silent: the numbers come out plausible and
   wrong.

   Usage:  node tools/projection-test.js
   ========================================================================== */
'use strict';

const path = require('node:path');
const { makeRecorder, main } = require('./check.js');

const ROOT = path.resolve(__dirname, '..');
const PROJECTION_PATH = path.join(ROOT, 'js', '3d', 'projection.js');
require(PROJECTION_PATH);
const P = require(PROJECTION_PATH);

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

const BOARD = Object.freeze({ minX: -1, maxX: 11, minY: -0.9, maxY: 1.23, minZ: -1, maxZ: 17 });

function corners(bounds) {
  const out = [];
  for (const x of [bounds.minX, bounds.maxX]) {
    for (const y of [bounds.minY, bounds.maxY]) {
      for (const z of [bounds.minZ, bounds.maxZ]) out.push([x, y, z]);
    }
  }
  return out;
}

function ndcOf(vp, point) {
  const c = P.transform(vp, point);
  return { x: c[0] / c[3], y: c[1] / c[3], z: c[2] / c[3], w: c[3] };
}

function run() {
  const r = makeRecorder();

  /* ---- matrix plumbing ---- */
  r.expect('multiplying by the identity on the right changes nothing',
    P.multiply(IDENTITY, P.lookAt([0, 5, 5], [0, 0, 0], [0, 1, 0])).every((v, i) =>
      Math.abs(v - P.lookAt([0, 5, 5], [0, 0, 0], [0, 1, 0])[i]) < 1e-12), '');
  const view = P.lookAt([0, 5, 5], [0, 0, 0], [0, 1, 0]);
  r.expect('multiplying by the identity on the left changes nothing',
    P.multiply(view, IDENTITY).every((v, i) => Math.abs(v - view[i]) < 1e-12), '');
  const throughIdentity = P.transform(IDENTITY, [3, 4, 5]);
  r.expect('the identity leaves a point alone with w = 1',
    throughIdentity[0] === 3 && throughIdentity[1] === 4 && throughIdentity[2] === 5 &&
    throughIdentity[3] === 1, throughIdentity.join(','));

  const aimed = P.transform(view, [0, 0, 0]);
  r.expect('lookAt puts the target on the optical axis, in front of the camera',
    Math.abs(aimed[0]) < 1e-9 && Math.abs(aimed[1]) < 1e-9 && aimed[2] < 0,
    'target in view space = ' + aimed.map((v) => v.toFixed(6)).join(','));

  const ortho = P.orthographic(-2, 2, -1, 1, 1, 11);
  const right = ndcOf(ortho, [2, 0, -6]);
  const top = ndcOf(ortho, [0, 1, -6]);
  const far = ndcOf(ortho, [0, 0, -11]);
  r.expect('an orthographic volume maps its right edge to +1',
    Math.abs(right.x - 1) < 1e-12, 'x=' + right.x);
  r.expect('an orthographic volume maps its top edge to +1',
    Math.abs(top.y - 1) < 1e-12, 'y=' + top.y);
  r.expect('an orthographic volume maps the far plane to +1 in depth',
    Math.abs(far.z - 1) < 1e-12, 'z=' + far.z);
  r.expect('an orthographic volume leaves w at 1, so there is no perspective divide',
    right.w === 1 && top.w === 1, '');
  r.throws('a degenerate orthographic volume is refused',
    () => P.orthographic(2, 2, -1, 1, 1, 11));

  /* ---- framing guards ---- */
  r.throws('framing refuses bounds that are not finite',
    () => P.frameBoard({ minX: NaN, maxX: 1, minY: 0, maxY: 1, minZ: 0, maxZ: 1 }, 1));
  r.throws('framing refuses bounds that enclose nothing',
    () => P.frameBoard({ minX: 1, maxX: 1, minY: 0, maxY: 1, minZ: 0, maxZ: 1 }, 1));
  r.throws('framing refuses a non-positive aspect',
    () => P.frameBoard(BOARD, 0));
  r.throws('framing refuses an infinite aspect',
    () => P.frameBoard(BOARD, Infinity));
  r.throws('framing refuses a tilt outside its range',
    () => P.frameBoard(BOARD, 1, { tilt: 2 }));
  r.throws('framing refuses a margin outside its range',
    () => P.frameBoard(BOARD, 1, { margin: 5 }));

  /* ---- the board fits at every aspect that matters ---- */
  const aspects = [
    ['portrait phone', 412 / 892],
    ['landscape phone', 892 / 412],
    ['square', 1],
    ['very wide', 2.6],
    ['very tall', 0.35],
  ];
  for (const [name, aspect] of aspects) {
    const framed = P.frameBoard(BOARD, aspect);
    let worstX = 0;
    let worstY = 0;
    let affine = true;
    for (const corner of corners(BOARD)) {
      const n = ndcOf(framed.viewProjection, corner);
      worstX = Math.max(worstX, Math.abs(n.x));
      worstY = Math.max(worstY, Math.abs(n.y));
      if (Math.abs(n.w - 1) > 1e-9) affine = false;
    }
    r.expect(name + ': every corner of the board is inside the drawn volume',
      worstX <= 1 + 1e-9 && worstY <= 1 + 1e-9,
      'max |ndc.x|=' + worstX.toFixed(4) + ' max |ndc.y|=' + worstY.toFixed(4));
    r.expect(name + ': the board reaches across the axis the viewport constrains',
      Math.max(worstX, worstY) >= 0.9,
      'constrained axis reaches ' + Math.max(worstX, worstY).toFixed(4));
    r.expect(name + ': the framing stays affine, so input inversion is exact',
      affine, '');
  }

  /* ---- a different board frames itself ---- */
  const small = P.frameBoard({ minX: 0, maxX: 4, minY: 0, maxY: 0.2, minZ: 0, maxZ: 4 }, 1);
  const large = P.frameBoard({ minX: -20, maxX: 30, minY: -3, maxY: 5, minZ: -10, maxZ: 40 }, 1);
  r.expect('framing is derived from the bounds, not from a hard-coded board size',
    small.extents.right - small.extents.left < large.extents.right - large.extents.left,
    'small width=' + (small.extents.right - small.extents.left).toFixed(3) +
    ' large width=' + (large.extents.right - large.extents.left).toFixed(3));

  /* ---- the input seam ---- */
  const width = 800;
  const height = 600;
  const framed = P.frameBoard(BOARD, width / height);
  const vp = framed.viewProjection;

  let worstRoundTrip = 0;
  for (let i = 1; i < 8; i++) {
    for (let j = 1; j < 8; j++) {
      const px = (width * i) / 8;
      const py = (height * j) / 8;
      const world = P.ground(vp, width, height, px, py);
      const back = P.screen(vp, width, height, world.x, world.z);
      worstRoundTrip = Math.max(worstRoundTrip, Math.hypot(back.x - px, back.y - py));
    }
  }
  r.expect('screen to world to screen round-trips exactly',
    worstRoundTrip < 1e-6, 'worst error=' + worstRoundTrip.toExponential(3) + 'px');

  let worstWorld = 0;
  for (let i = 0; i <= 10; i++) {
    for (let j = 0; j <= 10; j++) {
      const x = -1 + i * 1.2;
      const z = -1 + j * 1.8;
      const px = P.screen(vp, width, height, x, z);
      const back = P.ground(vp, width, height, px.x, px.y);
      worstWorld = Math.max(worstWorld, Math.hypot(back.x - x, back.z - z));
    }
  }
  r.expect('world to screen to world round-trips exactly',
    worstWorld < 1e-9, 'worst error=' + worstWorld.toExponential(3) + 'm');

  /* ---- the coordinate contract ---- */
  const origin = P.screen(vp, width, height, 0, 0);
  const rightwards = P.screen(vp, width, height, 1, 0);
  const downwards = P.screen(vp, width, height, 0, 1);
  const raised = P.screen(vp, width, height, 0, 0, 1);
  r.expect('render X increases to the right of the screen',
    rightwards.x > origin.x, 'dx=' + (rightwards.x - origin.x).toFixed(3));
  r.expect('render Z increases down the screen, which is what sim y does',
    downwards.y > origin.y, 'dy=' + (downwards.y - origin.y).toFixed(3));
  r.expect('height rises up the screen',
    raised.y < origin.y, 'dy=' + (raised.y - origin.y).toFixed(3));

  /* ---- the seam is affine, so a drag needs no start point ---- */
  const d = P.delta(vp, width, height, 120, -40);
  const base = P.ground(vp, width, height, 310, 220);
  const moved = P.ground(vp, width, height, 310 + 120, 220 - 40);
  r.expect('a screen delta maps to the same world delta wherever it starts',
    Math.abs(d.x - (moved.x - base.x)) < 1e-9 && Math.abs(d.z - (moved.z - base.z)) < 1e-9,
    'delta=' + d.x.toFixed(6) + ',' + d.z.toFixed(6));
  const mid = P.ground(vp, width, height, 200, 300);
  const a = P.ground(vp, width, height, 100, 200);
  const b = P.ground(vp, width, height, 300, 400);
  r.expect('the ground mapping is linear, so no iteration is needed to invert it',
    Math.abs(mid.x - (a.x + b.x) / 2) < 1e-9 && Math.abs(mid.z - (a.z + b.z) / 2) < 1e-9, '');

  /* ---- a drag of zero is zero, not a division by zero ---- */
  const still = P.delta(vp, width, height, 0, 0);
  r.expect('a zero drag is a zero movement', still.x === 0 && still.z === 0, '');

  /* ---- guards: the failures that would otherwise be silent ---- */
  const perspective = vp.slice();
  perspective[3] = 0.5;
  r.throws('a perspective matrix is refused for input rather than quietly inverted',
    () => P.ground(perspective, width, height, 100, 100));
  const divided = vp.slice();
  divided[15] = 2;
  r.throws('a matrix with a perspective divide is refused',
    () => P.ground(divided, width, height, 100, 100));
  const singular = vp.slice();
  singular[0] = 0; singular[8] = 0; singular[1] = 0; singular[9] = 0;
  r.throws('a singular ground plane is refused',
    () => P.ground(singular, width, height, 100, 100));
  r.throws('a zero-width display is refused',
    () => P.ground(vp, 0, height, 100, 100));
  r.throws('a negative-height display is refused',
    () => P.ground(vp, width, -1, 100, 100));
  r.throws('a non-finite screen coordinate is refused',
    () => P.ground(vp, width, height, NaN, 100));
  r.throws('a non-finite world coordinate is refused',
    () => P.screen(vp, width, height, 1, Infinity));
  r.throws('a matrix of the wrong length is refused',
    () => P.ground([1, 2, 3], width, height, 100, 100));
  r.throws('a matrix containing a non-finite value is refused',
    () => P.ground(vp.map((v, i) => (i === 5 ? NaN : v)), width, height, 100, 100));

  /* ---- a straight-down camera must not degenerate ---- */
  const flat = P.frameBoard(BOARD, width / height, { tilt: 0 });
  const flatRound = (() => {
    const world = P.ground(flat.viewProjection, width, height, 123, 456);
    const back = P.screen(flat.viewProjection, width, height, world.x, world.z);
    return Math.hypot(back.x - 123, back.y - 456);
  })();
  r.expect('a camera looking straight down still inverts exactly',
    flatRound < 1e-6, 'worst error=' + flatRound.toExponential(3) + 'px');
  const flatDown = P.screen(flat.viewProjection, width, height, 0, 1);
  const flatOrigin = P.screen(flat.viewProjection, width, height, 0, 0);
  r.expect('with no tilt, Z still runs down the screen',
    flatDown.y > flatOrigin.y, 'dy=' + (flatDown.y - flatOrigin.y).toFixed(3));

  return r.result();
}

module.exports = { run };

main(module, run);
