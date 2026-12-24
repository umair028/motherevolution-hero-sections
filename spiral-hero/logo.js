/* The logo over the spiral: dark on light photos, white on dark ones, changing as the photos pass.
   The letters are cut out of a layer that shows what is behind it, turned into black or white (see .is-cut in hero.css).
   Without this file, or in a browser that can't do it, the logo is simply dark. */
(() => {
  "use strict";
  const logo = document.querySelector(".hero__logo");
  if (!logo || !(CSS.supports("backdrop-filter", "invert(1)") || CSS.supports("-webkit-backdrop-filter", "invert(1)"))) return;

  // Draws every letter exactly where the browser has placed it
  function cut() {
    const box = logo.getBoundingClientRect();
    if (!box.width) return;
    const sharp = Math.max(2, devicePixelRatio || 1);
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(box.width * sharp);
    canvas.height = Math.ceil(box.height * sharp);
    const pen = canvas.getContext("2d");
    pen.scale(canvas.width / box.width, canvas.height / box.height);

    const texts = document.createTreeWalker(logo, NodeFilter.SHOW_TEXT), range = document.createRange();
    while (texts.nextNode()) {
      const text = texts.currentNode, style = getComputedStyle(text.parentElement);
      pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      for (let i = 0; i < text.length; i++) {
        range.setStart(text, i);
        range.setEnd(text, i + 1);
        const place = range.getBoundingClientRect();
        pen.fillText(text.data[i], place.left - box.left, place.top - box.top + pen.measureText("M").fontBoundingBoxAscent);
      }
    }
    logo.style.setProperty("--letters", `url(${canvas.toDataURL()})`);
    logo.classList.add("is-cut");
  }

  document.fonts.load("300 40px Lato", "MOTHEREVOLUTION™").catch(() => {}).then(() => new ResizeObserver(cut).observe(logo));
})();
