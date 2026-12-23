'use strict';

/** Generates the app icon (SVG, PNG, and multi-size ICO) with no external art. */

const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const ROOT = path.resolve(__dirname, '..');
const ICONS = path.join(ROOT, 'assets');
const SVG_FILE = path.join(ICONS, 'icon.svg');
const PNG_FILE = path.join(ICONS, 'icon.png');
const ICO_FILE = path.join(ICONS, 'icon.ico');

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#214E41"/>
      <stop offset="1" stop-color="#0F2C25"/>
    </linearGradient>
    <linearGradient id="page" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#FBF6EA"/>
      <stop offset="1" stop-color="#EFE5D1"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.5" cy="0.32" r="0.62">
      <stop offset="0" stop-color="#FFFFFF" stop-opacity="0.14"/>
      <stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/>
    </radialGradient>
    <filter id="shadow" x="-20%" y="-20%" width="140%" height="150%">
      <feDropShadow dx="0" dy="14" stdDeviation="12" flood-color="#06140F" flood-opacity="0.38"/>
    </filter>
  </defs>
  <rect x="16" y="16" width="480" height="480" rx="112" fill="url(#bg)"/>
  <rect x="16" y="16" width="480" height="480" rx="112" fill="url(#glow)"/>
  <rect x="28" y="28" width="456" height="456" rx="102" fill="none" stroke="#F8F2E6" stroke-opacity="0.13" stroke-width="4"/>
  <circle cx="392" cy="120" r="22" fill="#E5A45C"/>
  <g filter="url(#shadow)">
    <path d="M256 170 C212 144 160 140 112 154 L112 348 C160 334 212 338 256 364 Z" fill="url(#page)"/>
    <path d="M256 170 C300 144 352 140 400 154 L400 348 C352 334 300 338 256 364 Z" fill="url(#page)"/>
    <path d="M256 170 C300 144 352 140 400 154 L400 348 C352 334 300 338 256 364 Z" fill="#0A1B16" fill-opacity="0.07"/>
  </g>
  <path d="M256 170 V364" stroke="#BF512C" stroke-width="12" stroke-linecap="round"/>
  <g fill="none" stroke="#173C32" stroke-opacity="0.34" stroke-width="10" stroke-linecap="round">
    <path d="M150 200 C178 192 204 196 228 208"/>
    <path d="M150 240 C178 232 204 236 228 248"/>
    <path d="M150 280 C178 272 204 276 228 288"/>
    <path d="M284 208 C308 196 334 192 362 200"/>
    <path d="M284 248 C308 236 334 232 362 240"/>
    <path d="M284 288 C308 276 334 272 362 280"/>
  </g>
  <path d="M366 160 L366 238 L346 220 L326 238 L326 160 Z" fill="#D99554" transform="translate(0 -2)"/>
</svg>`;

/**
 * Build a classic 32-bit DIB icon image (BITMAPINFOHEADER + BGRA pixels + AND mask).
 * Small Windows icon sizes work best as DIB entries; only 256px uses PNG.
 */
function buildDib(rgba, size) {
  const header = Buffer.alloc(40);
  const pixels = Buffer.alloc(size * size * 4);
  const maskRow = Math.ceil(size / 32) * 4;
  const mask = Buffer.alloc(maskRow * size);
  for (let row = 0; row < size; row++) {
    const srcY = size - 1 - row; // DIB rows are stored bottom-up
    for (let x = 0; x < size; x++) {
      const s = (srcY * size + x) * 4;
      const d = (row * size + x) * 4;
      pixels[d] = rgba[s + 2];
      pixels[d + 1] = rgba[s + 1];
      pixels[d + 2] = rgba[s];
      pixels[d + 3] = rgba[s + 3];
      if (rgba[s + 3] < 128) mask[row * maskRow + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(size, 4);
  header.writeInt32LE(size * 2, 8); // height covers XOR pixels and AND mask
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(32, 14);
  header.writeUInt32LE(0, 16); // BI_RGB
  header.writeUInt32LE(pixels.length + mask.length, 20);
  return Buffer.concat([header, pixels, mask]);
}

function buildIco(images) {
  const count = images.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(count, 4);
  const entries = [];
  let offset = 6 + count * 16;
  for (const { size, buffer } of images) {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0);
    entry.writeUInt8(size >= 256 ? 0 : size, 1);
    entry.writeUInt8(0, 2);
    entry.writeUInt8(0, 3);
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(buffer.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += buffer.length;
    entries.push(entry);
  }
  return Buffer.concat([header, ...entries, ...images.map((x) => x.buffer)]);
}

async function main() {
  fs.mkdirSync(ICONS, { recursive: true });
  fs.writeFileSync(SVG_FILE, svg);

  const svgBuffer = Buffer.from(svg);
  await sharp(svgBuffer).resize(512, 512).png().toFile(PNG_FILE);

  const sizes = [256, 128, 64, 48, 32, 16];
  const images = [];
  for (const size of sizes) {
    const resized = sharp(svgBuffer).resize(size, size);
    let buffer;
    if (size >= 256) {
      buffer = await resized.png().toBuffer();
    } else {
      const { data } = await resized.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      buffer = buildDib(data, size);
    }
    images.push({ size, buffer });
  }
  fs.writeFileSync(ICO_FILE, buildIco(images));
  console.log('Wrote assets/icon.svg, assets/icon.png, assets/icon.ico');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
