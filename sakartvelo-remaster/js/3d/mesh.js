/* =============================================================================
   Sakartvelo Defenders remaster — mesh builder
   -----------------------------------------------------------------------------
   The geometry contract of docs/UNIFIED-3D-BASELINE.md, in code.

   A Mesh accumulates NON-INDEXED TRIANGLES as a flat array of ten values per
   vertex:

       position xyz (3) · normal xyz (3) · pigment rgb (3) · material kind (1)

   Material identity travels per vertex and is independent of pigment: bronze is
   bronze because its kind says so, not because it is orange. Never classify a
   surface by its colour.

   Primitives
     tri    one triangle, normal from winding
     quad   two triangles, one shared normal
     box    centred block, optional yaw
     stone  chamfered masonry block with dark seams
     ell    ellipsoid
     rod    tapered, capped cylinder between two points
     line   thin rod
     append concatenate another mesh
     appendPlaced  concatenate another mesh, yawed about the vertical axis,
                  scaled and moved — how a cached component becomes an instance

   Winding is counter-clockwise seen from outside, so a face normal computed
   from the winding points outward. Normals are per face: this is flat shading,
   which is what the look calls for and what keeps the shader honest.

   The shape of this contract follows the reference implementation in
   socraticblock/FORNWARD. This is an independent implementation of the same
   contract, written to be read.

   No DOM, no WebGL: this module is pure and is exercised directly from Node.
   ========================================================================== */
const SakartveloMesh = (() => {
  'use strict';

  const STRIDE = 10;
  const TAU = Math.PI * 2;

  /* Bounded cache of immutable unit-circle samples. Never positions, pigments
     or actor state: only the tessellation itself. */
  const circleCache = new Map();
  function circle(n) {
    const hit = circleCache.get(n);
    if (hit) return hit;
    const points = new Array(n + 1);
    for (let i = 0; i <= n; i++) {
      const a = (i * TAU) / n;
      points[i] = [Math.cos(a), Math.sin(a)];
    }
    if (n <= 64 && circleCache.size < 32) circleCache.set(n, points);
    return points;
  }

  /* Pigment in, [r,g,b] out, in 0..1. Accepts 0xRRGGBB or an array. */
  function col(h) {
    if (Array.isArray(h)) return h;
    return [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];
  }

  function shade(h, s) {
    const c = col(h);
    return [
      Math.min(1, Math.max(0, c[0] * s)),
      Math.min(1, Math.max(0, c[1] * s)),
      Math.min(1, Math.max(0, c[2] * s)),
    ];
  }

  function faceNormal(a, b, c) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const x = uy * vz - uz * vy;
    const y = uz * vx - ux * vz;
    const z = ux * vy - uy * vx;
    const len = Math.sqrt(x * x + y * y + z * z) || 1;
    return [x / len, y / len, z / len];
  }

  class Mesh {
    constructor() {
      this.a = [];
    }

    get vertexCount() { return this.a.length / STRIDE; }
    get triangleCount() { return this.a.length / (STRIDE * 3); }

    tri(a, b, c, color, kind, n) {
      const normal = n || faceNormal(a, b, c);
      const [r, g, bl] = col(color);
      const [x, y, z] = normal;
      const k = kind || 0;
      this.a.push(
        a[0], a[1], a[2], x, y, z, r, g, bl, k,
        b[0], b[1], b[2], x, y, z, r, g, bl, k,
        c[0], c[1], c[2], x, y, z, r, g, bl, k
      );
    }

    quad(a, b, c, d, color, kind, n) {
      const normal = n || faceNormal(a, b, c);
      const pigment = col(color);
      this.tri(a, b, c, pigment, kind, normal);
      this.tri(a, c, d, pigment, kind, normal);
    }

    /* Centred block. `angle` yaws about the vertical axis. */
    box(x, y, z, w, h, d, c, kind, angle) {
      const ca = Math.cos(angle || 0);
      const sa = Math.sin(angle || 0);
      const X = w / 2, Y = h / 2, Z = d / 2;
      const f = (a, b, q) => [x + a * ca + q * sa, y + b, z - a * sa + q * ca];
      const p = [
        f(-X, -Y, -Z), f(X, -Y, -Z), f(X, -Y, Z), f(-X, -Y, Z),
        f(-X, Y, -Z), f(X, Y, -Z), f(X, Y, Z), f(-X, Y, Z),
      ];
      this.quad(p[4], p[7], p[6], p[5], c, kind); // top    +Y
      this.quad(p[0], p[1], p[2], p[3], c, kind); // bottom -Y
      this.quad(p[3], p[2], p[6], p[7], c, kind); // front  +Z
      this.quad(p[1], p[0], p[4], p[5], c, kind); // back   -Z
      this.quad(p[2], p[1], p[5], p[6], c, kind); // right  +X
      this.quad(p[0], p[3], p[7], p[4], c, kind); // left   -X
    }

    /* Chamfered masonry block: a dark lower chamfer, a body, a lit upper
       chamfer and a top face. Reads as a cut stone rather than a collision
       tile. Centred, like box. Always masonry kind. */
    stone(x, y, z, w, h, d, c, bevel) {
      const b = Math.min(bevel === undefined ? 0.055 : bevel, w * 0.2, h * 0.25, d * 0.2);
      const a = w / 2, k = d / 2;
      const lo = y - h / 2, hi = y + h / 2;
      const ring = (Y, W, D) => [
        [x - W, Y, z - D], [x + W, Y, z - D], [x + W, Y, z + D], [x - W, Y, z + D],
      ];
      const r0 = ring(lo, a - b * 0.6, k - b * 0.6);
      const r1 = ring(lo + b * 0.65, a, k);
      const r2 = ring(hi - b, a, k);
      const r3 = ring(hi, a - b, k - b);
      const dark = shade(c, 0.78);
      const lit = shade(c, 1.1);
      const top = shade(c, 1.04);
      const M = 1; /* masonry */
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        this.quad(r0[j], r0[i], r1[i], r1[j], dark, M);
        this.quad(r1[j], r1[i], r2[i], r2[j], c, M);
        this.quad(r2[j], r2[i], r3[i], r3[j], lit, M);
      }
      this.quad(r3[0], r3[3], r3[2], r3[1], top, M);
    }

    /* Ellipsoid, faceted. */
    ell(x, y, z, rx, ry, rz, c, kind, segments, rings, ang) {
      const segs = segments || 9;
      const rgs = rings || 5;
      const cs = Math.cos(ang || 0), sn = Math.sin(ang || 0);
      const angles = circle(segs);
      const rows = [];
      for (let j = 0; j <= rgs; j++) {
        const v = (j * Math.PI) / rgs;
        const sv = Math.sin(v), cv = Math.cos(v);
        rows.push(angles.map(([cu, su]) => {
          const a = rx * sv * cu, b = rz * sv * su;
          return [x + a * cs + b * sn, y + ry * cv, z - a * sn + b * cs];
        }));
      }
      for (let j = 0; j < rgs; j++) {
        for (let i = 0; i < segs; i++) {
          const a = rows[j][i], b = rows[j][i + 1];
          const cc = rows[j + 1][i + 1], d = rows[j + 1][i];
          if (j > 0) this.tri(a, b, cc, c, kind);
          if (j < rgs - 1) this.tri(a, cc, d, c, kind);
        }
      }
    }

    /* Tapered cylinder from a to b, radius r1 at a and r2 at b, capped. */
    rod(a, b, r1, r2, c, kind, n) {
      const sides = n || 8;
      const axis = (() => {
        const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
        const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
        return [dx / len, dy / len, dz / len];
      })();
      const ref = Math.abs(axis[1]) > 0.85 ? [1, 0, 0] : [0, 1, 0];
      const u = (() => {
        const x = ref[1] * axis[2] - ref[2] * axis[1];
        const y = ref[2] * axis[0] - ref[0] * axis[2];
        const z = ref[0] * axis[1] - ref[1] * axis[0];
        const len = Math.sqrt(x * x + y * y + z * z) || 1;
        return [x / len, y / len, z / len];
      })();
      const v = [
        axis[1] * u[2] - axis[2] * u[1],
        axis[2] * u[0] - axis[0] * u[2],
        axis[0] * u[1] - axis[1] * u[0],
      ];
      const lower = [];
      const upper = [];
      for (const [cs, sn] of circle(sides)) {
        const x = u[0] * cs + v[0] * sn;
        const y = u[1] * cs + v[1] * sn;
        const z = u[2] * cs + v[2] * sn;
        lower.push([a[0] + x * r1, a[1] + y * r1, a[2] + z * r1]);
        upper.push([b[0] + x * r2, b[1] + y * r2, b[2] + z * r2]);
      }
      for (let i = 0; i < sides; i++) {
        const aa = lower[i], ab = lower[i + 1];
        const ba = upper[i], bb = upper[i + 1];
        this.quad(aa, ab, bb, ba, c, kind);
        if (r1 > 0) this.tri(a, ab, aa, c, kind);
        if (r2 > 0) this.tri(b, ba, bb, c, kind);
      }
    }

    line(a, b, r, c, kind) {
      this.rod(a, b, r, r, c, kind, 5);
    }

    append(m) {
      const src = m.a;
      for (let i = 0; i < src.length; i++) this.a.push(src[i]);
    }

    /* Append `source` rotated about the vertical axis by `yaw`, scaled uniformly
       by `scale`, then moved to (x, y, z). Normals rotate with the model; a
       uniform scale does not change their direction, so they are not rescaled.

       This is how a cached component becomes an instance. The kits build each
       model once and place it many times, so the cost of a frame is a copy and a
       rotation rather than a rebuild.

       Rotation follows box(): a local +X offset `a` and a local +Z offset `q`
       land at (a·cos + q·sin, −a·sin + q·cos). At yaw 0 the model's forward
       direction — local +X — points along world +X. */
    appendPlaced(source, x, y, z, yaw, scale) {
      if (!source || !Array.isArray(source.a)) throw Error('appendPlaced needs a mesh');
      const turn = yaw === undefined ? 0 : yaw;
      const size = scale === undefined ? 1 : scale;
      if (!Number.isFinite(turn)) throw Error('appendPlaced needs a finite yaw');
      if (!Number.isFinite(size) || !(size > 0)) throw Error('appendPlaced needs a positive scale');
      const ca = Math.cos(turn);
      const sa = Math.sin(turn);
      const src = source.a;
      const out = this.a;
      for (let i = 0; i < src.length; i += STRIDE) {
        const px = src[i] * size, py = src[i + 1] * size, pz = src[i + 2] * size;
        const nx = src[i + 3], nz = src[i + 5];
        out.push(
          x + px * ca + pz * sa,
          y + py,
          z - px * sa + pz * ca,
          nx * ca + nz * sa,
          src[i + 4],
          -nx * sa + nz * ca,
          src[i + 6], src[i + 7], src[i + 8], src[i + 9]
        );
      }
      return this;
    }

    /* An up-facing quad, whatever order the four corners were handed over in.

       Overlays — range rings, selection marks, telegraphs — are flat and lie
       above the board. Back-face culling is on, so a quad wound the wrong way is
       simply not drawn, and because its normal is supplied rather than derived
       nothing in the stored data would reveal the mistake. Deriving the winding
       here makes "up-facing" true by construction instead of by care. */
    up(a, b, c, d, color, kind) {
      const derived = faceNormal(a, b, c);
      if (derived[1] >= 0) {
        this.quad(a, b, c, d, color, kind, [0, 1, 0]);
      } else {
        this.quad(a, d, c, b, color, kind, [0, 1, 0]);
      }
      return this;
    }

    /* World-space axis-aligned bounds of every vertex. */
    bounds() {
      const a = this.a;
      if (a.length === 0) {
        return { minX: 0, maxX: 0, minY: 0, maxY: 0, minZ: 0, maxZ: 0 };
      }
      let minX = Infinity, maxX = -Infinity;
      let minY = Infinity, maxY = -Infinity;
      let minZ = Infinity, maxZ = -Infinity;
      for (let i = 0; i < a.length; i += STRIDE) {
        const x = a[i], y = a[i + 1], z = a[i + 2];
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
      }
      return { minX, maxX, minY, maxY, minZ, maxZ };
    }
  }

  /* The yaw that turns a model's forward direction — local +X — towards a
     world direction on the ground plane. See Mesh.appendPlaced for the rotation
     convention this has to agree with. */
  function yawToward(dx, dz) {
    if (!Number.isFinite(dx) || !Number.isFinite(dz)) {
      throw Error('yawToward needs finite direction components');
    }
    const length = Math.sqrt(dx * dx + dz * dz);
    if (!(length > 0)) throw Error('yawToward needs a direction with length');
    return Math.atan2(-dz, dx);
  }

  return Object.freeze({ Mesh, STRIDE, col, shade, faceNormal, circle, yawToward });
})();

if (typeof window !== 'undefined') window.SakartveloMesh = SakartveloMesh;
if (typeof globalThis !== 'undefined') globalThis.SakartveloMesh = SakartveloMesh;
if (typeof module !== 'undefined' && module.exports) module.exports = SakartveloMesh;
