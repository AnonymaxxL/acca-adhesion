import assert from "node:assert/strict";
import test from "node:test";
import { inflateSync } from "node:zlib";
import { cardPdf, fitName, jpegInfo, textWidth, winAnsi } from "../src/carte-pdf.js";
import { resendCard } from "../src/cartes.js";

const QR = "https://acca.example/carte/" + "j".repeat(43);

// En-tête JPEG minimal : 450 × 600, 3 couleurs.
const JPEG = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00,
  0xff, 0xc0, 0x00, 0x11, 0x08, 0x02, 0x58, 0x01, 0xc2, 0x03, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1,
  0xff, 0xd9,
]);

const latin1 = (bytes) => new TextDecoder("latin1").decode(bytes);

// Vérifie la table des objets : chaque position pointe bien sur « n 0 obj ».
function checkStructure(bytes) {
  const pdf = latin1(bytes);
  assert.match(pdf, /^%PDF-1\.4\n/);
  assert.match(pdf, /%%EOF\n$/);
  const start = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(pdf)[1]);
  assert.equal(pdf.slice(start, start + 4), "xref");
  const [, count] = /^xref\n0 (\d+)\n/.exec(pdf.slice(start));
  const entries = pdf.slice(start).split("\n").slice(3, 2 + Number(count));
  entries.forEach((entry, i) => {
    const offset = Number(entry.slice(0, 10));
    assert.equal(pdf.slice(offset, offset + `${i + 1} 0 obj`.length), `${i + 1} 0 obj`);
  });
  return pdf;
}

function contentOf(bytes) {
  const pdf = latin1(bytes);
  const m = /7 0 obj\n<< \/Filter \/FlateDecode \/Length (\d+) >>\nstream\n/.exec(pdf);
  const from = m.index + m[0].length;
  return latin1(inflateSync(bytes.subarray(from, from + Number(m[1]))));
}

const hexOf = (text) => "<" + winAnsi(text).map((b) => b.toString(16).padStart(2, "0")).join("") + ">";

test("PDF au format carte bancaire, lisible, sans photo", async () => {
  const bytes = await cardPdf({ name: "Aïcha TESTEUSE", code: "ACCA-0001", since: "26/12/2026", qrText: QR });
  const pdf = checkStructure(bytes);
  assert.match(pdf, /\/MediaBox \[0 0 242\.65 153\.07\]/);
  assert.match(pdf, /\/BaseFont \/Helvetica-Bold \/Encoding \/WinAnsiEncoding/);
  assert.doesNotMatch(pdf, /\/Photo/);
  const content = contentOf(bytes);
  for (const text of ["Aïcha TESTEUSE", "ACCA-0001", "26/12/2026", "CARTE DE MEMBRE", "Association Congolaise de la Côte d’Azur · Nice"]) {
    assert.ok(content.includes(hexOf(text)), text);
  }
  assert.match(content, /\/Logo Do/);
});

test("PDF avec photo : JPEG repris tel quel", async () => {
  const bytes = await cardPdf({ name: "Grâce MABIALA-NKOUNKOU", code: "ACCA-0002", since: "29/12/2026", qrText: QR, photo: JPEG });
  const pdf = checkStructure(bytes);
  assert.match(pdf, /\/XObject << \/Logo 6 0 R \/Photo 9 0 R >>/);
  assert.match(pdf, /\/Width 450 \/Height 600 \/ColorSpace \/DeviceRGB \/BitsPerComponent 8 \/Filter \/DCTDecode/);
  assert.match(contentOf(bytes), /\/Photo Do/);
});

test("JPEG : dimensions lues, sinon rien", () => {
  assert.deepEqual(jpegInfo(JPEG), { width: 450, height: 600, components: 3 });
  assert.equal(jpegInfo(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), null);
  assert.equal(jpegInfo(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4])), null);
});

test("texte : accents gardés, lettres hors police simplifiées", () => {
  assert.deepEqual(winAnsi("Éé’œ€"), [0xc9, 0xe9, 0x92, 0x9c, 0x80]);
  assert.deepEqual(winAnsi("Łukasz"), [0x3f, ...winAnsi("ukasz")]);
  assert.deepEqual(winAnsi("Ğ"), winAnsi("G"));
  assert.deepEqual(winAnsi("中"), [0x3f]);
  assert.equal(textWidth("A", "F2", 10), 7.22);
});

test("nom : une ligne s'il tient, sinon coupé entre prénom et nom, sinon réduit", () => {
  assert.deepEqual(fitName("Aïcha TESTEUSE", 108), { size: 8.5, lines: ["Aïcha TESTEUSE"] });
  assert.deepEqual(fitName("Grâce MABIALA-NKOUNKOU", 108), { size: 8.5, lines: ["Grâce", "MABIALA-NKOUNKOU"] });
  const long = fitName("Marie-Françoise Évangéline Ngoma-Bakala MPANDZOU-LOUBAKI-KOUMBA", 108);
  assert.ok(long.lines.length <= 3);
  assert.ok(long.lines.every((line) => textWidth(line, "F2", long.size) <= 108));
  const extreme = fitName("A".repeat(100) + " " + "B".repeat(100), 108);
  assert.equal(extreme.lines.length, 3);
  assert.match(extreme.lines[2], /…$/);
  assert.ok(extreme.lines.every((line) => textWidth(line, "F2", extreme.size) <= 108));
});

test("e-mail de la carte : le PDF part en pièce jointe", async () => {
  const demande = { id: 5, prenom: "Aïcha", nom: "Testeuse", email: "aicha@example.com", statut: "Accepté" };
  const carte = { numero: 3, demande_id: 5, jeton: "j".repeat(43), cle_photo: "k".repeat(43), cotisation_le: "2026-12-26T10:00:00.000Z", active: 1 };
  const updates = [];
  const DB = {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async first() {
              if (sql.startsWith("SELECT * FROM demandes")) return demande;
              if (sql.startsWith("SELECT * FROM cartes")) return carte;
              if (sql.startsWith("SELECT image FROM photos")) return null;
              throw new Error("requête inattendue : " + sql);
            },
            async run() {
              updates.push([sql, args]);
            },
          };
        },
      };
    },
  };
  const sent = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    sent.push({ url, body: JSON.parse(init.body) });
    return new Response("{}", { status: 201 });
  };
  try {
    const env = { DB, BREVO_API_KEY: "test", ACCA_EMAIL: "contact.acca01@gmail.com", MAIL_FROM_NAME: "ACCA" };
    assert.equal(await resendCard(env, 5, "https://acca.example"), null);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(sent.length, 1);
  const [attachment] = sent[0].body.attachment;
  assert.equal(attachment.name, "carte-de-membre-ACCA-0003.pdf");
  const bytes = Uint8Array.from(Buffer.from(attachment.content, "base64"));
  checkStructure(bytes);
  assert.ok(contentOf(bytes).includes(hexOf("Aïcha TESTEUSE")));
  assert.match(sent[0].body.textContent, /en pièce jointe/);
  assert.ok(sent[0].body.textContent.includes("https://acca.example/carte/" + "j".repeat(43) + "#cle=" + "k".repeat(43)));
  assert.ok(updates.some(([sql, args]) => sql.startsWith("UPDATE cartes SET envoi") && /^Envoyé le/.test(args[0])));
});
