/* Exhibit section: a wall of framed photos that moves along by itself, without end.
   It can also be moved with the arrows, by dragging, swiping or with the arrow keys. */
(() => {
  "use strict";

  const SETTINGS = {
    autoplay: true, // false: the photos only move when somebody moves them
    seconds: 3.2,   // how long each photo stays
    glide: 1500,    // how long the move to the next one takes, in milliseconds
  };

  const section = document.querySelector(".mo-exhibit");
  const wall = section.querySelector(".mo-exhibit__wall");
  const list = wall.querySelector("ul");
  const calm = matchMedia("(prefers-reduced-motion: reduce)");

  // The same works once more on both sides, so the wall never ends
  const originals = [...list.children];
  const count = originals.length;
  const copies = () => originals.map((work) => {
    const copy = work.cloneNode(true);
    copy.setAttribute("aria-hidden", "true");
    copy.querySelector("img").alt = "";
    return copy;
  });
  const before = copies(), after = copies();
  list.prepend(...before);
  list.append(...after);
  const works = [...before, ...originals, ...after];
  works.forEach((work, i) => work.style.setProperty("--n", Math.max(0, Math.min(i - count, 3)) + 1));

  /* ---------- Where things are ---------- */

  const left = (i) => works[i].getBoundingClientRect().left;
  const rest = (i) => left(i) - left(0);   // the wall's position when work i hangs first from the left
  const round = () => rest(count);         // the length of one full set
  const nearest = () => {
    const far = works.map((_, i) => Math.abs(rest(i) - wall.scrollLeft));
    return far.indexOf(Math.min(...far));
  };

  let now = count; // the work in front
  function light(i) {
    now = i;
    works.forEach((work, n) => work.classList.toggle("is-lit", n % count === i % count));
    section.dataset.colour = works[i].dataset.colour;
  }

  // Step back to the same work in the middle set; nobody can see this happen
  function centre() {
    const by = now < count ? 1 : now >= 2 * count ? -1 : 0;
    if (!by) return 0;
    const shift = by * round();
    wall.scrollLeft += shift;
    now += by * count;
    return shift;
  }

  /* ---------- Moving ---------- */

  let frame = 0;  // not 0 while the wall glides
  let parked = 0; // where the last glide ended
  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
    parked = wall.scrollLeft;
    wall.classList.remove("is-gliding");
  }

  const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);

  function glide(i, ms = SETTINGS.glide) {
    stop();
    light(i);
    const from = wall.scrollLeft, to = rest(i);
    if (calm.matches) { wall.scrollLeft = to; centre(); return; }
    wall.classList.add("is-gliding");
    let begin;
    const step = (time) => {
      begin ??= time;
      const t = Math.min(1, (time - begin) / ms);
      wall.scrollLeft = from + (to - from) * ease(t);
      if (t < 1) { frame = requestAnimationFrame(step); return; }
      centre();
      stop();
    };
    frame = requestAnimationFrame(step);
  }

  function go(by, ms) {
    centre();
    glide(now + by, ms);
    plan();
  }

  /* ---------- By itself ---------- */

  const playing = SETTINGS.autoplay && !calm.matches;
  let hovering = false, onScreen = false, held = null, timer = 0;

  // It waits while the mouse rests on the photos, or somebody is on them with the keyboard
  const waiting = () => hovering || held || !onScreen || document.hidden || wall.matches(":focus-visible");

  function plan(seconds = SETTINGS.seconds + SETTINGS.glide / 1000) {
    clearTimeout(timer);
    if (playing) timer = setTimeout(() => (waiting() ? plan(1) : go(1)), seconds * 1000);
  }

  wall.addEventListener("pointerenter", (e) => { hovering = e.pointerType === "mouse"; });
  wall.addEventListener("pointerleave", () => { hovering = false; });

  /* ---------- By hand ---------- */

  section.querySelector("[data-back]").addEventListener("click", () => go(-1, 900));
  section.querySelector("[data-on]").addEventListener("click", () => go(1, 900));
  wall.addEventListener("keydown", (e) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (by) { e.preventDefault(); go(by, 900); }
  });

  // Swiping and the trackpad scroll the wall natively
  let settled = 0, width = wall.clientWidth;
  for (const type of ["wheel", "touchstart"]) wall.addEventListener(type, (e) => {
    if (type === "wheel" && Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return; // just scrolling down the page
    stop();
    plan();
  }, { passive: true });
  wall.addEventListener("scroll", () => {
    if (frame || wall.clientWidth !== width) return; // gliding, or the window has just changed size
    if (Math.abs(wall.scrollLeft - parked) < 1) return; // the end of a glide, not somebody scrolling
    const i = nearest();
    if (i !== now) light(i);
    clearTimeout(settled);
    settled = setTimeout(() => { if (!frame && !held) { centre(); plan(); } }, 180);
  }, { passive: true });

  // Dragging with the mouse
  wall.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "mouse" || e.button) return;
    stop();
    held = { x: e.clientX, left: wall.scrollLeft, from: now };
    wall.setPointerCapture(e.pointerId);
    wall.classList.add("is-held");
  });
  wall.addEventListener("pointermove", (e) => {
    if (!held) return;
    wall.scrollLeft = held.left - (e.clientX - held.x);
    light(nearest());
    held.left += centre();
  });
  for (const type of ["pointerup", "pointercancel"]) wall.addEventListener(type, (e) => {
    if (!held) return;
    const moved = held.x - e.clientX;
    held = null;
    wall.classList.remove("is-held");
    light(nearest());
    // a short flick is enough for the next one
    const ahead = rest(now) - wall.scrollLeft;
    if (moved > 40 && ahead < -1) now += 1;
    else if (moved < -40 && ahead > 1) now -= 1;
    glide(now, 700);
    plan();
  });

  /* ---------- Start ---------- */

  light(count);
  new ResizeObserver(() => { stop(); width = wall.clientWidth; wall.scrollLeft = rest(now); }).observe(wall);

  if (!calm.matches) section.classList.add("is-waiting"); // the works are hung when the section comes into view
  new IntersectionObserver(([entry]) => {
    const arriving = entry.isIntersecting && !onScreen;
    onScreen = entry.isIntersecting;
    if (!arriving) return;
    section.classList.remove("is-waiting");
    plan();
  }, { threshold: 0.3 }).observe(section);
})();
