/* =============================================================================
   Sakartvelo Defenders remaster — native WebGL2 presentation
   -----------------------------------------------------------------------------
   The renderer. It owns GL objects and the scene shader; it owns no game state,
   no content and no camera policy.

   One rule shapes this module: it never calls getContext. The WebGL2 context is
   acquired once, by the capability probe, on the real canvas, and handed in. A
   renderer that could create its own context could create a second one, with
   different attributes, and the capability answer would stop describing what
   the player actually sees. tools/verify.js enforces this.

   Geometry contract (docs/UNIFIED-3D-BASELINE.md): non-indexed triangles, ten
   floats per vertex — position, normal, RGB pigment, material kind. Static
   architecture is uploaded once; everything that moves is staged into a second
   buffer each frame, under a ceiling the renderer enforces itself.

   Shading is flat: normals are per face, so the fragment shader never has to
   guess. Material identity comes from the per-vertex kind, never from the
   pigment — the shader branches on the kind number and treats pigment as
   colour only.

   Back-face culling is ON. That is deliberate: the mesh builder promises
   counter-clockwise-from-outside winding, and culling turns a winding mistake
   into missing geometry instead of a picture that happens to look right.
   ========================================================================== */
const SakartveloPresentation = (() => {
  'use strict';

  const STRIDE = 10;
  const BYTES_PER_VERTEX = STRIDE * 4;
  const DEFAULT_PROBE_GRID = 16;

  /* The most dynamic geometry one frame may stage, in vertices. Actors and
     effects are bounded by their own budgets; this is the renderer's own
     ceiling, so a mistake upstream becomes a refusal rather than a buffer that
     grows until the tab dies. */
  const MAX_DYNAMIC_VERTICES = 60000;

  /* The clear colour, as bytes. Kept as integers so the value read back from the
     framebuffer can be compared with it exactly. */
  const BACKGROUND = Object.freeze([20, 17, 12]);

  /* Toward the light, world space, normalised. Upper left, from the viewer's
     side, so a structure's front and top are lit and its right side falls into
     shade. */
  const LIGHT_DIRECTION = Object.freeze(normalize3([-0.45, 0.8, 0.35]));

  function normalize3(v) {
    const length = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) || 1;
    return [v[0] / length, v[1] / length, v[2] / length];
  }

  const VERTEX_SOURCE = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aPigment;
layout(location = 3) in float aKind;

uniform mat4 uViewProjection;

out vec3 vWorld;
out vec3 vNormal;
out vec3 vPigment;
flat out float vKind;

void main() {
  vWorld = aPosition;
  vNormal = aNormal;
  vPigment = aPigment;
  vKind = aKind;
  gl_Position = uViewProjection * vec4(aPosition, 1.0);
}
`;

  /* One program, one branch per material kind. The kind numbers are the ones in
     js/data.js: 0 default, 1 masonry, 2 grain, 3 metal, 4 glossy, 5 unlit,
     6 cloth.

     There are no textures. Every surface detail here is computed from world
     position, which keeps it stable under camera movement and costs nothing to
     upload. */
  const FRAGMENT_SOURCE = `#version 300 es
precision highp float;

in vec3 vWorld;
in vec3 vNormal;
in vec3 vPigment;
flat in float vKind;

uniform vec3 uLightDirection;
uniform vec3 uViewDirection;
uniform vec3 uSky;
uniform vec3 uGround;
uniform vec3 uSun;
uniform float uTime;

out vec4 outColor;

float hash3(vec3 cell) {
  vec3 q = fract(cell * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yxz + 33.33);
  return fract((q.x + q.y) * q.z);
}

void main() {
  int kind = int(vKind + 0.5);

  /* Unlit surfaces are exactly their pigment: a telegraph or a marker must not
     change brightness with the light. */
  if (kind == 5) {
    outColor = vec4(vPigment, 1.0);
    return;
  }

  vec3 normal = normalize(vNormal);
  vec3 base = vPigment;
  float wrap = 0.0;
  float specular = 0.0;
  float shininess = 24.0;

  if (kind == 1) {
    /* Masonry: faint block-scale mottling so a cut stone does not read as a flat
       fill. Bounded to a few percent, and keyed to world position. */
    base *= 0.93 + 0.14 * hash3(floor(vWorld * 7.0));
  } else if (kind == 2) {
    /* Grain: bands along the timber. */
    base *= 0.92 + 0.08 * sin((vWorld.x + vWorld.y * 0.6 + vWorld.z) * 42.0);
  } else if (kind == 3) {
    /* Metal: identified by its kind, not by being orange. */
    shininess = 56.0;
    specular = 0.55;
  } else if (kind == 4) {
    /* Glossy: the river. The only surface in this slice that moves, and the
       only one that reads uTime. */
    float ripple = sin(vWorld.x * 7.0 + uTime * 1.9) * sin(vWorld.z * 5.0 - uTime * 1.4);
    base *= 0.94 + 0.10 * ripple;
    normal = normalize(normal + vec3(ripple * 0.10, 0.0, ripple * 0.10));
    shininess = 40.0;
    specular = 0.35;
  } else if (kind == 6) {
    /* Cloth: light wraps around the fold instead of stopping at the terminator. */
    wrap = 0.45;
  }

  float ndl = dot(normal, uLightDirection);
  float diffuse = clamp((ndl + wrap) / (1.0 + wrap), 0.0, 1.0);
  vec3 ambient = mix(uGround, uSky, normal.y * 0.5 + 0.5);
  vec3 halfVector = normalize(uLightDirection + uViewDirection);
  float highlight = specular * pow(clamp(dot(normal, halfVector), 0.0, 1.0), shininess);

  vec3 lit = base * (ambient + uSun * diffuse) + vec3(highlight);
  outColor = vec4(clamp(lit, 0.0, 1.0), 1.0);
}
`;

  /* ------------------------------------------------------------- plumbing -- */

  function projectionModule() {
    const found = (typeof globalThis !== 'undefined' && globalThis.SakartveloProjection) || null;
    if (!found) throw Error('SakartveloPresentation needs js/3d/projection.js to be loaded first');
    return found;
  }

  function qualityModule() {
    const found = (typeof globalThis !== 'undefined' && globalThis.SakartveloQuality) || null;
    if (!found) throw Error('SakartveloPresentation needs js/3d/quality.js to be loaded first');
    return found;
  }

  function devicePixelRatio() {
    const ratio = typeof globalThis !== 'undefined' ? globalThis.devicePixelRatio : 1;
    return Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
  }

  function compile(gl, type, source, label) {
    const shader = gl.createShader(type);
    if (!shader) throw Error('Could not create the ' + label + ' shader');
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader) || 'no diagnostic was provided';
      gl.deleteShader(shader);
      throw Error('The ' + label + ' shader did not compile: ' + log);
    }
    return shader;
  }

  function link(gl) {
    const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX_SOURCE, 'vertex');
    let fragment = null;
    let program = null;
    try {
      fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT_SOURCE, 'fragment');
      program = gl.createProgram();
      if (!program) throw Error('Could not create the scene program');
      gl.attachShader(program, vertex);
      gl.attachShader(program, fragment);
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        throw Error('The scene program did not link: ' + (gl.getProgramInfoLog(program) || 'no diagnostic'));
      }
    } catch (error) {
      if (program) gl.deleteProgram(program);
      if (fragment) gl.deleteShader(fragment);
      gl.deleteShader(vertex);
      throw error;
    }
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    return program;
  }

  /* The vertex layout, identical for both buffers: position, normal, pigment
     and kind, ten floats per vertex. */
  function bindLayout(gl, vao, buffer) {
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, BYTES_PER_VERTEX, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, BYTES_PER_VERTEX, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, BYTES_PER_VERTEX, 24);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, BYTES_PER_VERTEX, 36);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }

  /* ---------------------------------------------------------------- create -- */

  /* options
       gl       the WebGL2 context the capability probe acquired. Required.
       quality  a level name or a resolved profile. Defaults to 'balanced'. */
  function create(canvas, options) {
    const opts = options || {};
    if (!canvas) throw Error('SakartveloPresentation.create needs a canvas');
    const gl = opts.gl;
    if (!gl) {
      throw Error('SakartveloPresentation.create needs the WebGL2 context the capability probe acquired');
    }
    const quality = qualityModule();
    const projection = projectionModule();
    const profile = typeof opts.quality === 'string'
      ? quality.resolve(opts.quality)
      : (opts.quality || quality.resolve('balanced'));

    const program = link(gl);
    const location = {
      uViewProjection: gl.getUniformLocation(program, 'uViewProjection'),
      uLightDirection: gl.getUniformLocation(program, 'uLightDirection'),
      uViewDirection: gl.getUniformLocation(program, 'uViewDirection'),
      uSky: gl.getUniformLocation(program, 'uSky'),
      uGround: gl.getUniformLocation(program, 'uGround'),
      uSun: gl.getUniformLocation(program, 'uSun'),
      uTime: gl.getUniformLocation(program, 'uTime'),
    };

    const buffer = gl.createBuffer();
    const vao = gl.createVertexArray();
    if (!buffer || !vao) throw Error('Could not create the scene vertex array');
    bindLayout(gl, vao, buffer);

    /* A second buffer for everything that moves. It exists because the actors
       arrive with slice 3: a board that never changes and an army that does
       cannot share one static upload. */
    const dynamicBuffer = gl.createBuffer();
    const dynamicVao = gl.createVertexArray();
    if (!dynamicBuffer || !dynamicVao) throw Error('Could not create the dynamic vertex array');
    bindLayout(gl, dynamicVao, dynamicBuffer);

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.frontFace(gl.CCW);

    let staticSource = null;
    let staticCount = 0;
    let staticBytes = 0;
    let staticUploads = 0;
    let dynamicCount = 0;
    let dynamicBytes = 0;
    let dynamicCapacity = 0;
    let dynamicUploads = 0;
    let dynamicGrowths = 0;
    let draws = 0;
    let viewProjection = null;
    let viewDirection = [0, 1, 0];
    let lastTime = 0;

    /* Static architecture is uploaded once. Passing the same mesh again is a
       no-op, so a caller may hand the geometry over on every frame without
       paying for it. */
    function setStatic(mesh) {
      if (mesh === staticSource) return false;
      if (!mesh || !Array.isArray(mesh.a) && !(mesh.a instanceof Float32Array)) {
        throw Error('setStatic needs a mesh');
      }
      const data = mesh.a instanceof Float32Array ? mesh.a : new Float32Array(mesh.a);
      if (data.length === 0 || data.length % STRIDE !== 0) {
        throw Error('A mesh must hold a whole number of ten-float vertices');
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      staticSource = mesh;
      staticCount = data.length / STRIDE;
      staticBytes = data.length * 4;
      staticUploads++;
      return true;
    }

    /* Stage everything that moves this frame.

       Unlike the static buffer there is no identity check: a dynamic mesh is
       usually the same object mutated in place, so "same object" would mean
       "same picture" and the frame would freeze. Callers hand it over on every
       frame they have anything to draw, and pass null when they do not.

       The upload reuses the buffer once it is big enough, so a steady state
       costs a copy rather than a reallocation. Growth is counted, because a
       dynamic buffer that reallocates every frame is a defect worth seeing. */
    function setDynamic(mesh) {
      if (mesh === null || mesh === undefined) {
        dynamicCount = 0;
        dynamicBytes = 0;
        return false;
      }
      if (!Array.isArray(mesh.a) && !(mesh.a instanceof Float32Array)) {
        throw Error('setDynamic needs a mesh or null');
      }
      const data = mesh.a instanceof Float32Array ? mesh.a : new Float32Array(mesh.a);
      if (data.length % STRIDE !== 0) {
        throw Error('A mesh must hold a whole number of ten-float vertices');
      }
      if (data.length === 0) {
        dynamicCount = 0;
        dynamicBytes = 0;
        return false;
      }
      if (data.length > MAX_DYNAMIC_VERTICES * STRIDE) {
        throw Error('A frame may stage at most ' + MAX_DYNAMIC_VERTICES +
          ' dynamic vertices, not ' + (data.length / STRIDE));
      }

      gl.bindBuffer(gl.ARRAY_BUFFER, dynamicBuffer);
      if (data.length <= dynamicCapacity) {
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
      } else {
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
        dynamicCapacity = data.length;
        dynamicGrowths++;
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, null);

      dynamicCount = data.length / STRIDE;
      dynamicBytes = data.length * 4;
      dynamicUploads++;
      return true;
    }

    /* Size the backing store for the CSS box, under the quality profile's cap.
       The CSS box itself is never changed. */
    function resize(box) {
      if (!box || !(box.width > 0) || !(box.height > 0)) {
        throw Error('resize needs a positive CSS box');
      }
      const size = quality.backingSize(profile, box.width, box.height, devicePixelRatio());
      if (canvas.width !== size.width || canvas.height !== size.height) {
        canvas.width = size.width;
        canvas.height = size.height;
      }
      gl.viewport(0, 0, canvas.width, canvas.height);
      return size;
    }

    /* Frame a world-space box for the current backing store's aspect. */
    function fit(bounds, fitOptions) {
      const aspect = canvas.width / canvas.height;
      const framed = projection.frameBoard(bounds, aspect, fitOptions);
      viewProjection = new Float32Array(framed.viewProjection);
      viewDirection = framed.viewDirection;
      return framed;
    }

    function camera() {
      return viewProjection ? Array.prototype.slice.call(viewProjection) : null;
    }

    function draw(frame) {
      if (gl.isContextLost()) return false;
      if (!viewProjection || staticCount === 0) return false;
      if (frame && Number.isFinite(frame.time)) lastTime = frame.time;

      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(BACKGROUND[0] / 255, BACKGROUND[1] / 255, BACKGROUND[2] / 255, 1);
      gl.clearDepth(1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      gl.useProgram(program);
      gl.uniformMatrix4fv(location.uViewProjection, false, viewProjection);
      gl.uniform3fv(location.uLightDirection, LIGHT_DIRECTION);
      gl.uniform3fv(location.uViewDirection, viewDirection);
      gl.uniform3fv(location.uSky, [0.40, 0.43, 0.48]);
      gl.uniform3fv(location.uGround, [0.19, 0.16, 0.12]);
      gl.uniform3fv(location.uSun, [0.75, 0.72, 0.64]);
      gl.uniform1f(location.uTime, lastTime);

      gl.bindVertexArray(vao);
      gl.drawArrays(gl.TRIANGLES, 0, staticCount);
      gl.bindVertexArray(null);

      if (dynamicCount > 0) {
        gl.bindVertexArray(dynamicVao);
        gl.drawArrays(gl.TRIANGLES, 0, dynamicCount);
        gl.bindVertexArray(null);
      }

      draws++;
      return true;
    }

    /* Draw, then read a grid of pixels back from the framebuffer.

       This is the only way to know what is actually on screen. A frame counter
       proves that a function was called; it says nothing about whether anything
       was drawn. readPixels must happen in the same task as the draw, because
       the drawing buffer is not preserved between frames.

       Rows are reported top-down (row 0 is the top of the picture) so a caller
       can compare a sample with toScreen() without flipping, and every sample
       carries the pixel it came from. */
    function probe(gridSize) {
      const grid = Number.isInteger(gridSize) && gridSize > 0 ? gridSize : DEFAULT_PROBE_GRID;
      if (!draw({ time: lastTime })) return null;

      const width = canvas.width;
      const height = canvas.height;
      const pixel = new Uint8Array(4);
      const samples = [];
      const seen = new Set();
      let nonBackground = 0;

      for (let row = 0; row < grid; row++) {
        for (let col = 0; col < grid; col++) {
          const px = Math.min(width - 1, Math.floor(((col + 0.5) / grid) * width));
          const py = Math.min(height - 1, Math.floor(((row + 0.5) / grid) * height));
          gl.readPixels(px, py, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
          const rgb = [pixel[0], pixel[1], pixel[2]];
          seen.add(rgb.join(','));
          const isBackground =
            rgb[0] === BACKGROUND[0] && rgb[1] === BACKGROUND[1] && rgb[2] === BACKGROUND[2];
          if (!isBackground) nonBackground++;
          samples.push(Object.freeze({
            col,
            row,
            px,
            py,
            /* CSS-style: distance from the top of the picture. */
            top: height - 1 - py,
            rgb: Object.freeze(rgb),
            background: isBackground,
          }));
        }
      }

      return Object.freeze({
        width,
        height,
        grid,
        time: lastTime,
        background: Object.freeze([BACKGROUND[0], BACKGROUND[1], BACKGROUND[2]]),
        samples: Object.freeze(samples),
        distinct: seen.size,
        nonBackground,
      });
    }

    /* Read specific pixels back, after drawing. `points` are [x, y] in
       backing-store pixels with y measured from the TOP of the picture, the same
       convention toScreen() answers in, so a caller can ask "what is drawn
       where the level says the road is" without flipping anything itself. */
    function readPixels(points) {
      if (!Array.isArray(points) || points.length === 0) return null;
      if (!draw({ time: lastTime })) return null;
      const width = canvas.width;
      const height = canvas.height;
      const pixel = new Uint8Array(4);
      const out = [];
      for (const point of points) {
        if (!point || !Number.isFinite(point[0]) || !Number.isFinite(point[1])) {
          throw Error('readPixels needs finite [x, y] pairs');
        }
        const px = Math.min(width - 1, Math.max(0, Math.floor(point[0])));
        const py = Math.min(height - 1, Math.max(0, Math.floor(height - 1 - point[1])));
        gl.readPixels(px, py, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        out.push(Object.freeze([pixel[0], pixel[1], pixel[2]]));
      }
      return Object.freeze(out);
    }

    function stats() {
      return Object.freeze({
        staticVertices: staticCount,
        staticBytes,
        staticUploads,
        dynamicVertices: dynamicCount,
        dynamicBytes,
        dynamicUploads,
        dynamicCapacity,
        dynamicGrowths,
        draws,
        backingWidth: canvas.width,
        backingHeight: canvas.height,
        quality: profile.level,
      });
    }

    function dispose() {
      gl.deleteVertexArray(vao);
      gl.deleteBuffer(buffer);
      gl.deleteVertexArray(dynamicVao);
      gl.deleteBuffer(dynamicBuffer);
      gl.deleteProgram(program);
    }

    return Object.freeze({
      resize,
      fit,
      camera,
      setStatic,
      setDynamic,
      draw,
      probe,
      readPixels,
      stats,
      dispose,
      profile,
    });
  }

  return Object.freeze({
    create,
    STRIDE,
    MAX_DYNAMIC_VERTICES,
    BACKGROUND,
    LIGHT_DIRECTION,
  });
})();

if (typeof window !== 'undefined') window.SakartveloPresentation = SakartveloPresentation;
if (typeof globalThis !== 'undefined') globalThis.SakartveloPresentation = SakartveloPresentation;
if (typeof module !== 'undefined' && module.exports) module.exports = SakartveloPresentation;
