#!/usr/bin/env node
/* =============================================================================
   Sakartvelo Defenders remaster — terrain suite
   -----------------------------------------------------------------------------
   The board's geometry, checked without a GPU.

   Three kinds of check live here:

     1. Invariants of the built mesh — determinism, finite values, unit normals,
        real thickness, and above all that no two up-facing surfaces share a
        plane while differing in pigment or kind. That last one is the z-fight
        check: two coplanar faces of different colour flicker, and a flicker is
        the kind of defect that survives review because every screenshot looks
        fine.

     2. Agreement between the picture and the content — every road cell the level
        names has road drawn on it, every build site has a plinth, the river is
        where the river is.

     3. Injections. Each broken level below must be refused. A validator that
        accepts a plinth inside the road is not a validator, and the only way to
        know is to hand it one.

   Usage:  node tools/terrain-test.js
   ========================================================================== */
'use strict';

const path = require('node:path');
const { makeRecorder, main } = require('./check.js');

const ROOT = path.resolve(__dirname, '..');
const MESH_PATH = path.join(ROOT, 'js', '3d', 'mesh.js');
const DATA_PATH = path.join(ROOT, 'js', 'data.js');
const TERRAIN_PATH = path.join(ROOT, 'js', '3d', 'terrain.js');

require(MESH_PATH);
require(DATA_PATH);
require(TERRAIN_PATH);

const { STRIDE } = require(MESH_PATH);
const D = require(DATA_PATH);
const T = require(TERRAIN_PATH);

/* ------------------------------------------------------------- geometry --- */

function triangles(mesh) {
  const out = [];
  const a = mesh.a;
  for (let i = 0; i < a.length; i += STRIDE * 3) {
    out.push({
      xs: [a[i], a[i + 10], a[i + 20]],
      ys: [a[i + 1], a[i + 11], a[i + 21]],
      zs: [a[i + 2], a[i + 12], a[i + 22]],
      n: [a[i + 3], a[i + 4], a[i + 5]],
      pigment: [a[i + 6], a[i + 7], a[i + 8]],
      kind: a[i + 9],
    });
  }
  return out;
}

function upFaces(mesh) {
  const faces = [];
  for (const t of triangles(mesh)) {
    if (t.n[1] < 0.999) continue;
    if (Math.abs(t.ys[1] - t.ys[0]) > 1e-9 || Math.abs(t.ys[2] - t.ys[0]) > 1e-9) continue;
    faces.push({
      y: t.ys[0],
      xs: t.xs,
      zs: t.zs,
      rect: {
        x0: Math.min(t.xs[0], t.xs[1], t.xs[2]),
        x1: Math.max(t.xs[0], t.xs[1], t.xs[2]),
        z0: Math.min(t.zs[0], t.zs[1], t.zs[2]),
        z1: Math.max(t.zs[0], t.zs[1], t.zs[2]),
      },
      pigment: t.pigment,
      kind: t.kind,
    });
  }
  return faces;
}

function pointInTriangle(xs, zs, px, pz) {
  const d1 = (px - xs[1]) * (zs[0] - zs[1]) - (xs[0] - xs[1]) * (pz - zs[1]);
  const d2 = (px - xs[2]) * (zs[1] - zs[2]) - (xs[1] - xs[2]) * (pz - zs[2]);
  const d3 = (px - xs[0]) * (zs[2] - zs[0]) - (xs[2] - xs[0]) * (pz - zs[0]);
  const negative = d1 < 0 || d2 < 0 || d3 < 0;
  const positive = d1 > 0 || d2 > 0 || d3 > 0;
  return !(negative && positive);
}

function drawnAt(faces, y, px, pz) {
  return faces.some((f) => Math.abs(f.y - y) < 1e-6 && pointInTriangle(f.xs, f.zs, px, pz));
}

function rectsOverlap(a, b) {
  const x = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const z = Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0);
  return x > 0 && z > 0 ? x * z : 0;
}

/* Two up-facing faces at the same height, overlapping in plan, that differ in
   pigment or kind. Those are the pairs that flicker. */
function coplanarConflicts(faces) {
  const buckets = new Map();
  for (const face of faces) {
    const key = Math.round(face.y * 1e4);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(face);
  }
  const conflicts = [];
  for (const [key, group] of buckets) {
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const p = group[i];
        const q = group[j];
        const area = rectsOverlap(p.rect, q.rect);
        if (area < 1e-3) continue;
        const samePigment = p.pigment.every((v, k) => v === q.pigment[k]);
        if (samePigment && p.kind === q.kind) continue;
        conflicts.push({
          y: key / 1e4,
          area,
          a: { pigment: p.pigment.map((v) => +v.toFixed(3)), kind: p.kind },
          b: { pigment: q.pigment.map((v) => +v.toFixed(3)), kind: q.kind },
        });
      }
    }
  }
  return conflicts;
}

/* A broken copy of the live level. The level itself is frozen, and it should
   be: a test that mutated it would leave the next test with a different board. */
function variant(changes) {
  const live = D.level();
  return Object.assign({
    id: 'test-variant',
    name: live.name,
    era: live.era,
    level: live.level,
    theme: live.theme,
    grid: { cols: live.grid.cols, rows: live.grid.rows },
    skirt: live.skirt,
    pathWidth: live.pathWidth,
    path: live.path.map((p) => [p[0], p[1]]),
    plinths: live.plinths.map((p) => [p[0], p[1]]),
    wallSlots: live.wallSlots.map((p) => [p[0], p[1]]),
    river: { x0: live.river.x0, x1: live.river.x1 },
  }, changes);
}

function run() {
  const r = makeRecorder();
  const level = D.level();
  const plan = T.layout(level);
  const H = T.HEIGHT;

  /* ------------------------------------------------------------- layout -- */

  r.expect('the world is the grid plus its skirt',
    plan.outer.minX === -level.skirt && plan.outer.maxX === level.grid.cols + level.skirt &&
    plan.outer.minZ === -level.skirt && plan.outer.maxZ === level.grid.rows + level.skirt,
    JSON.stringify(plan.outer));

  r.expect('the river takes the last playable column and the skirt beyond it',
    plan.landColumns === level.river.x0, 'landColumns=' + plan.landColumns);

  r.expect('a road wider than a cell narrows the plinths to fit',
    plan.plinthSize < 1 && plan.plinthSize > 0.2, 'plinthSize=' + plan.plinthSize.toFixed(3));
  r.expect('a plinth still fills most of its cell',
    plan.plinthSize >= 0.7, 'plinthSize=' + plan.plinthSize.toFixed(3));

  let roadOutside = 0;
  for (const piece of plan.road) {
    if (piece.x0 < plan.outer.minX - 1e-9 || piece.x1 > plan.outer.maxX + 1e-9 ||
        piece.z0 < plan.outer.minZ - 1e-9 || piece.z1 > plan.outer.maxZ + 1e-9) roadOutside++;
  }
  r.expect('no road rectangle leaves the world', roadOutside === 0, 'outside=' + roadOutside);

  const road = D.pathCells(level);
  let roadUncovered = 0;
  for (const key of road) {
    const [c, row] = key.split(',').map(Number);
    if (!plan.road.some((piece) =>
      c + 0.5 >= piece.x0 && c + 0.5 <= piece.x1 && row + 0.5 >= piece.z0 && row + 0.5 <= piece.z1)) {
      roadUncovered++;
    }
  }
  r.expect('every road cell the level names lies on a road rectangle',
    roadUncovered === 0, 'uncovered=' + roadUncovered);

  let plinthClash = 0;
  for (const plinth of plan.plinths) {
    for (const piece of plan.road) if (rectsOverlap(plinth.rect, piece) > 0) plinthClash++;
    for (const slot of plan.wallSlots) if (rectsOverlap(plinth.rect, slot.rect) > 0) plinthClash++;
    for (const gate of plan.gates) if (rectsOverlap(plinth.rect, gate.rect) > 0) plinthClash++;
    if (plinth.rect.x0 < plinth.col || plinth.rect.x1 > plinth.col + 1 ||
        plinth.rect.z0 < plinth.row || plinth.rect.z1 > plinth.row + 1) plinthClash++;
  }
  r.expect('no build site overlaps the road, a wall slot, a gate, or its own cell',
    plinthClash === 0, 'clashes=' + plinthClash);

  r.expect('wall slot posts stand outside the road width',
    plan.wallSlots.every((slot) => slot.reach > plan.halfWidth),
    plan.wallSlots.map((s) => s.reach.toFixed(3)).join(','));
  r.expect('gate posts stand outside the road width',
    plan.gates.every((gate) => gate.reach > plan.halfWidth),
    plan.gates.map((g) => g.reach.toFixed(3)).join(','));
  r.expect('both wall slots know which way the road runs',
    plan.wallSlots.every((slot) => slot.axis === 'x' || slot.axis === 'z'),
    plan.wallSlots.map((s) => s.axis).join(','));

  /* --------------------------------------------------------------- mesh -- */

  const mesh = T.build(level, {});

  r.expect('the mesh holds a whole number of triangles',
    mesh.a.length % (STRIDE * 3) === 0 && mesh.triangleCount > 0,
    'triangles=' + mesh.triangleCount);
  r.expect('every value in the mesh is finite',
    mesh.a.every(Number.isFinite), '');

  let worstNormal = 0;
  for (const t of triangles(mesh)) {
    const length = Math.sqrt(t.n[0] * t.n[0] + t.n[1] * t.n[1] + t.n[2] * t.n[2]);
    worstNormal = Math.max(worstNormal, Math.abs(length - 1));
  }
  r.expect('every normal is a unit vector', worstNormal < 1e-6,
    'worst deviation=' + worstNormal.toExponential(3));

  const kinds = new Set();
  for (let i = 9; i < mesh.a.length; i += STRIDE) kinds.add(mesh.a[i]);
  const known = new Set(Object.values(D.KIND));
  r.expect('every material kind in the mesh is one the shader knows',
    Array.from(kinds).every((k) => known.has(k)), 'kinds=' + Array.from(kinds).sort().join(','));
  r.expect('the board actually uses masonry, grain, metal and glossy',
    kinds.has(D.KIND.MASONRY) && kinds.has(D.KIND.GRAIN) &&
    kinds.has(D.KIND.METAL) && kinds.has(D.KIND.GLOSSY),
    'kinds=' + Array.from(kinds).sort().join(','));

  const bounds = mesh.bounds();
  r.expect('the board has real thickness — it is not a floating sheet',
    bounds.minY < -0.5 && bounds.maxY > 1,
    'y from ' + bounds.minY.toFixed(3) + ' to ' + bounds.maxY.toFixed(3));
  r.expect('the board fills exactly the world',
    Math.abs(bounds.minX - plan.outer.minX) < 1e-9 && Math.abs(bounds.maxX - plan.outer.maxX) < 1e-9 &&
    Math.abs(bounds.minZ - plan.outer.minZ) < 1e-9 && Math.abs(bounds.maxZ - plan.outer.maxZ) < 1e-9,
    JSON.stringify(bounds));

  let hasDownFace = false;
  for (const t of triangles(mesh)) if (t.n[1] < -0.999) hasDownFace = true;
  r.expect('the underside of the world is closed', hasDownFace, '');

  /* ---- determinism ---- */
  const again = T.build(level, {});
  r.expect('the same level and seed produce byte-identical geometry',
    mesh.a.length === again.a.length && mesh.a.every((v, i) => v === again.a[i]), '');
  const reseeded = T.build(level, { seed: 12345 });
  let differs = false;
  for (let i = 0; i < Math.min(mesh.a.length, reseeded.a.length); i++) {
    if (mesh.a[i] !== reseeded.a[i]) { differs = true; break; }
  }
  r.expect('a different seed produces different geometry, so the seed is really used',
    differs, '');

  /* ---- the z-fight check ---- */
  const faces = upFaces(mesh);
  const conflicts = coplanarConflicts(faces);
  r.expect('no two up-facing surfaces share a plane while differing in pigment or kind',
    conflicts.length === 0,
    conflicts.length === 0
      ? faces.length + ' up-facing faces checked'
      : JSON.stringify(conflicts.slice(0, 4)));

  /* ---- the picture agrees with the content ---- */
  let landMissing = 0;
  for (let col = 0; col < plan.landColumns; col++) {
    for (let row = 0; row < level.grid.rows; row++) {
      if (!drawnAt(faces, H.ground, col + 0.5, row + 0.5)) landMissing++;
    }
  }
  r.expect('every playable land cell has ground drawn on it',
    landMissing === 0, 'missing=' + landMissing);

  let riverOverLand = 0;
  for (let col = level.river.x0; col < level.grid.cols; col++) {
    for (let row = 0; row < level.grid.rows; row++) {
      if (drawnAt(faces, H.ground, col + 0.5, row + 0.5)) riverOverLand++;
    }
  }
  r.expect('no land is drawn where the river is', riverOverLand === 0, 'stray=' + riverOverLand);
  r.expect('the river surface is drawn below the bank',
    drawnAt(faces, H.river, (level.river.x0 + level.river.x1) / 2, level.grid.rows / 2), '');

  let roadMissing = 0;
  for (const key of road) {
    const [c, row] = key.split(',').map(Number);
    if (!drawnAt(faces, H.roadTop, c + 0.5, row + 0.5)) roadMissing++;
  }
  r.expect('every road cell has road drawn on it, proud of the land',
    roadMissing === 0, 'missing=' + roadMissing);

  let plinthMissing = 0;
  let inlayMissing = 0;
  for (const plinth of plan.plinths) {
    if (!drawnAt(faces, H.plinthTop, plinth.x, plinth.z)) plinthMissing++;
    if (!drawnAt(faces, H.inlayTop, plinth.x, plinth.z)) inlayMissing++;
  }
  r.expect('every build site has a plinth', plinthMissing === 0, 'missing=' + plinthMissing);
  r.expect('every plinth carries its metal inlay', inlayMissing === 0, 'missing=' + inlayMissing);

  let slotMissing = 0;
  for (const slot of plan.wallSlots) {
    if (!drawnAt(faces, H.stripTop, slot.x, slot.z)) slotMissing++;
  }
  r.expect('every wall slot has its threshold drawn across the road',
    slotMissing === 0, 'missing=' + slotMissing);

  /* ---- geometry is derived from unitsPerMetre ---- */
  const doubled = T.build(level, { unitsPerMetre: 2 });
  const db = doubled.bounds();
  r.expect('doubling unitsPerMetre doubles the whole board',
    Math.abs(db.minX - bounds.minX * 2) < 1e-9 && Math.abs(db.maxX - bounds.maxX * 2) < 1e-9 &&
    Math.abs(db.minY - bounds.minY * 2) < 1e-9 && Math.abs(db.maxY - bounds.maxY * 2) < 1e-9 &&
    Math.abs(db.minZ - bounds.minZ * 2) < 1e-9 && Math.abs(db.maxZ - bounds.maxZ * 2) < 1e-9,
    JSON.stringify(db));
  r.expect('scaling leaves the normals alone, so shading does not change',
    doubled.a[3] === mesh.a[3] && doubled.a[4] === mesh.a[4] && doubled.a[5] === mesh.a[5], '');

  /* ---- decorative scatter ---- */
  const structural = T.build(level, { decor: 0 });
  const half = T.build(level, { decor: 0.5 });
  r.expect('decor = 0 emits no scatter',
    structural.triangleCount < mesh.triangleCount,
    'structural=' + structural.triangleCount + ' full=' + mesh.triangleCount);
  r.expect('decor scales the amount of scatter',
    half.triangleCount > structural.triangleCount && half.triangleCount < mesh.triangleCount,
    'none=' + structural.triangleCount + ' half=' + half.triangleCount + ' full=' + mesh.triangleCount);
  r.expect('scatter never changes the board underneath it',
    mesh.a.length > structural.a.length &&
    structural.a.every((v, i) => mesh.a[i] === v),
    '');

  const scatter = triangles({ a: mesh.a.slice(structural.a.length) });
  let scatterClash = 0;
  const blockers = plan.road.concat(plan.plinths.map((p) => p.rect),
    plan.wallSlots.map((s) => s.rect), plan.gates.map((g) => g.rect));
  for (const t of scatter) {
    const rect = {
      x0: Math.min(t.xs[0], t.xs[1], t.xs[2]),
      x1: Math.max(t.xs[0], t.xs[1], t.xs[2]),
      z0: Math.min(t.zs[0], t.zs[1], t.zs[2]),
      z1: Math.max(t.zs[0], t.zs[1], t.zs[2]),
    };
    for (const blocker of blockers) if (rectsOverlap(rect, blocker) > 0) scatterClash++;
  }
  r.expect('scatter never lands on the road, a build site, a wall slot or a gate',
    scatterClash === 0, 'clashes=' + scatterClash + ' over ' + scatter.length + ' scatter triangles');

  /* ---------------------------------------------------------- injections -- */
  /* Each of these is a level a person could plausibly author by mistake. The
     validator must refuse every one, and the message must say what is wrong. */

  r.throws('a build site on the road is refused',
    () => T.layout(variant({ plinths: [[2, 13], [3, 12], [8, 9], [4, 8], [2, 5], [4, 2]] })));
  r.throws('a build site beside a wall slot is refused — its posts would intersect',
    () => T.layout(variant({ plinths: [[1, 13], [3, 12], [8, 9], [5, 8], [2, 5], [4, 2]] })));
  r.throws('a build site in the river is refused',
    () => T.layout(variant({ plinths: [[9, 5], [3, 12], [8, 9], [4, 8], [2, 5], [4, 2]] })));
  r.throws('a wall slot off the road is refused',
    () => T.layout(variant({ wallSlots: [[0, 0], [5, 7]] })));
  r.throws('a diagonal path segment is refused',
    () => T.layout(variant({ path: [[2, 15], [4, 11], [7, 11], [7, 7], [3, 7], [3, 3], [6, 3], [6, 0]] })));
  r.throws('a repeated waypoint is refused',
    () => T.layout(variant({ path: [[2, 15], [2, 15], [2, 11], [7, 11], [7, 7], [3, 7], [3, 3], [6, 3], [6, 0]] })));
  r.throws('a waypoint outside the grid is refused',
    () => T.layout(variant({ path: [[2, 99], [2, 11], [7, 11], [7, 7], [3, 7], [3, 3], [6, 3], [6, 0]] })));
  r.throws('a single waypoint is refused',
    () => T.layout(variant({ path: [[2, 15]] })));
  r.throws('a road wider than a cell and a half is refused',
    () => T.layout(variant({ pathWidth: 2 })));
  r.throws('a road of no width is refused',
    () => T.layout(variant({ pathWidth: 0 })));
  r.throws('a river that stops short of the world edge is refused',
    () => T.layout(variant({ river: { x0: 9, x1: 10 } })));
  r.throws('a river that starts outside the grid is refused',
    () => T.layout(variant({ river: { x0: 0, x1: 11 } })));
  r.throws('a cell claimed twice is refused',
    () => T.layout(variant({ plinths: [[1, 13], [1, 13], [8, 9], [4, 8], [2, 5], [4, 2]] })));
  r.throws('a grid too small to hold a path is refused',
    () => T.layout(variant({ grid: { cols: 1, rows: 1 } })));
  r.throws('a negative skirt is refused', () => T.layout(variant({ skirt: -1 })));
  r.throws('a missing level is refused', () => T.layout(null));
  /* At the widest road a level may declare, a build site beside it must still
     fit inside its own cell and stay clear of the road. This is the property the
     width ceiling exists to protect, so it is measured rather than assumed. */
  const widest = T.layout(variant({ pathWidth: 1.5 }));
  r.expect('at the widest allowed road, a build site beside it still fits',
    widest.plinthSize > 0.4 &&
    widest.plinths.every((p) => widest.road.every((piece) => rectsOverlap(p.rect, piece) === 0)),
    'plinthSize=' + widest.plinthSize.toFixed(3));
  r.throws('a road wider than the widest allowed is refused',
    () => T.layout(variant({ pathWidth: 1.51 })));

  /* ---- build guards ---- */
  r.throws('a zero unitsPerMetre is refused', () => T.build(level, { unitsPerMetre: 0 }));
  r.throws('a negative unitsPerMetre is refused', () => T.build(level, { unitsPerMetre: -1 }));
  r.throws('a non-finite unitsPerMetre is refused', () => T.build(level, { unitsPerMetre: NaN }));
  r.throws('a decor above one is refused', () => T.build(level, { decor: 1.5 }));
  r.throws('a negative decor is refused', () => T.build(level, { decor: -0.1 }));

  return r.result();
}

module.exports = { run };

main(module, run);
