/* MOTHERevolution hero: the globe spins, a photo opens out of a country and lands in its frame.
   Photos and words are in stops.js. The settings worth touching are right here. */
(() => {
  "use strict";

  const SETTINGS = {
    autoplay: true,      // keep travelling on its own
    stay: 4.5,           // seconds between trips
    stayByHand: 9,       // ...and after someone has chosen a country or turned the globe
    pile: 3,             // the photo on show and the ones peeking out behind it
    spinTurns: 1,        // full turns when the globe is spun
    spinTime: 2.2,       // seconds a spin takes
    pinSize: 0.15,       // radius of a photo opening on the globe, as a share of the globe's radius
  };

  // Where the photos sit, from the front one back: how far up (share of the photo) and how large
  const STACK = [
    { y: 0, scale: 1 },
    { y: -0.059, scale: 0.93 },
    { y: -0.116, scale: 0.86 },
  ];

  const COLOURS = {
    sea: "#fbfdff",
    grid: "#e6eef7",
    land: "#86b2e2",
    border: "#a6c9ee",
    lit: "#1d5fc4", // the country being visited
    ink: "#121414",
  };

  const THREE_URL = "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.min.js";
  const MAP_URL = "https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-50m.json";

  const STOPS = window.MR_STOPS;
  const TAU = Math.PI * 2;
  const RAD = Math.PI / 180;
  const RIM = 1.02; // a hair of room around the globe, which has radius 1
  const calm = matchMedia("(prefers-reduced-motion: reduce)");

  const hero = document.querySelector(".mr-hero");
  const $ = (s) => hero.querySelector(s);
  const main = $(".mr-main"), stage = $(".mr-stage"), pileBox = $(".mr-pile");
  const caption = $(".mr-caption"), tip = $(".mr-tip");

  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (t) => { t = clamp(t); return t * t * (3 - 2 * t); };
  const easeOut = (t, p = 3) => 1 - Math.pow(1 - clamp(t), p);
  const wait = (s) => new Promise((r) => setTimeout(r, s * 1000));

  /* ---------- One clock for everything that moves ---------- */

  const tweens = new Set();

  function tween(seconds, step) {
    if (calm.matches) { step(1); return Promise.resolve(); }
    return new Promise((done) => tweens.add({ time: 0, seconds, step, done }));
  }

  function runTweens(dt) {
    for (const t of tweens) {
      t.time += dt;
      const p = clamp(t.time / t.seconds);
      t.step(p);
      if (p === 1) { tweens.delete(t); t.done(); }
    }
  }

  /* ---------- Loading, with retries for shaky connections ---------- */

  async function retry(job, tries = 5) {
    for (let n = 0; ; n++) {
      try { return await job(n); } catch (error) {
        if (n >= tries - 1) throw error;
        await wait(0.4 * 2 ** n);
      }
    }
  }

  const loadImage = (src) => retry((n) => new Promise((ok, fail) => {
    const img = new Image();
    if (/^https?:/.test(src)) img.crossOrigin = "anonymous";
    img.onload = () => ok(img);
    img.onerror = () => fail(new Error("Could not load " + src));
    img.src = n ? src + (src.includes("?") ? "&" : "?") + "retry=" + n : src;
  }));

  const photos = new Map(); // full-size photo per stop, loaded when first needed
  function photo(i) {
    if (!photos.has(i)) {
      photos.set(i, loadImage(STOPS[i].photo).catch(() => { photos.delete(i); return null; }));
    }
    return photos.get(i);
  }

  // Opened straight from disk, the globe can only use the built-in copies of the small photos
  const offline = location.protocol !== "file:" ? null : new Promise((ok) => {
    const script = document.createElement("script");
    script.onload = script.onerror = () => ok(window.MR_OFFLINE || {});
    script.src = "photos-offline.js";
    document.head.append(script);
  });

  const thumbs = STOPS.map(() => null);
  async function loadThumbs(onLoad) {
    const copies = (await offline) || {};
    const queue = STOPS.map((_, i) => i);
    const worker = async () => {
      while (queue.length) {
        const i = queue.shift();
        const src = STOPS[i].thumb || STOPS[i].photo;
        try { thumbs[i] = await loadImage(copies[src] || src); onLoad(i); } catch { /* the pin stays plain */ }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
  }

  /* ---------- The globe ---------- */

  // Turns the compact TopoJSON map into lists of [longitude, latitude] rings per country.
  function readMap(topology) {
    const { scale: [sx, sy], translate: [tx, ty] } = topology.transform;
    const arcs = topology.arcs.map((arc) => {
      let x = 0, y = 0;
      return arc.map(([dx, dy]) => [(x += dx) * sx + tx, (y += dy) * sy + ty]);
    });
    const ring = (ids) => ids.flatMap((id, n) => {
      const points = id < 0 ? [...arcs[~id]].reverse() : arcs[id];
      return n ? points.slice(1) : points;
    });
    return topology.objects.countries.geometries.map((g) => ({
      code: Number(g.id),
      rings: g.type === "Polygon" ? g.arcs.map(ring) : g.type === "MultiPolygon" ? g.arcs.flat().map(ring) : [],
    }));
  }

  function trace(ctx, country) {
    const { width: w, height: h } = ctx.canvas;
    ctx.beginPath();
    for (const ring of country.rings) {
      // Follow the outline across the date line instead of jumping back over the whole map
      let shift = 0;
      const points = ring.map(([lon, lat], i) => {
        const jump = i ? lon - ring[i - 1][0] : 0;
        if (Math.abs(jump) > 180) shift -= Math.sign(jump) * 360;
        return [lon + shift, lat];
      });
      const first = points[0][0], last = points.at(-1)[0];
      if (Math.abs(last - first) > 180) points.push([last, -90], [first, -90]); // Antarctica goes round the pole
      const lons = points.map((p) => p[0]), west = Math.min(...lons), east = Math.max(...lons);
      for (const copy of [-360, 0, 360]) {
        if (east + copy <= -180 || west + copy >= 180) continue;
        points.forEach(([lon, lat], i) => ctx[i ? "lineTo" : "moveTo"](((lon + copy + 180) / 360) * w, ((90 - lat) / 180) * h));
        ctx.closePath();
      }
    }
  }

  function makeCanvas(w, h = w) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c.getContext("2d");
  }

  async function createGlobe() {
    const [THREE, map] = await Promise.all([
      retry((n) => import(n ? THREE_URL + "?retry=" + n : THREE_URL)),
      retry(async () => {
        const r = await fetch(MAP_URL);
        if (!r.ok) throw new Error("Map: " + r.status);
        return readMap(await r.json());
      }),
    ]);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.toneMapping = THREE.NeutralToneMapping;
    const canvas = renderer.domElement;
    canvas.setAttribute("aria-hidden", "true");
    stage.append(canvas);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(20, 1, 0.1, 50);
    const DISTANCE = 7;
    camera.position.z = DISTANCE;

    // A small photo studio for the metal and gloss to reflect
    const studio = new THREE.Scene();
    studio.add(new THREE.Mesh(new THREE.SphereGeometry(10), new THREE.MeshBasicMaterial({ color: 0xa9bace, side: THREE.BackSide })));
    const lamp = (x, y, z, w, h, power) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(power, power, power), side: THREE.DoubleSide }));
      m.position.set(x, y, z);
      m.lookAt(0, 0, 0);
      studio.add(m);
    };
    lamp(-4, 7, 4, 7, 3, 9);
    lamp(-8, 0, 2, 1.6, 9, 5);
    lamp(8, 2, 1, 1.4, 8, 3.5);
    lamp(2, -8, 3, 8, 2, 1.6);
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(studio, 0.02).texture;
    pmrem.dispose();

    const key = new THREE.DirectionalLight(0xffffff, 0.9);
    key.position.set(-3, 5, 6);
    scene.add(key);
    scene.add(new THREE.HemisphereLight(0xffffff, 0xcfe3fa, 1.35)); // keeps the underside light

    /* Surface: glossy porcelain sea, raised blue land */
    const W = Math.min(innerWidth < 860 ? 2048 : 4096, renderer.capabilities.maxTextureSize), H = W / 2;
    const color = makeCanvas(W, H), relief = makeCanvas(W, H), glow = makeCanvas(2048, 1024);
    color.fillStyle = COLOURS.sea;
    color.fillRect(0, 0, W, H);
    color.strokeStyle = COLOURS.grid;
    color.lineWidth = W / 2700;
    color.beginPath();
    for (let lon = 0; lon < 360; lon += 15) { color.moveTo((lon / 360) * W, 0); color.lineTo((lon / 360) * W, H); }
    for (let lat = 15; lat < 180; lat += 15) { color.moveTo(0, (lat / 180) * H); color.lineTo(W, (lat / 180) * H); }
    color.stroke();
    // One texture for three jobs: red = height, green = roughness, blue = metal
    relief.fillStyle = "rgb(0 56 0)";
    relief.fillRect(0, 0, W, H);
    for (const country of map) {
      trace(color, country);
      color.fillStyle = COLOURS.land;
      color.fill();
      color.strokeStyle = COLOURS.border;
      color.lineWidth = W / 3000;
      color.stroke();
      trace(relief, country);
      relief.fillStyle = "rgb(255 120 70)";
      relief.fill();
      relief.strokeStyle = "rgb(232 122 64)";
      relief.lineWidth = W / 2700;
      relief.stroke();
    }
    const texture = (ctx, srgb) => {
      const t = new THREE.CanvasTexture(ctx.canvas);
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      return t;
    };
    const reliefTexture = texture(relief);
    const glowTexture = texture(glow, true);
    const surface = new THREE.MeshStandardMaterial({
      map: texture(color, true),
      roughness: 1, roughnessMap: reliefTexture,
      metalness: 1, metalnessMap: reliefTexture,
      bumpMap: reliefTexture, bumpScale: 2.2,
      emissive: 0xffffff, emissiveMap: glowTexture, emissiveIntensity: 0,
    });

    // Mute the blue under a lit country, so its colour stays clean
    surface.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace("#include <map_fragment>", `#include <map_fragment>
        diffuseColor.rgb *= 1.0 - 0.9 * min(1.0, emissive.r) * step(0.1, texture2D(emissiveMap, vEmissiveMapUv).b);`);
    };

    const tilt = new THREE.Group(), turn = new THREE.Group();
    tilt.add(turn);
    scene.add(tilt);
    turn.add(new THREE.Mesh(new THREE.SphereGeometry(1, 128, 96), surface));

    /* Pins: an address pin with its tip on the country, and a round photo that opens there */
    const R = SETTINGS.pinSize, PIN = 0.115; // PIN: height of an address pin

    const drawn = makeCanvas(256, 320);
    drawn.scale(2, 2);
    drawn.beginPath();
    drawn.moveTo(64, 150);
    drawn.bezierCurveTo(58, 134, 20, 100, 20, 58);
    drawn.arc(64, 58, 44, Math.PI, 0);
    drawn.bezierCurveTo(108, 100, 70, 134, 64, 150);
    drawn.closePath();
    drawn.lineJoin = "round";
    drawn.lineWidth = 12;
    drawn.strokeStyle = "#fff";
    drawn.stroke();
    drawn.fillStyle = COLOURS.ink;
    drawn.fill();
    drawn.beginPath();
    drawn.arc(64, 58, 17, 0, TAU);
    drawn.fillStyle = "#fff";
    drawn.fill();
    // Always faces the viewer; draw() hides it on the far side, so it needs no depth test
    const markerMaterial = new THREE.SpriteMaterial({ map: texture(drawn, true), transparent: true, depthTest: false, depthWrite: false, toneMapped: false });
    const plane = (side) => new THREE.PlaneGeometry(side, side);
    const groundGeometry = plane(PIN * 0.5);

    const soft = (stops) => {
      const c = makeCanvas(128), g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
      stops.forEach(([at, value]) => g.addColorStop(at, value));
      c.fillStyle = g;
      c.fillRect(0, 0, 128, 128);
      return texture(c, true);
    };
    const shadowMaterial = new THREE.MeshBasicMaterial({ map: soft([[0, "rgb(20 44 74 / .5)"], [0.6, "rgb(20 44 74 / .34)"], [1, "rgb(20 44 74 / 0)"]]), transparent: true, depthWrite: false, toneMapped: false });
    const white = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, toneMapped: false });
    const shadowGeometry = plane(R * 2.7), frameGeometry = new THREE.CircleGeometry(R, 64), pictureGeometry = new THREE.CircleGeometry(R * 0.93, 64);

    const pins = STOPS.map((stop) => {
      const [lat, lon] = stop.pin;
      const group = new THREE.Group();
      group.position.set(Math.cos(lon * RAD) * Math.cos(lat * RAD), Math.sin(lat * RAD), -Math.sin(lon * RAD) * Math.cos(lat * RAD));
      group.lookAt(group.position.clone().multiplyScalar(2));

      const marker = new THREE.Sprite(markerMaterial), ground = new THREE.Mesh(groundGeometry, shadowMaterial);
      marker.center.set(0.5, 0.05); // the tip
      marker.renderOrder = 2;
      ground.position.z = 0.01;

      const photoMaterial = new THREE.MeshBasicMaterial({ color: 0xb9cfe6, transparent: true, toneMapped: false });
      const print = new THREE.Group(), frame = new THREE.Mesh(frameGeometry, white), picture = new THREE.Mesh(pictureGeometry, photoMaterial);
      const shadow = new THREE.Mesh(shadowGeometry, shadowMaterial);
      print.position.z = 0.03;
      print.visible = false;
      shadow.position.set(0, -R * 0.14, -0.01);
      picture.position.z = 0.004;
      [shadow, frame, picture].forEach((part, n) => { part.renderOrder = 3 + n; }); // in front of the address pins
      print.add(shadow, frame, picture);

      group.add(ground, marker, print);
      turn.add(group);
      return { group, marker, print, photoMaterial, lat, lon, size: 0, stand: 1, tall: 0, x: 0, y: 0, radius: 0, facing: 0 };
    });

    const world = new THREE.Vector3(), normal = new THREE.Vector3();
    let width = 1, height = 1, bleed = 0;

    const globe = {
      canvas, pins,
      yaw: -(90 - 30) * RAD, pitch: 14 * RAD,
      radius: 1, // on screen, in px
      quality: 1, // share of full resolution; drops on slow graphics cards
      stale: true, // something other than the angle changed, so draw again

      resize() {
        const w = stage.clientWidth, h = stage.clientHeight, size = Math.min(w, h, 720);
        bleed = Math.round(size * 0.2);
        width = w + bleed * 2;
        height = h + bleed * 2;
        renderer.setPixelRatio(Math.min(devicePixelRatio, 2) * this.quality);
        renderer.setSize(width, height);
        canvas.style.left = canvas.style.top = -bleed + "px";
        camera.aspect = width / height;
        camera.fov = (2 * Math.atan((height * RIM) / size / DISTANCE)) / RAD;
        camera.updateProjectionMatrix();
        this.radius = size / 2 / RIM;
        stage.style.setProperty("--globe", size + "px");
      },

      // Where a country has to be for its pin to face the viewer, a little above the middle
      aim(i) {
        return { yaw: -(90 + pins[i].lon) * RAD, pitch: clamp(pins[i].lat - 15, -36, 30) * RAD };
      },

      draw() {
        this.stale = false;
        turn.rotation.y = this.yaw;
        tilt.rotation.x = this.pitch;
        tilt.updateMatrixWorld();
        for (const pin of pins) {
          pin.print.visible = pin.size > 0.01;
          pin.print.scale.setScalar(Math.max(0.01, pin.size));
          pin.group.getWorldPosition(world);
          normal.copy(world).normalize();
          pin.facing = normal.dot(camera.position.clone().sub(world).normalize());
          pin.radius = (R * pin.size * this.radius * DISTANCE) / (DISTANCE - world.z);
          const up = smooth(pin.facing / 0.22); // rises as it comes round the edge
          const tall = Math.max(PIN, 21 / this.radius) * pin.stand * up;
          pin.marker.visible = up > 0.01;
          pin.marker.scale.set(tall * 0.8, tall, 1);
          pin.tall = tall * this.radius;
          world.project(camera);
          pin.x = (world.x / 2 + 0.5) * width - bleed; // relative to the stage
          pin.y = (0.5 - world.y / 2) * height - bleed;
        }
        renderer.render(scene, camera);
      },

      setPhoto(i, img) {
        try {
          const c = makeCanvas(256), side = Math.min(img.naturalWidth, img.naturalHeight);
          c.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 256, 256);
          c.globalCompositeOperation = "saturation";
          c.fillStyle = "#777";
          c.fillRect(0, 0, 256, 256);
          c.getImageData(0, 0, 1, 1); // throws here, not in WebGL, if the browser protects the image
          pins[i].photoMaterial.map = texture(c, true);
          pins[i].photoMaterial.color.set(0xffffff);
          pins[i].photoMaterial.needsUpdate = true;
          this.stale = true;
        } catch { /* the pin stays plain */ }
      },

      light(i) {
        glow.fillStyle = "#000";
        glow.fillRect(0, 0, 2048, 1024);
        const country = map.find((c) => c.code === STOPS[i].code);
        if (country) {
          trace(glow, country);
          glow.fillStyle = COLOURS.lit;
          glow.fill();
        }
        glowTexture.needsUpdate = true;
        tween(0.5, (t) => { surface.emissiveIntensity = t * 0.95; });
      },
      dim() {
        const from = surface.emissiveIntensity;
        return tween(0.3, (t) => { surface.emissiveIntensity = from * (1 - t); });
      },

      grow(i, to, seconds = 0.4) {
        const pin = pins[i], from = pin.size;
        return tween(seconds, (t) => { pin.size = lerp(from, to, easeOut(t)); });
      },

      // The photo has just been picked up: only the address pin is left
      release(i) {
        pins[i].size = 0;
        this.stale = true;
      },

      // The pin of the country on show stands taller than the others
      mark(i) {
        const old = pins.filter((pin, n) => n !== i && pin.stand !== 1).map((pin) => [pin, pin.stand]);
        const from = pins[i].stand;
        return tween(0.8, (t) => {
          const p = easeOut(t, 4);
          pins[i].stand = lerp(from, 1.4, p);
          old.forEach(([pin, stand]) => { pin.stand = lerp(stand, 1, p); });
          this.stale = true;
        });
      },
    };

    // Time a few real frames and lower the resolution until the graphics card is comfortable
    const gl = renderer.getContext(), pixel = new Uint8Array(4);
    const cost = () => {
      const times = [0, 1, 2, 3].map(() => {
        const start = performance.now();
        globe.draw();
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); // waits until the frame is really done
        return performance.now() - start;
      });
      return Math.min(...times.slice(1));
    };
    globe.tune = () => {
      globe.quality = 1;
      globe.resize();
      globe.draw();
      while (cost() > 12 && globe.quality > 0.7) {
        globe.quality *= 0.88;
        globe.resize();
      }
    };
    globe.cost = cost;
    globe.tune();
    return globe;
  }

  /* ---------- The pile of photos ---------- */

  let globe = null;
  let busy = false;
  let waiting = null;  // a request made while something was still moving
  let size = 300;      // side of the photo on show, in px
  let mat = 10;        // its white border
  const pile = [];     // newest first: { i, box }
  const top = () => (pile.length ? pile[0].i : -1);

  function measure() {
    size = pileBox.clientWidth;
    mat = clamp(size * 0.03, 8, 12);
    pileBox.style.setProperty("--size", size + "px");
    pileBox.style.setProperty("--mat", mat + "px");
  }

  function makePhoto(i) {
    const box = document.createElement("div"), img = document.createElement("img");
    box.className = "mr-photo";
    img.alt = STOPS[i].alt || "";
    img.hidden = true;
    const show = (picture) => { if (picture) { img.src = picture.src; img.hidden = false; } };
    show(thumbs[i]);
    photo(i).then(show);
    box.append(img);
    pileBox.append(box);
    return { i, box };
  }

  // Gives every photo its place in the stack; the stylesheet animates the move
  function arrange() {
    pile.forEach(({ box }, depth) => {
      const place = STACK[Math.min(depth, STACK.length - 1)];
      box.style.zIndex = 20 - depth;
      box.style.setProperty("--y", place.y * 100 + "%");
      box.style.setProperty("--scale", place.scale);
      box.firstChild.setAttribute("aria-hidden", depth > 0);
    });
  }

  // The pin's position measured from the middle of the pile
  function pinPosition(i) {
    const p = pileBox.getBoundingClientRect(), s = stage.getBoundingClientRect(), pin = globe?.pins[i];
    return {
      x: s.left + (pin ? pin.x : s.width / 2) - p.left - p.width / 2,
      y: s.top + (pin ? pin.y : s.height / 2) - p.top - p.height / 2,
      size: (pin?.radius || 40) * 2, // the round photo is this wide on screen
    };
  }

  // round: 1 is the round photo on the globe, 0 the square print in its place
  function pose(box, { x, y, side, round, angle }) {
    box.style.width = box.style.height = side + "px";
    box.style.borderRadius = lerp(3, side * 0.5, round) + "px";
    box.style.padding = lerp(mat, side * 0.035, round) + "px";
    box.style.transform = `translate(${x}px, ${y}px) rotate(${angle}deg)`;
  }

  function settle(box) {
    for (const p of ["width", "height", "border-radius", "padding", "transform"]) box.style.removeProperty(p);
    void box.offsetWidth; // take the resting place at once, without animating to it
    box.classList.remove("is-flying");
  }

  // Lifts off the globe, glides across while it opens into a square print, and settles in front
  async function launch(i) {
    const from = pinPosition(i), item = makePhoto(i), { box } = item;
    box.classList.add("is-flying");
    box.style.zIndex = 30;
    globe?.release(i);
    const across = pileBox.offsetLeft > stage.offsetLeft + 40;
    const lift = size * (across ? 0.12 : 0.06), LONG = 1.9;
    let landed = false;
    await tween(LONG, (t) => {
      const go = smooth((t - 0.12) / 0.82), up = Math.sin(Math.min(1, t * 1.04) * Math.PI);
      pose(box, {
        x: lerp(from.x, 0, go),
        y: lerp(from.y, 0, go) - lift * up,
        side: lerp(from.size * (1 + 0.15 * smooth(t / 0.2)), size, smooth((t - 0.1) / 0.8)),
        round: 1 - smooth((t - 0.28) / 0.55),
        angle: Math.sin(t * Math.PI) * 5 * (1 - t),
      });
      if (!landed && t > 0.66) { // the others step back just before it lands
        landed = true;
        pile.unshift(item);
        arrange();
        if (pile.length > SETTINGS.pile) retire(pile.pop());
        speak(i);
      }
    });
    settle(box);
  }

  // The oldest photo fades away behind the others
  async function retire({ box }) {
    box.style.zIndex = 1;
    box.style.opacity = 0;
    await tween(0.7, () => {});
    box.remove();
  }

  /* ---------- The words underneath ---------- */

  const fill = (name, value) => { $(`[data-${name}]`).textContent = value; };

  function speak(i) {
    const stop = STOPS[i], credit = $("[data-credit]");
    fill("word", stop.word);
    fill("line", `How ${stop.country} says mother`);
    fill("live", `${stop.word}. How ${stop.country} says mother.`);
    credit.textContent = "";
    if (stop.credit) {
      const link = (text, href) => Object.assign(document.createElement("a"), { textContent: text, href, target: "_blank", rel: "noopener" });
      credit.replaceChildren("Photo: ", link(stop.credit.by, stop.credit.page), ", ", link(stop.credit.licence, stop.credit.licenceUrl));
    }
    void caption.offsetWidth; // start the writing-in from the beginning
    caption.classList.add("is-in");
  }

  /* ---------- Travelling ---------- */

  function turnTo(i, turns) {
    if (!globe) return tween(0.3, () => {});
    const from = { yaw: globe.yaw, pitch: globe.pitch }, to = globe.aim(i);
    let way = (((to.yaw - from.yaw) % TAU) + TAU) % TAU;
    if (turns) way += turns * TAU;
    else if (way > Math.PI) way -= TAU; // no spin: take the short way round
    return tween(turns ? SETTINGS.spinTime : 0.55 + Math.abs(way) * 0.25, (t) => {
      const p = t === 1 ? 1 : turns ? clamp(easeOut(smooth(t * 0.5 + 0.04) * 2 - 0.0094, 2.4)) : smooth(t);
      globe.yaw = from.yaw + way * p;
      globe.pitch = lerp(from.pitch, to.pitch, smooth(t));
    });
  }

  // A shuffled deck, so every country comes up before any repeats
  let deck = [];
  const onPile = (i) => pile.some((p) => STOPS[p.i].photo === STOPS[i].photo); // some photos belong to two countries
  function draw() {
    const away = (i) => !onPile(i);
    if (!deck.some(away)) deck = STOPS.map((_, i) => i).sort(() => Math.random() - 0.5);
    const at = deck.findIndex(away);
    return at < 0 ? pile.at(-1).i : deck.splice(at, 1)[0];
  }
  let upNext = -1;
  function lineUp() { upNext = draw(); photo(upNext); } // so its photo is ready in time

  async function go(i, turns = 0) {
    if (busy) { waiting = { i, turns }; return; }
    if (i === top()) { chosen = false; return; }
    busy = true;
    clearTimeout(timer);
    try {
      photo(i);
      caption.classList.remove("is-in");
      globe?.dim();
      await turnTo(i, turns);
      globe?.light(i);
      globe?.mark(i);
      const at = pile.findIndex((p) => p.i === i);
      if (at >= 0) { // already on the pile: bring it to the top
        pile.unshift(...pile.splice(at, 1));
        arrange();
        speak(i);
        await wait(0.4);
      } else {
        await globe?.grow(i, 1, 0.7);
        await launch(i);
      }
    } finally {
      busy = false;
    }
    if (waiting) { const next = waiting; waiting = null; return go(next.i, next.turns); }
    planTour(chosen ? SETTINGS.stayByHand : SETTINGS.stay);
    chosen = false;
  }

  function spinGlobe() {
    if (upNext < 0 || onPile(upNext)) upNext = draw();
    const i = upNext;
    go(i, SETTINGS.spinTurns);
    deck = deck.filter((n) => n !== i);
    lineUp();
  }
  const step = (by) => go((top() + by + STOPS.length) % STOPS.length);

  /* The tour: moves on by itself, and rests longer after someone takes over */
  const touring = SETTINGS.autoplay && !calm.matches;
  let timer = 0;
  let chosen = false; // the trip under way was asked for by hand
  function planTour(seconds = SETTINGS.stay) {
    clearTimeout(timer);
    if (touring) timer = setTimeout(() => (document.hidden || !onScreen || busy || globe?.held?.() ? planTour(1) : spinGlobe()), seconds * 1000);
  }
  const byHand = (action) => (...args) => { chosen = true; planTour(SETTINGS.stayByHand); return action(...args); };

  /* ---------- Input ---------- */

  $("[data-spin]").addEventListener("click", byHand(() => spinGlobe()));
  $("[data-prev]").addEventListener("click", byHand(() => step(-1)));
  $("[data-next]").addEventListener("click", byHand(() => step(1)));

  const menu = $(".mr-nav"), menuButton = $(".mr-nav__toggle");
  const openMenu = (open) => { menu.classList.toggle("is-open", open); menuButton.setAttribute("aria-expanded", open); };
  menuButton.addEventListener("click", () => openMenu(!menu.classList.contains("is-open")));
  $(".mr-nav__links").addEventListener("click", (e) => { if (e.target.closest("a")) openMenu(false); });
  hero.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && menu.classList.contains("is-open")) { openMenu(false); menuButton.focus(); }
  });
  main.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    if (e.key === "ArrowRight") byHand(step)(1);
    if (e.key === "ArrowLeft") byHand(step)(-1);
  });

  let push = 0; // leftover speed after a drag

  function listenToGlobe() {
    const { canvas, pins } = globe;
    let drag = null;

    const at = (e) => {
      const r = stage.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      const pin = pins.findIndex((p) => p.facing > 0.25 && Math.hypot(p.x - x, p.y - p.tall * 0.55 - y) < Math.max(16, p.tall * 0.6));
      return { pin, onGlobe: Math.hypot(x - r.width / 2, y - r.height / 2) < globe.radius };
    };
    const hover = (e) => {
      const { pin, onGlobe } = at(e);
      canvas.classList.toggle("can-pick", pin >= 0);
      canvas.classList.toggle("can-grab", onGlobe && pin < 0);
      tip.classList.toggle("is-on", pin >= 0 && e.pointerType === "mouse");
      if (pin < 0) return;
      tip.textContent = STOPS[pin].country.replace(/^the/, "The");
      const r = main.getBoundingClientRect();
      tip.style.transform = `translate(${e.clientX - r.left + 14}px, ${e.clientY - r.top + 16}px)`;
    };

    canvas.addEventListener("pointerdown", (e) => {
      const hit = at(e);
      if (!hit.onGlobe && hit.pin < 0) return;
      drag = { x: e.clientX, y: e.clientY, moved: 0, pin: hit.pin, time: e.timeStamp };
      push = 0;
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!drag) return hover(e);
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.moved += Math.abs(dx) + Math.abs(dy);
      if (drag.moved < 6) return;
      drag.x = e.clientX;
      drag.y = e.clientY;
      if (busy) return;
      planTour(SETTINGS.stayByHand);
      tip.classList.remove("is-on");
      canvas.classList.add("is-grabbing");
      const seconds = Math.max(0.008, (e.timeStamp - drag.time) / 1000);
      drag.time = e.timeStamp;
      globe.yaw += dx / globe.radius;
      globe.pitch = clamp(globe.pitch + dy / globe.radius, -1, 1);
      push = lerp(push, clamp(dx / globe.radius / seconds, -9, 9), 0.4);
    });
    const end = (e) => {
      if (!drag) return;
      const { moved, pin, time } = drag;
      drag = null;
      canvas.classList.remove("is-grabbing");
      if (e.type === "pointerup" && moved < 6 && pin >= 0) { push = 0; byHand(go)(pin); }
      if (e.timeStamp - time > 80) push = 0; // held still before letting go
    };
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);
    canvas.addEventListener("pointerleave", () => tip.classList.remove("is-on"));
    globe.held = () => drag !== null;
  }

  /* ---------- Every frame ---------- */

  let onScreen = true;
  new IntersectionObserver(([entry]) => { onScreen = entry.isIntersecting; }, { threshold: 0.2 }).observe(hero);

  let last = performance.now();
  function tick(now) {
    requestAnimationFrame(tick);
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    if (!onScreen) return;
    const moving = tweens.size > 0;
    runTweens(dt);
    if (!globe) return;
    const before = globe.yaw;
    if (!busy && !globe.held()) {
      push = Math.abs(push) < 0.01 ? 0 : push * Math.exp(-2.6 * dt);
      globe.yaw += push * dt;
    }
    // A resting globe costs nothing: draw only when something changed
    if (moving || globe.stale || globe.held() || globe.yaw !== before) globe.draw();
  }

  async function start() {
    measure();
    // Start with a few photos already on the pile
    const first = Array.from({ length: Math.min(SETTINGS.pile, STOPS.length - 1) }, () => {
      const item = makePhoto(draw());
      item.box.classList.add("is-waiting");
      pile.push(item);
      return item;
    });
    arrange();
    requestAnimationFrame(tick);
    const dealt = Promise.all(first.map(({ i }) => Promise.race([photo(i), wait(4)]))).then(() => {
      first.toReversed().forEach(({ box }, n) => setTimeout(() => box.classList.remove("is-waiting"), n * 130));
    });
    try {
      globe = await createGlobe();
      Object.assign(globe, globe.aim(top()));
      listenToGlobe();
      globe.light(top());
      globe.mark(top());
      globe.draw();
      stage.classList.add("is-ready");
    } catch (error) {
      console.warn("The 3D globe could not start, showing the photos without it.", error);
      stage.classList.add("is-flat");
    }
    new ResizeObserver(() => { measure(); if (globe) { globe.resize(); globe.draw(); } }).observe(main);
    loadThumbs((i) => globe?.setPhoto(i, thumbs[i]));
    await dealt;
    await wait(0.8);
    if (globe && globe.quality < 1 && !busy) globe.tune(); // measured again now that loading is over
    speak(top());
    lineUp();
    planTour(2.2);
  }

  start();
})();
