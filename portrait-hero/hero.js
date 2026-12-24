/* MOTHERevolution portrait hero: the next photo slides out from behind and lands on top.
   Photos and words are in photos.js. */
(() => {
  "use strict";

  const SETTINGS = {
    autoplay: true, // keep changing on its own
    stay: 4.5,      // seconds each photo stays at the front
    stayByHand: 9,  // ...and after someone has chosen a photo
    map: "https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/land-110m.json", // Natural Earth, public domain
  };

  const PHOTOS = window.MO_PHOTOS;
  const hero = document.querySelector(".mo-hero");
  const $ = (s) => hero.querySelector(s);
  const cards = $(".mo-cards"), work = $("[data-work]");
  const calm = matchMedia("(prefers-reduced-motion: reduce)");

  const at = (i) => (i + PHOTOS.length) % PHOTOS.length;
  PHOTOS.forEach(({ photo }) => { new Image().src = photo; }); // ready before they are needed

  function makeCard(i, place) {
    const card = document.createElement("div"), img = document.createElement("img");
    card.className = "mo-card is-" + place;
    card.dataset.colour = PHOTOS[i].colour;
    img.src = PHOTOS[i].photo;
    img.alt = place === "front" ? PHOTOS[i].alt : "";
    card.append(img);
    return card;
  }

  const animate = (el, frames, ms, easing) => el.animate(frames, { duration: calm.matches ? 0 : ms, easing, fill: "backwards" }).finished;

  // How big a photo can be while it is out at the side without passing over the text there
  const beside = matchMedia("(min-width: 1001px)");
  function sizeOutside(by) {
    if (!beside.matches) return 0.78;
    const words = document.createRange();
    words.selectNodeContents($(by > 0 ? ".mo-side--right" : ".mo-side--left"));
    const text = words.getBoundingClientRect(), photo = cards.getBoundingClientRect();
    const room = (by > 0 ? text.left - photo.right : photo.left - text.right) / photo.width;
    return Math.max(0.29, Math.min(0.78, room - 0.05));
  }

  let front = 0;
  let busy = false;
  let waiting = 0; // a click made while a photo was still moving
  let byHand = false; // someone chose this photo, so it stays longer

  // by: 1 brings the right-hand photo to the front, -1 the left-hand one
  async function go(by) {
    if (busy) { waiting = by; return; }
    busy = true;
    clearTimeout(timer);
    hero.classList.add("is-moving"); // the arrival animation is over
    const side = by > 0 ? "right" : "left", other = by > 0 ? "left" : "right";
    const mover = $(".mo-card.is-" + side), covered = $(".mo-card.is-front"), old = $(".mo-card.is-" + other);
    const size = sizeOutside(by);
    const out = `translate(${by * (49 + size * 50)}%, 0%) rotate(${by * 5}deg) scale(${size})`; // just clear of the front photo
    const start = getComputedStyle(mover).transform;
    front = at(front + by);

    // Out from behind, then over the top; everything else stays still
    mover.className = "mo-card";
    mover.style.transform = out;
    await animate(mover, [{ transform: start }, { transform: out }], 520, "cubic-bezier(0.45, 0, 0.3, 1)");
    mover.style.zIndex = 4;
    hero.dataset.colour = PHOTOS[front].colour; // the background follows
    mover.style.transform = "none";
    const label = setTimeout(() => { work.textContent = PHOTOS[front].work; }, calm.matches ? 0 : 420);
    await animate(mover, [{ transform: out }, { transform: "none" }], 760, "cubic-bezier(0.5, 0, 0.15, 1)");
    clearTimeout(label);
    work.textContent = PHOTOS[front].work;
    mover.className = "mo-card is-front";
    mover.removeAttribute("style");
    mover.firstChild.alt = PHOTOS[front].alt;
    covered.remove();

    // The next photo peeks out, and the one just covered is quietly waiting on the other side
    const next = makeCard(at(front + by), side), last = makeCard(at(front - by), other);
    cards.prepend(next);
    old.after(last);
    animate(next, [{ transform: "scale(0.76)" }, {}], 800, "cubic-bezier(0.16, 1, 0.3, 1)");
    animate(last, [{ opacity: 0 }, {}], 500, "ease").then(() => old.remove());

    busy = false;
    if (waiting) { const step = waiting; waiting = 0; return go(step); }
    plan(byHand ? SETTINGS.stayByHand : SETTINGS.stay);
    byHand = false;
  }

  /* Moving on by itself, except while the pointer rests on the photos */
  const playing = SETTINGS.autoplay && !calm.matches;
  let hovering = false, onScreen = true, timer = 0;
  function plan(seconds = SETTINGS.stay) {
    clearTimeout(timer);
    if (playing) timer = setTimeout(() => (hovering || !onScreen || document.hidden ? plan(1) : go(1)), seconds * 1000);
  }
  const choose = (by) => { byHand = true; go(by); };

  $("[data-prev]").addEventListener("click", () => choose(-1));
  $("[data-next]").addEventListener("click", () => choose(1));
  cards.addEventListener("click", (e) => {
    if (e.target.closest(".is-left")) choose(-1);
    if (e.target.closest(".is-right")) choose(1);
  });
  cards.addEventListener("pointerenter", (e) => { hovering = e.pointerType === "mouse"; });
  cards.addEventListener("pointerleave", () => { hovering = false; });

  /* The faint world map in the background. It is only decoration: without it the page is still complete. */
  async function drawMap() {
    const world = await (await fetch(SETTINGS.map)).json();
    const { scale: [sx, sy], translate: [tx, ty] } = world.transform;
    const arcs = world.arcs.map((arc) => {
      let x = 0, y = 0;
      return arc.map(([dx, dy]) => [(x += dx) * sx + tx, (y += dy) * sy + ty]);
    });
    const outline = (ids) => ids.flatMap((id) => (id < 0 ? [...arcs[~id]].reverse() : arcs[id]));
    const height = (lat) => 1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * lat * Math.PI / 180)); // Miller projection
    const top = height(84), size = 1000 / (2 * Math.PI);
    const shapes = world.objects.land.geometries.flatMap((g) => (g.type === "Polygon" ? [g.arcs] : g.arcs)).flat().map(outline);
    let path = "";
    for (const shape of shapes) {
      if (shape.every(([, lat]) => lat < -60)) continue; // Antarctica
      // Follow the outline across the date line, then draw it at both ends of the map
      let shift = 0;
      const points = shape.map(([lon, lat], n) => {
        const jump = n ? lon - shape[n - 1][0] : 0;
        if (Math.abs(jump) > 180) shift -= Math.sign(jump) * 360;
        return [lon + shift, (top - height(lat)) * size];
      });
      const lons = points.map(([lon]) => lon), west = Math.min(...lons), east = Math.max(...lons);
      for (const copy of [-360, 0, 360]) {
        if (east + copy <= -180 || west + copy >= 180) continue;
        path += "M" + points.map(([lon, y]) => `${((lon + copy + 180) / 0.36).toFixed(1)} ${y.toFixed(1)}`).join("L") + "Z";
      }
    }
    $(".mo-map path").setAttribute("d", path);
  }
  drawMap().catch(() => {});

  const menu = $(".mo-nav"), menuButton = $(".mo-nav__toggle");
  const openMenu = (open) => { menu.classList.toggle("is-open", open); menuButton.setAttribute("aria-expanded", open); };
  menuButton.addEventListener("click", () => openMenu(!menu.classList.contains("is-open")));
  menu.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && menu.classList.contains("is-open")) { openMenu(false); menuButton.focus(); }
  });

  document.addEventListener("pointerdown", (e) => { if (!menu.contains(e.target)) openMenu(false); });

  // The white highlight glides to the link under the pointer or keyboard focus, then back to the current page
  const links = $(".mo-nav__links"), mark = document.createElement("span");
  mark.className = "mo-nav__mark";
  links.prepend(mark);
  links.addEventListener("click", (e) => { if (e.target.closest("a")) openMenu(false); });
  function highlight(link = links.querySelector("[aria-current]") || links.querySelector("a")) {
    mark.style.width = link.offsetWidth + "px";
    mark.style.transform = `translateX(${link.offsetLeft}px)`;
  }
  links.addEventListener("pointerover", (e) => { const link = e.target.closest("a"); if (link) highlight(link); });
  links.addEventListener("pointerleave", () => highlight());
  links.addEventListener("focusin", (e) => highlight(e.target));
  links.addEventListener("focusout", () => highlight());
  highlight();
  new ResizeObserver(() => { // also when the font arrives
    mark.style.transition = "none";
    highlight();
    mark.offsetWidth;
    mark.style.transition = "";
  }).observe(links);

  new IntersectionObserver(([entry]) => { onScreen = entry.isIntersecting; }, { threshold: 0.2 }).observe(hero);
  work.setAttribute("aria-live", playing ? "off" : "polite");
  plan();
})();
