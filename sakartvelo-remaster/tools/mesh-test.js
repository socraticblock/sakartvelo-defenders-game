#!/usr/bin/env node
/* =============================================================================
   Sakartvelo Defenders remaster — mesh builder suite
   -----------------------------------------------------------------------------
   The geometry contract, exercised. Two promises matter most here:

     1. Winding is counter-clockwise seen from outside, so a face normal computed
        from the winding points outward. The renderer culls back faces, which
        turns a winding mistake into missing geometry — but only if the winding
        really is right, so it is checked here rather than discovered on screen.

     2. Material identity is independent of pigment. Bronze is bronze because its
        kind says so, never because it is orange.

   Usage:  node tools/mesh-test.js
   ========================================================================== */
'use strict';

const path = require('node:path');
const { makeRecorder, main } = require('./check.js');

const ROOT = path.resolve(__dirname, '..');
const MESH_PATH = path.join(ROOT, 'js', '3d', 'mesh.js');
require(MESH_PATH);
const { Mesh, STRIDE, col, shade, faceNormal, circle } = require(MESH_PATH);

function triangles(mesh) {
  const out = [];
  const a = mesh.a;
  for (let i = 0; i < a.length; i += STRIDE * 3) {
    out.push({
      p: [
        [a[i], a[i + 1], a[i + 2]],
        [a[i + 10], a[i + 11], a[i + 12]],
        [a[i + 20], a[i + 21], a[i + 22]],
      ],
      n: [a[i + 3], a[i + 4], a[i + 5]],
      pigment: [a[i + 6], a[i + 7], a[i + 8]],
      kind: a[i + 9],
    });
  }
  return out;
}

function centroid(t) {
  return [
    (t.p[0][0] + t.p[1][0] + t.p[2][0]) / 3,
    (t.p[0][1] + t.p[1][1] + t.p[2][1]) / 3,
    (t.p[0][2] + t.p[1][2] + t.p[2][2]) / 3,
  ];
}

function allFinite(mesh) {
  for (const value of mesh.a) if (!Number.isFinite(value)) return false;
  return true;
}

function worstWindingError(mesh) {
  let worst = 0;
  for (const t of triangles(mesh)) {
    const derived = faceNormal(t.p[0], t.p[1], t.p[2]);
    for (let i = 0; i < 3; i++) worst = Math.max(worst, Math.abs(derived[i] - t.n[i]));
  }
  return worst;
}

/* For a convex primitive centred at `centre`, every face normal must point away
   from it. This is the promise back-face culling depends on. */
function worstOutwardDot(mesh, centre) {
  let worst = Infinity;
  for (const t of triangles(mesh)) {
    const c = centroid(t);
    const d = (c[0] - centre[0]) * t.n[0] + (c[1] - centre[1]) * t.n[1] + (c[2] - centre[2]) * t.n[2];
    if (d < worst) worst = d;
  }
  return worst;
}

function run() {
  const r = makeRecorder();

  r.expect('STRIDE is ten floats per vertex', STRIDE === 10, 'STRIDE=' + STRIDE);

  /* ---- an empty mesh ---- */
  const empty = new Mesh();
  r.expect('an empty mesh reports no vertices and no triangles',
    empty.vertexCount === 0 && empty.triangleCount === 0, '');
  const eb = empty.bounds();
  r.expect('an empty mesh has zero bounds',
    eb.minX === 0 && eb.maxX === 0 && eb.minY === 0 && eb.maxY === 0 && eb.minZ === 0 && eb.maxZ === 0, '');

  /* ---- box ---- */
  const box = new Mesh();
  box.box(0, 0, 0, 2, 4, 6, 0x336699, 0);
  r.expect('a box is twelve triangles', box.triangleCount === 12 && box.vertexCount === 36,
    'triangles=' + box.triangleCount + ' vertices=' + box.vertexCount);
  r.expect('a box holds only finite values', allFinite(box), '');
  r.expect('a box stores the normal its winding implies',
    worstWindingError(box) < 1e-9, 'worst error=' + worstWindingError(box));
  r.expect('every box face points outward',
    worstOutwardDot(box, [0, 0, 0]) > 0, 'worst dot=' + worstOutwardDot(box, [0, 0, 0]));
  const bb = box.bounds();
  r.expect('box bounds are exact',
    bb.minX === -1 && bb.maxX === 1 && bb.minY === -2 && bb.maxY === 2 && bb.minZ === -3 && bb.maxZ === 3,
    JSON.stringify(bb));

  const yawed = new Mesh();
  yawed.box(0, 0, 0, 2, 4, 6, 0x336699, 0, Math.PI / 4);
  r.expect('a yawed box still points outward',
    worstOutwardDot(yawed, [0, 0, 0]) > 0, 'worst dot=' + worstOutwardDot(yawed, [0, 0, 0]));
  r.expect('a yawed box keeps its height',
    Math.abs(yawed.bounds().maxY - 2) < 1e-9, 'maxY=' + yawed.bounds().maxY);

  /* ---- stone ---- */
  const stone = new Mesh();
  stone.stone(0, 0, 0, 1, 0.5, 1, 0xb3a78c, 0.05);
  r.expect('a stone holds only finite values', allFinite(stone), '');
  r.expect('a stone stores the normal its winding implies',
    worstWindingError(stone) < 1e-9, 'worst error=' + worstWindingError(stone));
  r.expect('every stone face points outward',
    worstOutwardDot(stone, [0, 0, 0]) > 0, 'worst dot=' + worstOutwardDot(stone, [0, 0, 0]));
  const stoneKinds = new Set(triangles(stone).map((t) => t.kind));
  r.expect('a stone is masonry by kind, whatever pigment it was given',
    stoneKinds.size === 1 && stoneKinds.has(1), 'kinds=' + Array.from(stoneKinds).join(','));

  /* ---- ellipsoid ---- */
  const ell = new Mesh();
  ell.ell(0, 0, 0, 0.5, 0.8, 0.3, 0x88aa66, 0, 9, 5);
  r.expect('an ellipsoid holds only finite values', allFinite(ell), '');
  r.expect('an ellipsoid stores the normal its winding implies',
    worstWindingError(ell) < 1e-9, 'worst error=' + worstWindingError(ell));
  r.expect('every ellipsoid face points outward',
    worstOutwardDot(ell, [0, 0, 0]) > 0, 'worst dot=' + worstOutwardDot(ell, [0, 0, 0]));

  const rotated = new Mesh();
  rotated.ell(0, 0, 0, 0.5, 0.8, 0.3, 0x88aa66, 0, 9, 5, 1.1);
  r.expect('a rotated ellipsoid still points outward',
    worstOutwardDot(rotated, [0, 0, 0]) > 0, 'worst dot=' + worstOutwardDot(rotated, [0, 0, 0]));

  /* ---- rod ---- */
  const rod = new Mesh();
  rod.rod([-1, 0, 0], [1, 0, 0], 0.2, 0.1, 0x777777, 0, 8);
  r.expect('a rod holds only finite values', allFinite(rod), '');
  r.expect('a rod stores the normal its winding implies',
    worstWindingError(rod) < 1e-9, 'worst error=' + worstWindingError(rod));
  r.expect('every rod face points outward, caps included',
    worstOutwardDot(rod, [0, 0, 0]) > 0, 'worst dot=' + worstOutwardDot(rod, [0, 0, 0]));

  const vertical = new Mesh();
  vertical.rod([0, 0, 0], [0, 2, 0], 0.2, 0.05, 0x777777, 0, 8);
  r.expect('a vertical rod does not degenerate',
    allFinite(vertical) && worstOutwardDot(vertical, [0, 1, 0]) > 0,
    'worst dot=' + worstOutwardDot(vertical, [0, 1, 0]));

  const needle = new Mesh();
  needle.rod([0, 0, 0], [0, 1, 0], 0.1, 0, 0x777777, 0, 8);
  r.expect('a rod tapering to a point stays finite and outward',
    allFinite(needle) && worstOutwardDot(needle, [0, 0.5, 0]) > -1e-9,
    'worst dot=' + worstOutwardDot(needle, [0, 0.5, 0]));

  /* ---- quad and explicit normals ---- */
  const quad = new Mesh();
  quad.quad([0, 0, 0], [0, 0, 1], [1, 0, 1], [1, 0, 0], 0xffffff, 0);
  r.expect('a quad is two triangles sharing one normal',
    quad.triangleCount === 2 && triangles(quad)[0].n.join() === triangles(quad)[1].n.join(), '');
  r.expect('an upward quad has an upward normal',
    triangles(quad)[0].n[1] > 0.999, 'normal=' + triangles(quad)[0].n.join(','));

  /* The terrain passes normals in rather than deriving them, so that a face that
     should be exactly +Y is exactly +Y. The stored value must be the given one. */
  const explicit = new Mesh();
  explicit.tri([0, 0, 0], [1, 0, 0], [0, 0, 1], 0xffffff, 0, [0, 1, 0]);
  r.expect('an explicitly supplied normal is stored verbatim',
    triangles(explicit)[0].n.join() === '0,1,0', 'stored=' + triangles(explicit)[0].n.join(','));

  /* ---- material identity is independent of pigment ---- */
  const sameColour = new Mesh();
  sameColour.box(0, 0, 0, 1, 1, 1, 0xd4a017, 0);
  sameColour.box(5, 0, 0, 1, 1, 1, 0xd4a017, 3);
  const sameColourKinds = triangles(sameColour).map((t) => t.kind);
  r.expect('the same pigment can carry different material kinds',
    sameColourKinds.includes(0) && sameColourKinds.includes(3),
    'kinds=' + Array.from(new Set(sameColourKinds)).join(','));

  const differentColour = new Mesh();
  differentColour.box(0, 0, 0, 1, 1, 1, 0xd4a017, 3);
  differentColour.box(5, 0, 0, 1, 1, 1, 0x3d7f8f, 3);
  const differentColourKinds = new Set(triangles(differentColour).map((t) => t.kind));
  r.expect('different pigments can carry the same material kind',
    differentColourKinds.size === 1 && differentColourKinds.has(3),
    'kinds=' + Array.from(differentColourKinds).join(','));

  /* ---- append ---- */
  const joined = new Mesh();
  joined.append(box);
  joined.append(stone);
  r.expect('append concatenates without losing or inventing vertices',
    joined.vertexCount === box.vertexCount + stone.vertexCount,
    joined.vertexCount + ' vs ' + (box.vertexCount + stone.vertexCount));
  let appendedExact = true;
  for (let i = 0; i < stone.a.length; i++) {
    if (joined.a[box.a.length + i] !== stone.a[i]) { appendedExact = false; break; }
  }
  r.expect('append preserves the appended values exactly', appendedExact, '');

  /* ---- pigment helpers ---- */
  r.expect('col accepts an array unchanged', col([0.1, 0.2, 0.3]).join() === '0.1,0.2,0.3', '');
  r.expect('col converts 0xRRGGBB into 0..1',
    Math.abs(col(0xff8000)[0] - 1) < 1e-9 && Math.abs(col(0xff8000)[1] - 128 / 255) < 1e-9 &&
    col(0xff8000)[2] === 0, col(0xff8000).join(','));
  r.expect('shade clamps above one', shade(0xffffff, 2).join() === '1,1,1', shade(0xffffff, 2).join(','));
  r.expect('shade clamps below zero', shade(0x808080, -1).join() === '0,0,0', shade(0x808080, -1).join(','));

  /* ---- tessellation cache ---- */
  const first = circle(5);
  const second = circle(5);
  r.expect('a small tessellation is reused rather than rebuilt', first === second, '');
  r.expect('a tessellation is closed and has n + 1 points',
    first.length === 6 && Math.abs(first[0][0] - first[5][0]) < 1e-12 &&
    Math.abs(first[0][1] - first[5][1]) < 1e-12, 'points=' + first.length);
  const big1 = circle(1000);
  const big2 = circle(1000);
  r.expect('a tessellation above the cache limit is not retained, so the cache cannot grow without bound',
    big1 !== big2, '');

  return r.result();
}

module.exports = { run };

main(module, run);
