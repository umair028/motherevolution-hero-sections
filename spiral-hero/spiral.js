/* Photo spiral drawn with plain WebGL2. No libraries.
   Photos come from window.SPIRAL_PHOTOS (see photos.js). */
(() => {
  "use strict";

  const SETTINGS = {
    // Shape. Lengths are in spiral radii, angles in degrees.
    size: 0.3,          // radius on screen as a share of the stage width
    maxHeight: 0.5,     // ...but never more than this share of the stage height
    photoWidth: 47,
    photoRatio: 1.667,
    gap: 2.5,
    drop: 0.261,        // how far each photo sits below the one before it
    slope: 0.324,       // how much of that drop shows as a slant within a photo
    camera: 4.7,        // distance of the viewer from the axis
    backFade: 0.3,      // how far the photos behind fade into the background

    // Rims
    flare: 0.15,        // how far the corners curl away at the left and right rim
    flareZone: 26,
    smear: 0.8,
    fringe: 0,          // orange and blue edges at the rims; 0.85 was the original, 0 keeps the photos black and white

    // Motion
    drift: 2.6,         // degrees per second, positive = near side moves left
    settle: 9,          // how quickly it catches up with a drag or scroll
    sway: 0.34,         // how far the ribbon tilts when it is moving fast
    scrollSpeed: 0.1,   // degrees per scrolled pixel
    introSeconds: 2.4,
    introTurn: 200,     // degrees it unwinds while arriving
  };

  const RAD = Math.PI / 180;
  const RIM_SKIP = 13.8 * RAD; // photos slip past each rim by this much, so less time is spent edge-on
  const HALF_TURN = Math.PI - RIM_SKIP;
  const RIM = Math.acos(1 / SETTINGS.camera); // the angle at which the wall turns out of sight

  /* ---------- Shaders ---------- */

  // Shared by the photos and the colour fringes: where a point of the ribbon lands on screen.
  const RIBBON = `
uniform vec2 uView;
uniform float uFocal, uCamera, uCentre, uWidth, uHeight, uRowY, uSlant, uSway;
uniform float uHalfTurn, uSkip, uRim, uZone, uFlare;
out float vNear;   // 1 = closest to the viewer, -1 = furthest
out float vFacing; // above 0 = near half of the spiral
out float vEdge;   // 0 to 1 across the flare zone
out float vX;

float rimCurve(float angle) {
  float a = abs(mod(angle + 3.14159265, 6.2831853) - 3.14159265);
  return clamp(1.0 - abs(a - uRim) / uZone, 0.0, 1.0);
}

vec4 ribbon(float u, float v, float push) {
  float arc = uCentre + (u - 0.5) * uWidth;
  float turns = floor((arc + uHalfTurn) / (2.0 * uHalfTurn));
  float local = arc - turns * 2.0 * uHalfTurn;
  float middle = uHalfTurn * 0.5;
  float angle = turns * 6.2831853 +
    sign(local) * (abs(local) + uSkip * smoothstep(middle - 0.32, middle + 0.32, abs(local)));

  vEdge = rimCurve(angle);
  float curl = uFlare * vEdge * vEdge * vEdge;
  float side = v * 2.0 - 1.0;
  float y = uRowY - uSlant * (u - 0.5) + side * (uHeight * 0.5 + curl) + push - uSway * sin(angle);
  float depth = uCamera - cos(angle);
  vNear = cos(angle);
  vFacing = cos(angle) * uCamera - 1.0;
  vX = uFocal * sin(angle) / depth;
  return vec4(vX * 2.0 / uView.x * depth, uFocal * y * 2.0 / uView.y, 0.0, depth);
}`;

  const PHOTO_VERTEX = `#version 300 es
in vec2 aPoint;
${RIBBON}
out vec2 vPoint;
void main() {
  vPoint = aPoint;
  gl_Position = ribbon(aPoint.x, aPoint.y, 0.0);
}`;

  const PHOTO_FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D uPhoto;
uniform vec3 uStage;
uniform vec2 uCrop;
uniform float uSide, uBackFade, uSmear, uFringe, uRimX, uOpacity;
in vec2 vPoint;
in float vNear, vFacing, vEdge, vX;
out vec4 colour;

vec3 photo(float u, float v) {
  // The far side is seen from behind, so it is flipped to stay readable.
  float x = uSide > 0.0 ? u : 1.0 - u;
  return texture(uPhoto, (vec2(clamp(x, 0.0, 1.0), v) - 0.5) * uCrop + 0.5).rgb;
}

void main() {
  if (vFacing * uSide < 0.0) discard;

  float e = vEdge * vEdge;
  float reach = uSmear * 0.16 * e;
  vec3 tint = photo(vPoint.x, vPoint.y);
  if (reach > 0.002) {
    float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float split = uFringe * 0.05 * e;
    tint = vec3(0.0);
    for (int i = 0; i < 7; i++) {
      float t = ((float(i) + grain) / 7.0 - 0.5) * reach;
      tint.r += photo(vPoint.x + t + split, vPoint.y).r;
      tint.g += photo(vPoint.x + t, vPoint.y).g;
      tint.b += photo(vPoint.x + t - split, vPoint.y).b;
    }
    tint /= 7.0;
  }

  float far = 1.0 - smoothstep(-0.15, 0.55, vNear);
  tint = mix(tint, uStage, uBackFade * far);

  // Soft outer rim, with a trace of warm light on it.
  float inside = uRimX - abs(vX);
  float rim = smoothstep(0.0, uRimX * 0.022, inside);
  tint = mix(tint, mix(uStage, vec3(1.0, 0.72, 0.6), 0.45), (1.0 - rim) * 0.6 * uFringe);

  // Smooth photo borders without needing a multisampled canvas.
  vec2 border = min(vPoint, 1.0 - vPoint) / max(fwidth(vPoint), 0.00001);
  float cover = clamp(min(border.x, border.y) + 0.25, 0.0, 1.0);
  colour = vec4(tint, cover * mix(0.12, 1.0, rim) * uOpacity);
}`;

  const FRINGE_VERTEX = `#version 300 es
in vec2 aPoint; // x along the photo, y across the fringe
${RIBBON}
uniform float uBorder, uSoft;
out float vAcross;
void main() {
  vAcross = aPoint.y * 2.0 - 1.0;
  float outward = uBorder * 2.0 - 1.0;
  gl_Position = ribbon(aPoint.x, uBorder, outward * vAcross * uSoft);
}`;

  const FRINGE_FRAGMENT = `#version 300 es
precision highp float;
uniform float uFringe, uOpacity, uRimX;
in float vAcross, vEdge, vNear, vFacing, vX;
out vec4 colour;
void main() {
  // Blue outside the border, amber just inside it.
  float blue = exp(-pow((vAcross - 0.30) / 0.30, 2.0));
  float amber = exp(-pow((vAcross + 0.34) / 0.26, 2.0));
  float total = blue + amber;
  vec3 tint = (vec3(0.44, 0.72, 1.0) * blue + vec3(1.0, 0.70, 0.30) * amber) / max(total, 0.001);
  float along = smoothstep(0.08, 0.5, vEdge) * smoothstep(0.0, uRimX * 0.02, uRimX - abs(vX));
  colour = vec4(tint, min(total, 1.0) * along * uFringe * uOpacity * (vNear > 0.2 ? 0.95 : 0.7));
}`;

  /* ---------- Start ---------- */

  const stage = document.querySelector(".spiral");
  if (!stage) return;
  const countNow = stage.querySelector("[data-current]");
  const countAll = stage.querySelector("[data-total]");
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

  choosePhotos().then((photos) => { if (photos.length) start(photos); });

  async function choosePhotos() {
    if (location.protocol === "file:") {
      await new Promise((done) => {
        const script = document.createElement("script");
        script.src = "photos-offline.js";
        script.onload = script.onerror = done;
        document.head.append(script);
      });
      if (window.SPIRAL_PHOTOS_OFFLINE) return window.SPIRAL_PHOTOS_OFFLINE;
    }
    return window.SPIRAL_PHOTOS || [];
  }

  function start(photos) {
    if (countAll) countAll.textContent = String(photos.length).padStart(2, "0");

    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    const gl = canvas.getContext("webgl2", { alpha: true, antialias: false, powerPreference: "high-performance" });
    if (!gl) return showFlat(photos);

    const STEP = (SETTINGS.photoWidth + SETTINGS.gap) * RAD;
    const WIDTH = SETTINGS.photoWidth * RAD;
    const HEIGHT = WIDTH / SETTINGS.photoRatio;

    let tools = createTools();
    const items = photos.map((photo) => ({ photo, surface: null, texture: null, crop: [1, 1] }));

    let view = null;
    let ready = false;
    let target = 0;      // where drags, scrolls and the drift have asked the spiral to be, in radians
    let turn = 0;        // where it is now
    let sway = 0;
    let paused = reducedMotion.matches;
    let introStart = null;
    let introDone = reducedMotion.matches;
    let drag = null;
    let onScreen = true;
    let frame = 0;
    let lastTime = 0;
    let shownCount = -1;
    let quality = 1;     // drawing resolution, lowered on slow devices
    const pace = { frames: 0, time: 0, slow: 0 };

    measure();
    Promise.allSettled(items.map(load)).then(() => {
      ready = true;
      draw(performance.now());
      stage.prepend(canvas); // added once there is something to show, so it never flashes black
      wake();
    });

    new ResizeObserver(() => { measure(); if (ready) { draw(performance.now()); wake(); } }).observe(stage);
    new IntersectionObserver(([entry]) => { onScreen = entry.isIntersecting; wake(); }).observe(stage);
    reducedMotion.addEventListener("change", () => { paused = reducedMotion.matches; introDone = true; wake(); });

    canvas.addEventListener("webglcontextlost", (event) => {
      event.preventDefault();
      cancelAnimationFrame(frame);
      frame = 0;
      tools = null;
    });
    canvas.addEventListener("webglcontextrestored", () => {
      tools = createTools();
      for (const item of items) item.texture = item.surface && createTexture(item.surface);
      measure();
      wake();
    });

    /* ----- Photos ----- */

    async function load(item) {
      const image = new Image();
      image.decoding = "async";
      image.src = item.photo.src;
      await image.decode();
      const height = Math.min(720, image.naturalHeight || 720);
      const surface = document.createElement("canvas");
      surface.height = height;
      surface.width = Math.max(1, Math.round(height * image.naturalWidth / image.naturalHeight));
      surface.getContext("2d").drawImage(image, 0, 0, surface.width, surface.height);
      const ratio = surface.width / surface.height / SETTINGS.photoRatio;
      item.crop = ratio > 1 ? [1 / ratio, 1] : [1, ratio];
      item.texture = createTexture(surface);
      item.surface = surface;
    }

    function createTexture(source) {
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const sharp = gl.getExtension("EXT_texture_filter_anisotropic");
      if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 4);
      return texture;
    }

    /* ----- Size ----- */

    function measure() {
      const width = stage.clientWidth;
      const height = stage.clientHeight;
      if (!width || !height || !tools) return;
      const ratio = Math.min(devicePixelRatio || 1, 2) * quality;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);

      // Phones get a larger spiral for their width.
      const share = mix(0.43, SETTINGS.size, smooth((width - 420) / 480));
      const rimX = Math.min(width * share, height * SETTINGS.maxHeight);
      stage.style.setProperty("--rim", rimX + "px"); // for .spiral__grab
      const focal = rimX * Math.sqrt(SETTINGS.camera ** 2 - 1);
      const reach = (height / 2) * (SETTINGS.camera + 1) / focal + HEIGHT;
      view = {
        width, height, rimX, focal,
        rows: Math.ceil(reach / SETTINGS.drop) + 1, // photos needed above and below the middle
        perPixel: (SETTINGS.camera - 1) / focal,    // radians per px on the near side
        stage: stageColour(),
      };
    }

    function stageColour() {
      const parts = getComputedStyle(stage).backgroundColor.match(/[\d.]+/g) || [236, 236, 236];
      return parts.slice(0, 3).map((n) => n / 255);
    }

    /* ----- Frame loop ----- */

    function wake() {
      if (!frame && onScreen && tools && ready) {
        lastTime = 0;
        frame = requestAnimationFrame(tick);
      }
    }

    function tick(now) {
      frame = 0;
      if (lastTime) watchPace((now - lastTime) / 1000);
      const dt = lastTime ? Math.min((now - lastTime) / 1000, 0.05) : 0;
      lastTime = now;

      if (!paused && !drag) target -= SETTINGS.drift * RAD * dt;
      const before = turn;
      turn += (target - turn) * (1 - Math.exp(-dt * SETTINGS.settle));
      if (dt) {
        // The faster it travels, the further the whole ribbon leans.
        const speed = (turn - before) / dt + SETTINGS.drift * RAD * (paused || drag ? 0 : 1);
        const lean = reducedMotion.matches ? 0 : Math.tanh(-speed / 4) * SETTINGS.sway;
        sway += (lean - sway) * (1 - Math.exp(-dt * 7));
      }
      draw(now);

      const moving = drag || !introDone || !paused || Math.abs(target - turn) > 0.0002 || Math.abs(sway) > 0.0005;
      if (onScreen && moving) frame = requestAnimationFrame(tick);
    }

    function draw(now) {
      if (!view || !tools) return;

      let intro = 1;
      if (!introDone) {
        introStart ??= now;
        intro = Math.min(1, (now - introStart) / (SETTINGS.introSeconds * 1000));
        if (intro === 1) introDone = true;
      }
      const left = Math.pow(1 - intro, 4);
      const travel = turn + left * SETTINGS.introTurn * RAD;
      const lean = sway + left * SETTINGS.sway * 0.9;

      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0); // see-through between the photos, for the map behind them
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      const middle = Math.round(-travel / STEP);
      const rows = [];
      for (let i = middle - view.rows; i <= middle + view.rows; i++) {
        const centre = i * STEP + travel;
        // Photos open one after another, from the middle outwards.
        const wait = Math.min(0.45, Math.abs(i - middle) * 0.05);
        const open = introDone ? 1 : smooth((intro - wait) / 0.35);
        const item = items[modulo(i, items.length)];
        if (open > 0 && item.texture) rows.push({ item, centre, open, ...whereIs(centre, lean) });
      }

      const { photo, fringe } = tools;
      gl.useProgram(photo.program);
      gl.bindVertexArray(tools.strip);
      setRibbon(photo, lean);
      gl.uniform3f(photo.uStage, ...view.stage);
      gl.uniform1f(photo.uBackFade, SETTINGS.backFade);
      gl.uniform1f(photo.uSmear, SETTINGS.smear);
      gl.uniform1f(photo.uFringe, SETTINGS.fringe);
      gl.uniform1f(photo.uRimX, view.rimX);
      for (const side of [-1, 1]) { // far half first, near half on top
        gl.uniform1f(photo.uSide, side);
        for (const row of rows) {
          if (side > 0 ? !row.near : !row.far) continue;
          setRow(photo, row);
          gl.uniform2f(photo.uCrop, ...row.item.crop);
          gl.bindTexture(gl.TEXTURE_2D, row.item.texture);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, tools.stripCount);
        }
      }

      // Coloured light along the curled borders. It goes on last, so the far ones glow through.
      gl.useProgram(fringe.program);
      setRibbon(fringe, lean);
      gl.uniform1f(fringe.uFringe, SETTINGS.fringe);
      gl.uniform1f(fringe.uRimX, view.rimX);
      gl.uniform1f(fringe.uSoft, 0.019);
      for (const row of rows) {
        if (!row.rim) continue;
        setRow(fringe, row);
        for (const border of [0, 1]) {
          gl.uniform1f(fringe.uBorder, border);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, tools.stripCount);
        }
      }

      const current = modulo(middle, items.length) + 1;
      if (countNow && current !== shownCount) {
        shownCount = current;
        countNow.textContent = String(current).padStart(2, "0");
      }
    }

    // Which parts of a photo can be seen, so the rest is never sent to the graphics card.
    // Follows the same path as ribbon() in the shader.
    function whereIs(centre, lean) {
      const seen = { near: false, far: false, rim: false };
      const rowY = -(centre / STEP) * SETTINGS.drop;
      const spare = HEIGHT / 2 + SETTINGS.flare + SETTINGS.drop * SETTINGS.slope / 2 + 0.03;
      for (let i = 0; i <= 12; i++) {
        const arc = centre + (i / 12 - 0.5) * WIDTH;
        const local = arc - Math.floor((arc + HALF_TURN) / (2 * HALF_TURN)) * 2 * HALF_TURN;
        const past = Math.abs(local);
        const angle = past + RIM_SKIP * smooth((past - HALF_TURN / 2 + 0.32) / 0.64);
        const facing = Math.cos(angle);
        const y = Math.abs(rowY - lean * Math.sin(angle) * Math.sign(local)) - spare;
        if (y * view.focal / (SETTINGS.camera - facing) > view.height / 2) continue;
        // A small overlap keeps both halves when a photo is just turning the corner.
        if (facing * SETTINGS.camera > 0.6) seen.near = true;
        if (facing * SETTINGS.camera < 1.4) seen.far = true;
        if (Math.abs(angle - RIM) < SETTINGS.flareZone * RAD) seen.rim = true;
      }
      return seen;
    }

    // Two slow seconds in a row (under 45 frames each) lower the drawing resolution a step.
    function watchPace(gap) {
      if (!introDone || gap <= 0 || gap > 0.25 || quality <= 0.6) return;
      pace.frames++;
      pace.time += gap;
      if (pace.time < 1) return;
      pace.slow = pace.frames / pace.time < 45 ? pace.slow + 1 : 0;
      pace.frames = pace.time = 0;
      if (pace.slow < 2) return;
      pace.slow = 0;
      quality *= 0.8;
      measure();
    }

    function setRibbon(program, lean) {
      gl.uniform2f(program.uView, view.width, view.height);
      gl.uniform1f(program.uFocal, view.focal);
      gl.uniform1f(program.uCamera, SETTINGS.camera);
      gl.uniform1f(program.uWidth, WIDTH);
      gl.uniform1f(program.uSlant, SETTINGS.drop * SETTINGS.slope);
      gl.uniform1f(program.uSway, lean);
      gl.uniform1f(program.uHalfTurn, HALF_TURN);
      gl.uniform1f(program.uSkip, RIM_SKIP);
      gl.uniform1f(program.uRim, RIM);
      gl.uniform1f(program.uZone, SETTINGS.flareZone * RAD);
      gl.uniform1f(program.uFlare, SETTINGS.flare);
    }

    function setRow(program, row) {
      gl.uniform1f(program.uCentre, row.centre);
      gl.uniform1f(program.uRowY, -(row.centre / STEP) * SETTINGS.drop);
      gl.uniform1f(program.uHeight, HEIGHT * mix(0.4, 1, row.open));
      gl.uniform1f(program.uOpacity, row.open);
    }

    /* ----- Drag, scroll and keyboard ----- */

    // Only the photos can be grabbed; beside them the mouse is free, so the text can be selected.
    const grab = document.createElement("div");
    grab.className = "spiral__grab";
    stage.append(grab);

    grab.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || !view) return;
      drag = { id: event.pointerId, x: event.clientX, time: event.timeStamp, speed: 0 };
      stage.setPointerCapture?.(event.pointerId);
      stage.classList.add("is-dragging");
      wake();
    });

    stage.addEventListener("pointermove", (event) => {
      if (!drag || event.pointerId !== drag.id) return;
      const moved = (event.clientX - drag.x) * view.perPixel;
      const seconds = Math.max(0.004, (event.timeStamp - drag.time) / 1000);
      target += moved;
      drag.speed = mix(drag.speed, moved / seconds, 0.35);
      drag.x = event.clientX;
      drag.time = event.timeStamp;
      wake();
    });

    const release = (event) => {
      if (!drag || event.pointerId !== drag.id) return;
      // Letting go mid-swipe throws the spiral a little further.
      if (event.type === "pointerup" && event.timeStamp - drag.time < 90) {
        target += Math.max(-9, Math.min(9, drag.speed)) * 0.22;
      }
      drag = null;
      stage.classList.remove("is-dragging");
      wake();
    };
    stage.addEventListener("pointerup", release);
    stage.addEventListener("pointercancel", release);

    stage.addEventListener("wheel", (event) => {
      if (event.ctrlKey) return; // pinch zoom
      const sideways = Math.abs(event.deltaX) > Math.abs(event.deltaY);
      if (sideways) event.preventDefault(); // vertical scrolling still moves the page
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? stage.clientHeight : 1;
      const amount = (sideways ? event.deltaX : event.deltaY) * unit;
      target -= Math.max(-400, Math.min(400, amount)) * SETTINGS.scrollSpeed * RAD;
      wake();
    }, { passive: false });

    stage.addEventListener("keydown", (event) => {
      if (event.key === "ArrowLeft") target += STEP;
      else if (event.key === "ArrowRight") target -= STEP;
      else if (event.key === " ") paused = !paused;
      else return;
      event.preventDefault();
      wake();
    });

    /* ----- WebGL setup ----- */

    function createTools() {
      const shared = ["uView", "uFocal", "uCamera", "uCentre", "uWidth", "uHeight", "uRowY", "uSlant", "uSway",
        "uHalfTurn", "uSkip", "uRim", "uZone", "uFlare", "uFringe", "uOpacity", "uRimX"];
      const photo = compile(PHOTO_VERTEX, PHOTO_FRAGMENT,
        [...shared, "uStage", "uCrop", "uSide", "uBackFade", "uSmear"]);
      const fringe = compile(FRINGE_VERTEX, FRINGE_FRAGMENT, [...shared, "uBorder", "uSoft"]);

      const steps = 96;
      const points = [];
      for (let i = 0; i <= steps; i++) points.push(i / steps, 0, i / steps, 1);
      const strip = gl.createVertexArray();
      gl.bindVertexArray(strip);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(points), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      return { photo, fringe, strip, stripCount: points.length / 2 };
    }

    function compile(vertex, fragment, uniforms) {
      const program = gl.createProgram();
      for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        gl.attachShader(program, shader);
      }
      gl.bindAttribLocation(program, 0, "aPoint");
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
        const logs = gl.getAttachedShaders(program).map((s) => gl.getShaderInfoLog(s)).join("\n");
        throw new Error("Spiral shader failed: " + gl.getProgramInfoLog(program) + "\n" + logs);
      }
      const result = { program };
      for (const name of uniforms) result[name] = gl.getUniformLocation(program, name);
      return result;
    }
  }

  function showFlat(photos) {
    stage.classList.add("is-flat");
    const row = document.createElement("div");
    row.className = "spiral__flat";
    for (const photo of photos) {
      const image = new Image();
      image.src = photo.src;
      image.alt = photo.alt || "";
      row.append(image);
    }
    stage.append(row);
  }

  function mix(a, b, t) { return a + (b - a) * t; }
  function smooth(t) { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); }
  function modulo(a, n) { return ((a % n) + n) % n; }
})();
