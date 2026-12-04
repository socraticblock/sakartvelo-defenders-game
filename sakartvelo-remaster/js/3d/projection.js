/* =============================================================================
   Sakartvelo Defenders remaster — world projection
   -----------------------------------------------------------------------------
   Two jobs, and nothing else:

     1. The camera maths. An orthographic camera, tilted away from straight
        down, framed so a world-space box fits the viewport at whatever aspect
        the viewport happens to have.
     2. The input seam. Screen pixels <-> points on the ground plane, through the
        same view-projection matrix the renderer draws with.

   The second job is the reason the first job lives here and not inside the
   renderer: the matrix that draws a frame and the matrix that turns a tap into
   a world position must be ONE matrix, or a tap lands somewhere the picture does
   not show. Keeping both here, pure and testable from Node, is what makes that
   checkable rather than hoped for.

   Coordinates
     Render space: X right, Y height, Z toward the viewer.
     Sim space:    x right, y DOWN the screen. Sim x/y maps to render X/Z.

   Because the camera looks down and is tilted toward +Z, and its up vector is
   -Z, a render Z increase moves DOWN the screen. That is exactly sim y, so the
   mapping needs no mirroring: x still increases to the right.

   No DOM, no WebGL, no game state.
   ========================================================================== */
const SakartveloProjection = (() => {
  'use strict';

  /* A view-projection matrix is only usable for input if it is affine: with a
     perspective divide the ground-plane inversion below would be wrong, and
     wrong quietly. The tolerance is loose enough for float32 upload. */
  const AFFINE_TOLERANCE = 1e-6;
  const SINGULAR_TOLERANCE = 1e-10;

  /* Radians away from straight down. Zero is a pure plan view; larger values
     show more of a structure's front face and compress the board vertically. */
  const DEFAULT_TILT = Math.PI / 6;

  /* Fraction of slack added around the fitted board so it never touches the
     viewport edge. */
  const DEFAULT_MARGIN = 0.04;

  /* ------------------------------------------------------------- vectors -- */

  function subtract(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function cross(a, b) {
    return [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ];
  }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function normalize(v) {
    const length = Math.sqrt(dot(v, v));
    if (!(length > 0)) throw Error('Cannot normalise a zero-length vector');
    return [v[0] / length, v[1] / length, v[2] / length];
  }

  /* ------------------------------------------------------------ matrices -- */
  /* All matrices are 16 numbers, column-major: element [col * 4 + row]. This is
     the layout WebGL expects, so nothing is transposed on upload. */

  function isMatrix(m) {
    return !!m && m.length === 16 && Array.prototype.every.call(m, Number.isFinite);
  }

  /* View matrix for a camera at `eye` looking at `target`. */
  function lookAt(eye, target, up) {
    const forward = normalize(subtract(target, eye));
    const right = normalize(cross(forward, up));
    const cameraUp = cross(right, forward);
    return [
      right[0], cameraUp[0], -forward[0], 0,
      right[1], cameraUp[1], -forward[1], 0,
      right[2], cameraUp[2], -forward[2], 0,
      -dot(right, eye), -dot(cameraUp, eye), dot(forward, eye), 1,
    ];
  }

  /* Orthographic projection over a view volume. `near` and `far` are distances
     in front of the camera. */
  function orthographic(left, right, bottom, top, near, far) {
    const width = right - left;
    const height = top - bottom;
    const depth = far - near;
    if (!(width > 0) || !(height > 0) || !(depth > 0)) {
      throw Error('Degenerate orthographic volume');
    }
    return [
      2 / width, 0, 0, 0,
      0, 2 / height, 0, 0,
      0, 0, -2 / depth, 0,
      -(right + left) / width, -(top + bottom) / height, -(far + near) / depth, 1,
    ];
  }

  /* a * b: the transform b is applied first. */
  function multiply(a, b) {
    const out = new Array(16);
    for (let col = 0; col < 4; col++) {
      for (let row = 0; row < 4; row++) {
        let sum = 0;
        for (let k = 0; k < 4; k++) sum += a[k * 4 + row] * b[col * 4 + k];
        out[col * 4 + row] = sum;
      }
    }
    return out;
  }

  /* Transform a point, returning clip space [x, y, z, w]. */
  function transform(m, p) {
    return [
      m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
      m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
      m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
      m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15],
    ];
  }

  /* ------------------------------------------------------------- framing -- */

  /* A camera that shows `bounds` — a world-space box — filling as much of a
     viewport of the given aspect as it can without cropping it.

     The eight corners of the box are taken into camera space, and the
     orthographic volume is the smallest that contains them. Whichever axis is
     then too generous for the viewport's aspect is expanded, so the board is
     never cropped and never stretched: the extra room becomes background.

     Returns the matrices, the extents, and the constant direction toward the
     eye, which an orthographic camera has (and which the shader needs for
     specular highlights). */
  function frameBoard(bounds, aspect, options) {
    const opts = options || {};
    const tilt = opts.tilt === undefined ? DEFAULT_TILT : opts.tilt;
    const margin = opts.margin === undefined ? DEFAULT_MARGIN : opts.margin;

    if (!bounds) throw Error('Board bounds are required');
    const box = [bounds.minX, bounds.maxX, bounds.minY, bounds.maxY, bounds.minZ, bounds.maxZ];
    if (!box.every(Number.isFinite)) throw Error('Board bounds must be six finite numbers');
    if (!(bounds.maxX > bounds.minX) || !(bounds.maxZ > bounds.minZ) || !(bounds.maxY >= bounds.minY)) {
      throw Error('Board bounds enclose nothing');
    }
    if (!Number.isFinite(aspect) || !(aspect > 0)) throw Error('Aspect must be a positive number');
    if (!Number.isFinite(tilt) || tilt < 0 || tilt > 1.2) {
      throw Error('Tilt must be between 0 and 1.2 radians');
    }
    if (!Number.isFinite(margin) || margin < 0 || margin > 1) {
      throw Error('Margin must be between 0 and 1');
    }

    const centre = [
      (bounds.minX + bounds.maxX) / 2,
      (bounds.minY + bounds.maxY) / 2,
      (bounds.minZ + bounds.maxZ) / 2,
    ];
    const diagonal = Math.sqrt(
      (bounds.maxX - bounds.minX) ** 2 +
      (bounds.maxY - bounds.minY) ** 2 +
      (bounds.maxZ - bounds.minZ) ** 2
    );
    /* With an orthographic camera the eye distance changes nothing but the
       clipping range, so it is placed well outside the board. */
    const distance = diagonal * 2 + 1;
    const eye = [
      centre[0],
      centre[1] + Math.cos(tilt) * distance,
      centre[2] + Math.sin(tilt) * distance,
    ];
    /* Up is -Z: the top of the board (row 0) is the top of the screen. This
       stays non-degenerate even at zero tilt, because the camera then looks
       straight down and -Z is perpendicular to that. */
    const view = lookAt(eye, centre, [0, 0, -1]);

    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;
    let minZ = Infinity, maxZ = -Infinity;
    for (const x of [bounds.minX, bounds.maxX]) {
      for (const y of [bounds.minY, bounds.maxY]) {
        for (const z of [bounds.minZ, bounds.maxZ]) {
          const c = transform(view, [x, y, z]);
          if (c[0] < minX) minX = c[0];
          if (c[0] > maxX) maxX = c[0];
          if (c[1] < minY) minY = c[1];
          if (c[1] > maxY) maxY = c[1];
          if (c[2] < minZ) minZ = c[2];
          if (c[2] > maxZ) maxZ = c[2];
        }
      }
    }

    const midX = (minX + maxX) / 2;
    const midY = (minY + maxY) / 2;
    let halfWidth = ((maxX - minX) / 2) * (1 + margin);
    let halfHeight = ((maxY - minY) / 2) * (1 + margin);
    if (halfWidth / halfHeight > aspect) halfHeight = halfWidth / aspect;
    else halfWidth = halfHeight * aspect;

    const extents = Object.freeze({
      left: midX - halfWidth,
      right: midX + halfWidth,
      bottom: midY - halfHeight,
      top: midY + halfHeight,
      /* Camera space looks down -Z, so the nearest corner has the largest z. */
      near: Math.max(0.01, -maxZ - 1),
      far: -minZ + 1,
    });
    const projection = orthographic(
      extents.left, extents.right, extents.bottom, extents.top, extents.near, extents.far
    );

    return Object.freeze({
      view,
      projection,
      viewProjection: multiply(projection, view),
      extents,
      eye,
      tilt,
      viewDirection: normalize(subtract(eye, centre)),
      /* The fitted board in camera space, before the aspect expansion. A test
         uses this to prove the board is inside the volume that was drawn. */
      fitted: Object.freeze({ width: maxX - minX, height: maxY - minY }),
    });
  }

  /* ---------------------------------------------------------- input seam -- */

  function assertUsable(vp, width, height) {
    if (!isMatrix(vp)) throw Error('Expected a 4x4 matrix of finite numbers');
    const nonAffine =
      Math.abs(vp[3]) + Math.abs(vp[7]) + Math.abs(vp[11]) + Math.abs(vp[15] - 1);
    if (nonAffine > AFFINE_TOLERANCE) {
      throw Error('Expected an affine orthographic camera: a perspective matrix would break input silently');
    }
    if (!Number.isFinite(width) || !Number.isFinite(height) || !(width > 0) || !(height > 0)) {
      throw Error('Expected a positive display size');
    }
  }

  /* Screen pixels (CSS, origin top-left) -> the point on the ground plane
     (render Y = 0) under them, as render { x, z }.

     With Y = 0 the clip-space x and y are a 2x2 linear function of X and Z plus
     a translation, so the inverse is exact — no iteration, no approximation. */
  function ground(vp, width, height, px, py) {
    assertUsable(vp, width, height);
    if (!Number.isFinite(px) || !Number.isFinite(py)) {
      throw Error('Expected finite screen coordinates');
    }
    const a = vp[0], b = vp[8], c = vp[1], d = vp[9];
    const determinant = a * d - b * c;
    if (!Number.isFinite(determinant) || Math.abs(determinant) < SINGULAR_TOLERANCE) {
      throw Error('The camera ground plane is singular');
    }
    const u = (2 * px) / width - 1 - vp[12];
    const v = 1 - (2 * py) / height - vp[13];
    return { x: (d * u - b * v) / determinant, z: (a * v - c * u) / determinant };
  }

  /* Render { x, z } at height `y` (default 0) -> screen pixels. The exact
     inverse of ground() when y is 0, and the answer to "where on screen is the
     top of that tower" when it is not. */
  function screen(vp, width, height, x, z, y) {
    assertUsable(vp, width, height);
    const height3 = y === undefined ? 0 : y;
    if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(height3)) {
      throw Error('Expected finite world coordinates');
    }
    const clipX = vp[0] * x + vp[4] * height3 + vp[8] * z + vp[12];
    const clipY = vp[1] * x + vp[5] * height3 + vp[9] * z + vp[13];
    return {
      x: ((clipX + 1) / 2) * width,
      y: ((1 - clipY) / 2) * height,
    };
  }

  /* A screen-space movement expressed on the ground plane. The mapping is
     affine, so the answer does not depend on where the drag started and no
     start point is needed. Any dead zone or speed threshold belongs in screen
     space, before this is called. */
  function delta(vp, width, height, dx, dy) {
    const from = ground(vp, width, height, 0, 0);
    const to = ground(vp, width, height, dx, dy);
    return { x: to.x - from.x, z: to.z - from.z };
  }

  return Object.freeze({
    DEFAULT_TILT,
    DEFAULT_MARGIN,
    lookAt,
    orthographic,
    multiply,
    transform,
    frameBoard,
    ground,
    screen,
    delta,
  });
})();

if (typeof window !== 'undefined') window.SakartveloProjection = SakartveloProjection;
if (typeof globalThis !== 'undefined') globalThis.SakartveloProjection = SakartveloProjection;
if (typeof module !== 'undefined' && module.exports) module.exports = SakartveloProjection;
