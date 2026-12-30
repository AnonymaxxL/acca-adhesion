// Prépare le logo pour la carte de membre en PDF : public/logo-acca-compact.png
// posé sur fond blanc, en pixels RGB compressés, écrit dans src/logo-pdf.js.
// À relancer seulement si le logo change : node scripts/logo-pdf.mjs

import { readFileSync, writeFileSync } from "node:fs";
import { deflateSync, inflateSync } from "node:zlib";

const png = readFileSync(new URL("../public/logo-acca-compact.png", import.meta.url));
if (png.toString("latin1", 1, 4) !== "PNG") throw new Error("Ce n'est pas un PNG.");

let width = 0;
let height = 0;
let colorType = 0;
const idat = [];
for (let pos = 8; pos < png.length; ) {
  const length = png.readUInt32BE(pos);
  const type = png.toString("latin1", pos + 4, pos + 8);
  const data = png.subarray(pos + 8, pos + 8 + length);
  if (type === "IHDR") {
    width = data.readUInt32BE(0);
    height = data.readUInt32BE(4);
    colorType = data[9];
    if (data[8] !== 8 || data[12] !== 0) throw new Error("PNG 8 bits non entrelacé attendu.");
  }
  if (type === "IDAT") idat.push(data);
  pos += 12 + length;
}
const channels = { 2: 3, 6: 4 }[colorType];
if (!channels) throw new Error("PNG RGB ou RGBA attendu.");

// Filtres PNG ligne par ligne.
const raw = inflateSync(Buffer.concat(idat));
const stride = width * channels;
const pixels = Buffer.alloc(stride * height);
for (let y = 0; y < height; y++) {
  const filter = raw[y * (stride + 1)];
  const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
  for (let x = 0; x < stride; x++) {
    const a = x >= channels ? pixels[y * stride + x - channels] : 0;
    const b = y > 0 ? pixels[(y - 1) * stride + x] : 0;
    const c = x >= channels && y > 0 ? pixels[(y - 1) * stride + x - channels] : 0;
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
    const predictor = [0, a, b, (a + b) >> 1, paeth][filter];
    if (predictor === undefined) throw new Error("Filtre PNG inconnu.");
    pixels[y * stride + x] = (line[x] + predictor) & 0xff;
  }
}

// Fond blanc : la carte est blanche à cet endroit.
const rgb = Buffer.alloc(width * height * 3);
for (let i = 0; i < width * height; i++) {
  const alpha = channels === 4 ? pixels[i * 4 + 3] / 255 : 1;
  for (let k = 0; k < 3; k++) {
    rgb[i * 3 + k] = Math.round(pixels[i * channels + k] * alpha + 255 * (1 - alpha));
  }
}

const data = deflateSync(rgb, { level: 9 }).toString("base64");
writeFileSync(
  new URL("../src/logo-pdf.js", import.meta.url),
  "// Fichier créé par scripts/logo-pdf.mjs à partir de public/logo-acca-compact.png : ne pas modifier à la main.\n" +
    `export const LOGO = { width: ${width}, height: ${height}, data: "${data}" };\n`
);
console.log(`Logo ${width} × ${height} prêt (${Math.round(data.length / 1024)} Ko).`);
