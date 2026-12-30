// Carte de membre en PDF, au format carte bancaire (85,6 × 54 mm) : pièce jointe de l'e-mail
// et bouton « Télécharger » de la page de la carte.
//
// Le PDF est écrit directement (pas de bibliothèque) : polices standard Helvetica,
// logo en pixels compressés, photo JPEG telle quelle, QR code en carrés vectoriels.

import { encode } from "uqr";
import { LOGO } from "./logo-pdf.js";

const MM = 72 / 25.4; // points par millimètre
const CARD_W = 85.6;
const CARD_H = 54;
const PAD = 4;

const NAVY = [23, 50, 58];
const MUTED = [97, 116, 119];
const BLUE = [23, 107, 112];
const GOLD = [211, 173, 88];
const WHITE = [255, 255, 255];

// Largeurs Helvetica et Helvetica-Bold (millièmes de corps), codes WinAnsi 32 à 255.
const WIDTHS = {
  F1: [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,0,556,0,222,556,333,1000,556,556,333,1000,667,333,1000,0,611,0,0,222,222,333,333,350,556,1000,333,1000,500,333,944,0,500,500,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,400,584,333,333,333,556,537,278,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,584,611,556,556,556,556,500,556,500],
  F2: [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,0,556,0,278,556,500,1000,556,556,333,1000,667,333,1000,0,611,0,0,278,278,500,500,350,556,1000,333,1000,556,333,944,0,500,556,278,333,556,556,556,556,280,556,333,737,370,556,584,333,737,333,400,584,333,333,333,611,556,278,333,333,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,584,611,611,611,611,611,556,611,556],
};

// Caractères Windows-1252 entre 0x80 et 0x9F.
const CP1252 = {
  "€": 0x80, "‚": 0x82, "ƒ": 0x83, "„": 0x84, "…": 0x85, "†": 0x86, "‡": 0x87, "ˆ": 0x88, "‰": 0x89,
  "Š": 0x8a, "‹": 0x8b, "Œ": 0x8c, "Ž": 0x8e, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95,
  "–": 0x96, "—": 0x97, "˜": 0x98, "™": 0x99, "š": 0x9a, "›": 0x9b, "œ": 0x9c, "ž": 0x9e, "Ÿ": 0x9f,
};

function charCode(char) {
  const cp = char.codePointAt(0);
  if ((cp >= 32 && cp < 127) || (cp >= 0xa0 && cp <= 0xff)) return cp;
  return CP1252[char] ?? null;
}

// Texte → octets WinAnsi. Une lettre hors de la police perd son accent, sinon devient « ? ».
export function winAnsi(text) {
  const bytes = [];
  for (const char of String(text).replace(/\s+/g, " ")) {
    let code = charCode(char);
    if (code === null) {
      const plain = char.normalize("NFD").replace(/\p{M}/gu, "");
      code = plain.length === 1 ? charCode(plain) : null;
    }
    bytes.push(code ?? 0x3f);
  }
  return bytes;
}

// Largeur en points, espacement des lettres compris.
export function textWidth(text, font, size, spacing = 0) {
  const bytes = winAnsi(text);
  const units = bytes.reduce((sum, b) => sum + (WIDTHS[font][b - 32] || 0), 0);
  return (units * size) / 1000 + spacing * bytes.length;
}

// Nom sur une ou deux lignes (trois pour un nom très long), en réduisant le corps si besoin.
// Coupe entre les mots, sinon après un trait d'union ; en dernier recours, n'importe où et « … ».
export function fitName(name, maxWidth, sizes = [8.5, 8, 7.5, 7, 6.5, 6]) {
  const fits = (line, size) => textWidth(line, "F2", size) <= maxWidth;
  const wrap = (tokens, size) => {
    const lines = [];
    for (const { text, space } of tokens) {
      const last = lines[lines.length - 1];
      const joined = last === undefined ? null : last + (space ? " " : "") + text;
      if (joined !== null && fits(joined, size)) lines[lines.length - 1] = joined;
      else lines.push(text);
    }
    return lines;
  };
  const words = name.trim().split(/\s+/);
  const byWord = words.map((text) => ({ text, space: true }));
  const byHyphen = words.flatMap((word) =>
    word.split(/(?<=-)/).map((text, i) => ({ text, space: i === 0 }))
  );
  for (const maxLines of [2, 3]) {
    for (const size of maxLines === 2 ? sizes : sizes.slice(-2)) {
      for (const tokens of [byWord, byHyphen]) {
        const lines = wrap(tokens, size);
        if (lines.length <= maxLines && lines.every((line) => fits(line, size))) return { size, lines };
      }
    }
  }
  const size = sizes[sizes.length - 1];
  const chars = [...name.trim()].map((text) => ({ text, space: false }));
  const lines = wrap(chars, size);
  if (lines.length > 3) {
    let last = lines[2];
    while (last && !fits(last + "…", size)) last = last.slice(0, -1);
    lines.splice(2, Infinity, last.trimEnd() + "…");
  }
  return { size, lines };
}

// Dimensions et couleurs d'un JPEG (null s'il est illisible).
export function jpegInfo(bytes) {
  if (!(bytes && bytes[0] === 0xff && bytes[1] === 0xd8)) return null;
  let i = 2;
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) return null;
    const marker = bytes[i + 1];
    if (marker === 0xff) {
      i += 1;
      continue;
    }
    const length = (bytes[i + 2] << 8) | bytes[i + 3];
    const isFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isFrame) {
      const height = (bytes[i + 5] << 8) | bytes[i + 6];
      const width = (bytes[i + 7] << 8) | bytes[i + 8];
      const components = bytes[i + 9];
      if (!width || !height || ![1, 3].includes(components)) return null;
      return { width, height, components };
    }
    i += 2 + length;
  }
  return null;
}

/* ---------- Dessin ---------- */

const num = (value) => String(Math.round(value * 100) / 100);
const x = (mm) => num(mm * MM);
const y = (mmFromTop) => num((CARD_H - mmFromTop) * MM);
const color = ([r, g, b], op) => `${num(r / 255)} ${num(g / 255)} ${num(b / 255)} ${op}`;
const hex = (bytes) => "<" + bytes.map((b) => b.toString(16).padStart(2, "0")).join("") + ">";

// Rectangle (en mm, depuis le haut à gauche).
function rect(left, top, width, height) {
  return `${x(left)} ${y(top + height)} ${num(width * MM)} ${num(height * MM)} re`;
}

// Rectangle aux coins arrondis, pour découper la photo.
function roundedRect(left, top, width, height, radius) {
  const k = 0.5523 * radius;
  const [l, r, t, b] = [left, left + width, top, top + height];
  return [
    `${x(l + radius)} ${y(t)} m`,
    `${x(r - radius)} ${y(t)} l`,
    `${x(r - radius + k)} ${y(t)} ${x(r)} ${y(t + radius - k)} ${x(r)} ${y(t + radius)} c`,
    `${x(r)} ${y(b - radius)} l`,
    `${x(r)} ${y(b - radius + k)} ${x(r - radius + k)} ${y(b)} ${x(r - radius)} ${y(b)} c`,
    `${x(l + radius)} ${y(b)} l`,
    `${x(l + radius - k)} ${y(b)} ${x(l)} ${y(b - radius + k)} ${x(l)} ${y(b - radius)} c`,
    `${x(l)} ${y(t + radius)} l`,
    `${x(l)} ${y(t + radius - k)} ${x(l + radius - k)} ${y(t)} ${x(l + radius)} ${y(t)} c`,
    "h",
  ].join("\n");
}

// Ligne de texte ; baseline en mm depuis le haut.
function text(content, { font, size, rgb, left, baseline, spacing = 0 }) {
  return (
    `BT /${font} ${num(size)} Tf ${num(spacing)} Tc ${color(rgb, "rg")} ` +
    `1 0 0 1 ${x(left)} ${y(baseline)} Tm ${hex(winAnsi(content))} Tj ET`
  );
}

// Baseline d'une ligne de hauteur lineHeight (points) commençant à top (mm), comme un navigateur.
const baselineIn = (top, size, lineHeight) => top + ((lineHeight - 1.117 * size) / 2 + 0.905 * size) / MM;

function qrModules(textValue, left, top, size) {
  const { size: count, data } = encode(textValue, { ecc: "M", border: 0 });
  const margin = 2;
  const module = size / (count + margin * 2);
  const ops = [];
  data.forEach((row, r) => {
    for (let c = 0; c < count; c++) {
      if (!row[c]) continue;
      let end = c;
      while (end + 1 < count && row[end + 1]) end++;
      ops.push(rect(left + (c + margin) * module, top + (r + margin) * module, (end - c + 1) * module, module));
      c = end;
    }
  });
  return ops.join("\n") + "\nf";
}

function contentStream({ name, code, since, qrText, photo }) {
  const ops = [];
  const headBottom = 2.4 + 8.5 + 1.8;
  const bodyTop = headBottom + 0.7;
  const footTop = CARD_H - 4.8;
  const middle = (bodyTop + footTop) / 2;

  // Fond, filet doré, bandeau du bas.
  ops.push(color(WHITE, "rg"), rect(0, 0, CARD_W, CARD_H), "f");
  ops.push(color(GOLD, "rg"), rect(0, headBottom, CARD_W, 0.7), "f");
  ops.push(color(BLUE, "rg"), rect(0, footTop, CARD_W, CARD_H - footTop), "f");

  // Logo et « Carte de membre ».
  const logoH = 8.5;
  const logoW = (logoH * LOGO.width) / LOGO.height;
  ops.push(`q ${num(logoW * MM)} 0 0 ${num(logoH * MM)} ${x(PAD)} ${y(2.4 + logoH)} cm /Logo Do Q`);
  const kind = "CARTE DE MEMBRE";
  const kindSize = 5.5;
  const kindSpacing = 0.12 * kindSize;
  ops.push(
    text(kind, {
      font: "F2",
      size: kindSize,
      rgb: BLUE,
      left: CARD_W - PAD - (textWidth(kind, "F2", kindSize, kindSpacing) - kindSpacing) / MM,
      baseline: 2.4 + logoH / 2 + (0.718 * kindSize) / 2 / MM,
      spacing: kindSpacing,
    })
  );

  // Photo (facultative), recadrée au format 3:4 avec coins arrondis.
  let left = PAD;
  if (photo) {
    const w = 16.5;
    const h = 22;
    const top = middle - h / 2;
    const scale = Math.max(w / photo.width, h / photo.height);
    const iw = photo.width * scale;
    const ih = photo.height * scale;
    ops.push(
      "q",
      roundedRect(left, top, w, h, 1.5),
      "W n",
      `${num(iw * MM)} 0 0 ${num(ih * MM)} ${x(left + (w - iw) / 2)} ${y(top + (h + ih) / 2)} cm /Photo Do`,
      "Q"
    );
    left += w + 3;
  }

  // QR code à droite.
  const qrSize = 17;
  const qrLeft = CARD_W - PAD - qrSize;
  ops.push(color(NAVY, "rg"), qrModules(qrText, qrLeft, middle - qrSize / 2, qrSize));

  // Champs : intitulé gris en capitales, valeur en gras.
  const maxWidth = (qrLeft - 3 - left) * MM;
  const fitted = fitName(name, maxWidth);
  const groups = [
    { label: "MEMBRE", lines: fitted.lines, size: fitted.size, lineHeight: 1.2 },
    { label: "N° DE MEMBRE", lines: [code], size: 7, lineHeight: 1.25 },
    { label: "MEMBRE DEPUIS LE", lines: [since], size: 7, lineHeight: 1.25 },
  ];
  const labelSize = 4.6;
  const labelLine = labelSize * 1.25;
  const groupHeight = (g) => (labelLine + g.lines.length * g.size * g.lineHeight) / MM + 0.2;
  const total = groups.reduce((sum, g) => sum + groupHeight(g), 0) + (groups.length - 1) * 1;
  let top = middle - total / 2;
  for (const g of groups) {
    ops.push(
      text(g.label, {
        font: "F2",
        size: labelSize,
        rgb: MUTED,
        left,
        baseline: baselineIn(top, labelSize, labelLine),
        spacing: 0.08 * labelSize,
      })
    );
    top += labelLine / MM + 0.2;
    for (const line of g.lines) {
      const lineHeight = g.size * g.lineHeight;
      ops.push(text(line, { font: "F2", size: g.size, rgb: NAVY, left, baseline: baselineIn(top, g.size, lineHeight) }));
      top += lineHeight / MM;
    }
    top += 1;
  }

  // Bas de la carte.
  const footSize = 4.8;
  ops.push(
    text("Association Congolaise de la Côte d’Azur · Nice", {
      font: "F1",
      size: footSize,
      rgb: WHITE,
      left: PAD,
      baseline: (footTop + CARD_H) / 2 + (0.718 * footSize) / 2 / MM,
      spacing: 0.03 * footSize,
    })
  );
  return ops.join("\n");
}

/* ---------- Fichier PDF ---------- */

const ascii = (value) => new TextEncoder().encode(value);

function base64ToBytes(value) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

let logoBytes;

async function deflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// Titre du document en UTF-16 (accents compris).
function pdfTitle(value) {
  let out = "<FEFF";
  for (const char of value) {
    const cp = char.codePointAt(0);
    if (cp > 0xffff) continue;
    out += cp.toString(16).padStart(4, "0").toUpperCase();
  }
  return out + ">";
}

// { name, code, since, qrText, photo (octets JPEG ou null) } → octets du PDF.
export async function cardPdf({ name, code, since, qrText, photo = null }) {
  const photoInfo = photo ? jpegInfo(photo) : null;
  const content = await deflate(
    ascii(contentStream({ name, code, since, qrText, photo: photoInfo }))
  );
  logoBytes ||= base64ToBytes(LOGO.data);

  const W = num(CARD_W * MM);
  const H = num(CARD_H * MM);
  const objects = [
    { dict: "<< /Type /Catalog /Pages 2 0 R >>" },
    { dict: "<< /Type /Pages /Kids [3 0 R] /Count 1 >>" },
    {
      dict:
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] ` +
        "/Resources << /Font << /F1 4 0 R /F2 5 0 R >> " +
        `/XObject << /Logo 6 0 R${photoInfo ? " /Photo 9 0 R" : ""} >> >> /Contents 7 0 R >>`,
    },
    { dict: "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>" },
    { dict: "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>" },
    {
      dict:
        `<< /Type /XObject /Subtype /Image /Width ${LOGO.width} /Height ${LOGO.height} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${logoBytes.length} >>`,
      stream: logoBytes,
    },
    { dict: `<< /Filter /FlateDecode /Length ${content.length} >>`, stream: content },
    { dict: `<< /Title ${pdfTitle(`Carte de membre ${code}`)} /Author (ACCA) >>` },
  ];
  if (photoInfo) {
    objects.push({
      dict:
        `<< /Type /XObject /Subtype /Image /Width ${photoInfo.width} /Height ${photoInfo.height} ` +
        `/ColorSpace /${photoInfo.components === 1 ? "DeviceGray" : "DeviceRGB"} /BitsPerComponent 8 ` +
        `/Filter /DCTDecode /Length ${photo.length} >>`,
      stream: photo,
    });
  }

  const chunks = [ascii("%PDF-1.4\n"), new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])];
  let length = chunks.reduce((sum, c) => sum + c.length, 0);
  const push = (bytes) => {
    chunks.push(bytes);
    length += bytes.length;
  };
  const offsets = [];
  objects.forEach((object, i) => {
    offsets.push(length);
    push(ascii(`${i + 1} 0 obj\n${object.dict}\n`));
    if (object.stream) {
      push(ascii("stream\n"));
      push(object.stream);
      push(ascii("\nendstream\n"));
    }
    push(ascii("endobj\n"));
  });
  const xref = length;
  push(
    ascii(
      `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` +
        offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("") +
        `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 8 0 R >>\nstartxref\n${xref}\n%%EOF\n`
    )
  );

  const out = new Uint8Array(length);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

export function cardPdfName(code) {
  return `carte-de-membre-${code}.pdf`;
}

export function toBase64(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}
