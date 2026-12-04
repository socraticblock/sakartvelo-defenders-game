#!/usr/bin/env node
/* =============================================================================
   Sakartvelo Defenders remaster — content suite
   -----------------------------------------------------------------------------
   js/data.js is the single content authority, so its shape is checked here: the
   world scale, the material-kind table, the live level, and the path walker that
   everything else derives "what is road" from.

   Expectations are derived independently where they can be. The expected number
   of road cells, for instance, is counted from the waypoints by hand arithmetic
   in this file rather than read back from the function under test — a suite that
   re-derives its expectation from the code it verifies proves nothing.

   Usage:  node tools/data-test.js
   ========================================================================== */
'use strict';

const path = require('node:path');
const { makeRecorder, main } = require('./check.js');

const ROOT = path.resolve(__dirname, '..');
const DATA_PATH = path.join(ROOT, 'js', 'data.js');
const TERRAIN_PATH = path.join(ROOT, 'js', '3d', 'terrain.js');
const MESH_PATH = path.join(ROOT, 'js', '3d', 'mesh.js');

require(MESH_PATH);
require(DATA_PATH);
require(TERRAIN_PATH);

const D = require(DATA_PATH);
const T = require(TERRAIN_PATH);

function run() {
  const r = makeRecorder();

  /* ---- the world scale ---- */
  r.expect('units per metre is a positive finite number',
    Number.isFinite(D.UNITS_PER_METRE) && D.UNITS_PER_METRE > 0, String(D.UNITS_PER_METRE));

  /* ---- the material-kind table ---- */
  const kindNames = Object.keys(D.KIND);
  const kindValues = kindNames.map((name) => D.KIND[name]);
  r.expect('the kind table names seven kinds',
    kindNames.length === 7, kindNames.join(','));
  r.expect('every kind value is a distinct integer from 0 to 6',
    kindValues.every((v) => Number.isInteger(v) && v >= 0 && v <= 6) &&
    new Set(kindValues).size === kindValues.length,
    kindValues.join(','));
  r.expect('the kinds the shader branches on are present',
    ['DEFAULT', 'MASONRY', 'GRAIN', 'METAL', 'GLOSSY', 'UNLIT', 'CLOTH']
      .every((name) => Object.prototype.hasOwnProperty.call(D.KIND, name)), kindNames.join(','));
  r.throws('the kind table cannot be edited after load', () => { D.KIND.METAL = 99; });

  /* ---- exactly one level is live ---- */
  const levelIds = Object.keys(D.LEVELS);
  r.expect('exactly one level is authored', levelIds.length === 1, levelIds.join(','));
  r.expect('the live level id names that level',
    levelIds[0] === D.LIVE_LEVEL_ID, D.LIVE_LEVEL_ID);
  r.expect('level() with no argument returns the live level',
    D.level() === D.LEVELS[D.LIVE_LEVEL_ID], '');
  r.expect('level(id) returns the live level by id',
    D.level(D.LIVE_LEVEL_ID) === D.level(), '');
  r.throws('an unknown level id is refused rather than defaulted',
    () => D.level('no-such-level'));
  r.throws('an empty level id is refused rather than defaulted',
    () => D.level(''));

  const level = D.level();

  /* ---- the level cannot be edited from under the game ---- */
  r.throws('the level is frozen', () => { level.pathWidth = 2; });
  r.throws('the level path is frozen', () => { level.path.push([0, 0]); });
  r.throws('a waypoint is frozen', () => { level.path[0][0] = 99; });
  r.throws('the grid is frozen', () => { level.grid.cols = 99; });

  /* ---- the recorded layout decision ---- */
  r.expect('the path enters at the bottom row of the grid',
    level.path[0][1] === level.grid.rows - 1, 'entry row=' + level.path[0][1]);
  r.expect('the path exits at the top row of the grid',
    level.path[level.path.length - 1][1] === 0,
    'exit row=' + level.path[level.path.length - 1][1]);
  r.expect('the river runs to the right-hand edge of the world',
    level.river.x1 === level.grid.cols + level.skirt,
    'river x1=' + level.river.x1 + ' world edge=' + (level.grid.cols + level.skirt));
  r.expect('the river starts inside the grid',
    level.river.x0 >= 1 && level.river.x0 < level.grid.cols, 'x0=' + level.river.x0);

  /* ---- pathCells, against an expectation derived here ---- */
  const handBuilt = {
    id: 'hand-built',
    grid: { cols: 6, rows: 6 },
    path: [[1, 5], [1, 2], [4, 2]],
  };
  const expected = new Set([
    '1,5', '1,4', '1,3', '1,2',
    '2,2', '3,2', '4,2',
  ]);
  const produced = D.pathCells(handBuilt);
  r.expect('pathCells walks a two-segment path exactly',
    produced.size === expected.size && Array.from(expected).every((key) => produced.has(key)),
    'produced=' + Array.from(produced).join(' '));
  r.expect('pathCells counts each corner once',
    produced.size === 7, 'size=' + produced.size);

  r.throws('a diagonal path segment is refused by the walker',
    () => D.pathCells({ id: 'diagonal', grid: { cols: 4, rows: 4 }, path: [[0, 0], [2, 2]] }));
  r.throws('a zero-length path segment is refused by the walker',
    () => D.pathCells({ id: 'degenerate', grid: { cols: 4, rows: 4 }, path: [[1, 1], [1, 1]] }));

  /* ---- the live level, counted independently ---- */
  let steps = 0;
  for (let i = 0; i < level.path.length - 1; i++) {
    const [ax, ay] = level.path[i];
    const [bx, by] = level.path[i + 1];
    steps += Math.abs(bx - ax) + Math.abs(by - ay);
  }
  const road = D.pathCells(level);
  r.expect('the live road covers one cell per step, plus the entry',
    road.size === steps + 1, 'cells=' + road.size + ' steps=' + steps);
  r.expect('the road is a simple path with no cell visited twice',
    road.size === steps + 1, '');
  r.expect('six build sites are authored', level.plinths.length === 6, String(level.plinths.length));
  r.expect('two wall slots are authored', level.wallSlots.length === 2, String(level.wallSlots.length));

  const onRoad = level.plinths.filter(([c, row]) => road.has(c + ',' + row));
  r.expect('no build site sits on the road', onRoad.length === 0,
    onRoad.length ? JSON.stringify(onRoad) : '');
  const offRoad = level.wallSlots.filter(([c, row]) => !road.has(c + ',' + row));
  r.expect('every wall slot sits on the road', offRoad.length === 0,
    offRoad.length ? JSON.stringify(offRoad) : '');
  const inRiver = level.plinths.concat(level.wallSlots).filter(([c]) => c >= level.river.x0);
  r.expect('nothing is authored in the river', inRiver.length === 0,
    inRiver.length ? JSON.stringify(inRiver) : '');

  /* ---- the live level passes the validator that owns the rules ---- */
  let validated = false;
  try {
    T.validate(level);
    validated = true;
  } catch (error) {
    validated = false;
    r.bad('the live level passes validation', String((error && error.message) || error));
  }
  if (validated) r.ok('the live level passes validation', '');

  return r.result();
}

module.exports = { run };

main(module, run);
