'use strict';
// Rules for typing an IP address with number keys.
const Address = {
  valid: (text) => /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/.test(text),

  // Returns the text with one more key, or the same text if the key does not fit.
  type(text, key) {
    const next = text + key;
    const parts = next.split('.');
    if (parts.length > 4 || next.startsWith('.') || next.includes('..')) return text;
    return parts.every((part) => part.length <= 3 && Number(part) <= 255) ? next : text;
  },
};

if (typeof module !== 'undefined') module.exports = { Address };
