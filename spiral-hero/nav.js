/* Navbar: the menu on phones, the light that glides between the links, and the glint on the rim */
(() => {
  "use strict";
  const nav = document.querySelector(".nav"), toggle = nav.querySelector(".nav__toggle"), links = nav.querySelector(".nav__links");

  const open = (on) => { nav.classList.toggle("is-open", on); toggle.setAttribute("aria-expanded", on); };
  toggle.addEventListener("click", () => open(!nav.classList.contains("is-open")));
  nav.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && nav.classList.contains("is-open")) { open(false); toggle.focus(); }
  });
  document.addEventListener("pointerdown", (e) => { if (!nav.contains(e.target)) open(false); });

  links.addEventListener("click", (e) => { if (e.target.closest("a")) open(false); });

  const mark = document.createElement("span");
  mark.className = "nav__mark";
  links.prepend(mark);
  function highlight(link = links.querySelector("[aria-current]") || links.querySelector("a")) {
    mark.style.width = link.offsetWidth + "px";
    mark.style.transform = `translateX(${link.offsetLeft}px)`;
  }
  links.addEventListener("pointerover", (e) => { const link = e.target.closest("a"); if (link) highlight(link); });
  links.addEventListener("pointerleave", () => highlight());
  links.addEventListener("focusin", (e) => highlight(e.target));
  links.addEventListener("focusout", () => highlight());
  highlight();

  nav.addEventListener("pointermove", (e) => {
    nav.style.setProperty("--x", e.clientX - nav.getBoundingClientRect().left + "px");
    nav.style.setProperty("--lit", 0.95);
  });
  nav.addEventListener("pointerleave", () => nav.style.setProperty("--lit", 0));

  new ResizeObserver(() => { // also when the font arrives
    mark.style.transition = "none";
    highlight();
    mark.offsetWidth;
    mark.style.transition = "";
  }).observe(links);
})();
