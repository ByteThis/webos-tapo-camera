'use strict';
// Moves the focus with the arrow keys. Every item that can take the focus has
// a data-go attribute. The Magic Remote pointer moves the same focus.
const Focus = {
  root: document.body,

  items: () => [...Focus.root.querySelectorAll('[data-go]')]
    .filter((item) => !item.hasAttribute('aria-disabled') && item.offsetParent && getComputedStyle(item).visibility !== 'hidden'),

  current() {
    const item = document.activeElement && document.activeElement.closest('[data-go]');
    return item && Focus.root.contains(item) ? item : null;
  },

  to(id) {
    const item = typeof id === 'string' ? Focus.root.querySelector(`[data-go="${id}"]`) : id;
    const target = item && Focus.items().includes(item) ? item : Focus.items()[0];
    if (!target) return;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'nearest' });
  },

  // Returns false if there is nothing in that direction.
  move(direction) {
    const from = Focus.current();
    if (!from) {
      Focus.to();
      return true;
    }
    const a = from.getBoundingClientRect();
    const horizontal = direction === 'left' || direction === 'right';
    let best = null;
    let bestScore = Infinity;
    for (const item of Focus.items()) {
      const b = item.getBoundingClientRect();
      const ahead = {
        left: a.left - b.right,
        right: b.left - a.right,
        up: a.top - b.bottom,
        down: b.top - a.bottom,
      }[direction];
      if (item === from || ahead < -8) continue;
      const aside = horizontal
        ? Math.max(0, b.top - a.bottom, a.top - b.bottom)
        : Math.max(0, b.left - a.right, a.left - b.right);
      const offset = horizontal
        ? Math.abs(a.top + a.height / 2 - b.top - b.height / 2)
        : Math.abs(a.left + a.width / 2 - b.left - b.width / 2);
      if (horizontal && aside > 0) continue;
      const score = Math.max(0, ahead) + aside * 3 + offset * 0.3;
      if (score < bestScore) {
        best = item;
        bestScore = score;
      }
    }
    if (best) Focus.to(best);
    return Boolean(best);
  },
};
