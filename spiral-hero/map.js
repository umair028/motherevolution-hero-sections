/* The faint world map behind the spiral, the same one as in portrait-hero.
   It is only decoration: without it the page is still complete. */
(async () => {
  "use strict";
  const MAP = "https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/land-110m.json";
  const map = document.querySelector(".hero__map");
  if (!map) return;

  const world = await (await fetch(MAP)).json();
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
  map.querySelector("path").setAttribute("d", path);
  map.classList.add("is-drawn");
})().catch(() => {});
