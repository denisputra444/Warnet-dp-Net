'use strict';

window.DpNetQRIS = (function () {
  function hashSeed(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function isFinderModule(r, c, size) {
    const inTopLeft = r < 7 && c < 7;
    const inTopRight = r < 7 && c >= size - 7;
    const inBottomLeft = r >= size - 7 && c < 7;
    if (!inTopLeft && !inTopRight && !inBottomLeft) return null;

    const lr = r >= size - 7 ? r - (size - 7) : r;
    const lc = c >= size - 7 ? c - (size - 7) : c;
    if (lr === 0 || lr === 6 || lc === 0 || lc === 6) return true;
    if (lr >= 2 && lr <= 4 && lc >= 2 && lc <= 4) return true;
    return false;
  }

  function renderSvg(payloadText) {
    const size = 25;
    const cell = 8;
    const pad = 12;
    const dim = size * cell + pad * 2;
    let seed = hashSeed(String(payloadText || 'DP-NET-QRIS'));
    let rects = '';

    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const finder = isFinderModule(r, c, size);
        let filled = false;
        if (finder !== null) {
          filled = finder;
        } else if ((r === 7 && c < 8) || (c === 7 && r < 8) || (r === 7 && c >= size - 8) || (c === size - 8 && r < 8) || (r === size - 8 && c < 8) || (c === 7 && r >= size - 8)) {
          filled = false;
        } else if (r === 6 || c === 6) {
          filled = (r + c) % 2 === 0;
        } else if (r >= 10 && r <= 14 && c >= 10 && c <= 14) {
          filled = false;
        } else {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          filled = (seed & 3) !== 0 && ((seed >>> 4) & 1) === 1;
        }
        if (filled) {
          rects += `<rect x="${pad + c * cell}" y="${pad + r * cell}" width="${cell}" height="${cell}" fill="#0B132B"/>`;
        }
      }
    }

    const centerX = pad + 10 * cell;
    const centerY = pad + 10 * cell;
    const centerBox = 5 * cell;

    return `
      <svg width="320" height="320" viewBox="0 0 ${dim} ${dim}" role="img" aria-label="Kode QRIS pembayaran dp-Net">
        <rect width="${dim}" height="${dim}" fill="#ffffff"/>
        ${rects}
        <rect x="${centerX + 2}" y="${centerY + 2}" width="${centerBox - 4}" height="${centerBox - 4}" rx="4" fill="#0B132B"/>
        <text x="${centerX + centerBox / 2}" y="${centerY + centerBox / 2 + 5}" text-anchor="middle" fill="#ffffff" font-family="Plus Jakarta Sans, sans-serif" font-weight="800" font-size="14">dp</text>
      </svg>
    `;
  }

  return { renderSvg };
})();
