'use strict';
// The layouts for each number of cameras, as the number of big tiles. 0 means
// that all tiles are equal. The first one is the default.
const LAYOUTS = {
  1: [0], 2: [0, 1], 3: [1, 0], 4: [0, 1], 5: [2, 1], 6: [1, 2, 0], 7: [0, 1, 3], 8: [1, 0], 9: [0, 1], 10: [2, 1, 0],
};

// Places 1 to 10 tiles, all 16:9, inside the TV's safe area. Big tiles come first.
function tileLayout(count, big = LAYOUTS[count][0]) {
  const width = 1728;
  const height = 972;
  const gap = 16;
  const rects = [];
  // The width of n tiles next to each other, and the largest tile that fits.
  const span = (n, w) => n * w + (n - 1) * gap;
  const fit = (across, down) => Math.min((width - (across - 1) * gap) / across, (height - (down - 1) * gap) / down * 16 / 9);

  // Rows of equal tiles.
  const equal = (...rows) => {
    const w = fit(Math.max(...rows), rows.length);
    const h = w * 9 / 16;
    const top = (height - span(rows.length, h)) / 2;
    rows.forEach((tiles, r) => {
      const left = (width - span(tiles, w)) / 2;
      for (let i = 0; i < tiles; i += 1) rects.push({ x: left + i * (w + gap), y: top + r * (h + gap), w, h });
    });
  };

  // Rows of the same width. Fewer tiles in a row are bigger.
  const rows = (...counts) => {
    const down = (all) => counts.reduce((sum, n) => sum + (all - (n - 1) * gap) / n * 9 / 16 + gap, -gap);
    const slope = counts.reduce((sum, n) => sum + 9 / 16 / n, 0);
    const all = Math.min(width, width + (height - down(width)) / slope);
    let y = (height - down(all)) / 2;
    counts.forEach((n) => {
      const w = (all - (n - 1) * gap) / n;
      for (let i = 0; i < n; i += 1) rects.push({ x: (width - all) / 2 + i * (w + gap), y, w, h: w * 9 / 16 });
      y += w * 9 / 16 + gap;
    });
  };

  // One big tile, as high as some small ones. The small ones fill the columns
  // on its right, and a row below it if there is one.
  const corner = (high, columns, below = 0) => {
    const w = fit(high + columns, high + below);
    const h = w * 9 / 16;
    const left = (width - span(high + columns, w)) / 2;
    const top = (height - span(high + below, h)) / 2;
    const small = (column, row) => rects.push({ x: left + column * (w + gap), y: top + row * (h + gap), w, h });
    rects.push({ x: left, y: top, w: span(high, w), h: span(high, h) });
    for (let row = 0; row < high; row += 1) for (let i = 0; i < columns; i += 1) small(high + i, row);
    if (below) for (let i = 0; i < high + columns; i += 1) small(i, high);
  };

  ({
    '1/0': () => equal(1),
    '2/0': () => equal(2),
    '2/1': () => {
      corner(2, 1);
      const [first, second] = rects.splice(0);
      rects.push(first, { ...second, y: (height - second.h) / 2 });
    },
    '3/1': () => corner(2, 1),
    '3/0': () => equal(2, 1),
    '4/0': () => equal(2, 2),
    '4/1': () => corner(3, 1),
    '5/2': () => rows(2, 3),
    '5/1': () => corner(4, 1),
    '6/1': () => corner(2, 1, 1),
    '6/2': () => rows(2, 4),
    '6/0': () => equal(3, 3),
    '7/0': () => equal(2, 3, 2),
    '7/1': () => corner(3, 2),
    '7/3': () => rows(3, 4),
    '8/1': () => corner(3, 1, 1),
    '8/0': () => equal(3, 2, 3),
    '9/0': () => equal(3, 3, 3),
    '9/1': () => corner(4, 2),
    '10/2': () => rows(2, 4, 4),
    '10/1': () => corner(4, 1, 1),
    '10/0': () => equal(3, 4, 3),
  })[`${count}/${big}`]();
  return rects;
}

if (typeof module !== 'undefined') module.exports = { LAYOUTS, tileLayout };
