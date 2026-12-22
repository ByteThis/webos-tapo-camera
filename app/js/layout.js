'use strict';
// Places 1 to 8 tiles, all 16:9, inside the TV's safe area.
function tileLayout(count, width = 1728, height = 972, gap = 16) {
  const rects = [];
  const row = (tiles, w, y) => {
    const h = w * 9 / 16;
    const x = (width - tiles * w - (tiles - 1) * gap) / 2;
    for (let i = 0; i < tiles; i += 1) rects.push({ x: x + i * (w + gap), y, w, h });
  };
  const third = (width - 2 * gap) / 3;
  const half = (width - gap) / 2;
  if (count === 1) {
    rects.push({ x: 0, y: 0, w: width, h: height });
  } else if (count === 2) {
    row(2, half, (height - half * 9 / 16) / 2);
  } else if (count === 3) {
    const h = third * 9 / 16;
    const big = 2 * third + gap;
    const y = (height - 2 * h - gap) / 2;
    rects.push({ x: 0, y, w: big, h: 2 * h + gap });
    rects.push({ x: big + gap, y, w: third, h });
    rects.push({ x: big + gap, y: y + h + gap, w: third, h });
  } else if (count === 4) {
    const h = (height - gap) / 2;
    row(2, h * 16 / 9, 0);
    row(2, h * 16 / 9, h + gap);
  } else if (count === 5) {
    const y = (height - (half + third) * 9 / 16 - gap) / 2;
    row(2, half, y);
    row(3, third, y + half * 9 / 16 + gap);
  } else if (count === 7) {
    const h = (height - 2 * gap) / 3;
    [2, 3, 2].forEach((tiles, i) => row(tiles, h * 16 / 9, i * (h + gap)));
  } else {
    // 6 and 8: one large tile, with small ones on its right and below.
    const side = count / 2;
    const h = (height - (side - 1) * gap) / side;
    const w = h * 16 / 9;
    const x = (width - side * w - (side - 1) * gap) / 2;
    const large = side - 1;
    rects.push({ x, y: 0, w: large * w + (large - 1) * gap, h: large * h + (large - 1) * gap });
    for (let i = 0; i < large; i += 1) rects.push({ x: x + large * (w + gap), y: i * (h + gap), w, h });
    row(side, w, large * (h + gap));
  }
  return rects;
}

if (typeof module !== 'undefined') module.exports = { tileLayout };
