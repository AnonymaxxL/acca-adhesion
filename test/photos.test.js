import assert from "node:assert/strict";
import test from "node:test";
import { PHOTO_PATH, cardForAdmin, cardPage, cardPhoto, ownerUrl } from "../src/cartes.js";
import { cardEmail } from "../src/emails.js";

const ORIGIN = "https://acca.example";
const JETON = "j".repeat(43);
const CLE = "k".repeat(43);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);

// Base minimale : une carte, sa demande, et la table photos.
function fakeDb({ withPhoto = false } = {}) {
  const photos = new Map(withPhoto ? [[1, { image: JPEG.buffer, maj_le: "2026-12-29T10:00:00.000Z" }]] : []);
  const carte = { numero: 1, jeton: JETON, cle_photo: CLE, cotisation_le: "2026-12-26T10:00:00.000Z", active: 1 };
  return {
    photos,
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async first() {
              if (sql.includes("FROM cartes WHERE jeton")) return args[0] === JETON ? carte : null;
              if (sql.includes("FROM photos WHERE")) return photos.get(args[0]) || null;
              if (sql.includes("FROM cartes c JOIN demandes")) {
                if (args[0] !== JETON) return null;
                const p = photos.get(1);
                return { ...carte, prenom: "Aïcha", nom: "Testeuse", statut: "Accepté", photo_le: p ? p.maj_le : null };
              }
              throw new Error("requête inattendue : " + sql);
            },
            async run() {
              if (sql.startsWith("DELETE FROM photos")) photos.delete(args[0]);
              else if (sql.startsWith("INSERT INTO photos")) photos.set(args[0], { image: args[1], maj_le: args[2] });
              else throw new Error("requête inattendue : " + sql);
            },
          };
        },
      };
    },
  };
}

function request(method, { cle = CLE, origin = ORIGIN, body, type = "image/jpeg" } = {}) {
  const headers = {};
  if (cle !== null) headers["X-Cle-Photo"] = cle;
  if (origin) headers.Origin = origin;
  if (body) headers["Content-Type"] = type;
  return new Request(`${ORIGIN}/carte/${JETON}/photo`, { method, headers, body });
}

test("le lien de l'adhérent porte la clé ; le QR code, non", async () => {
  const carte = { jeton: JETON, cle_photo: CLE };
  assert.equal(ownerUrl(ORIGIN, carte), `${ORIGIN}/carte/${JETON}#cle=${CLE}`);
  assert.equal(cardForAdmin({ ...carte, numero: 1, active: 1 }, ORIGIN).lien, `${ORIGIN}/carte/${JETON}#cle=${CLE}`);

  const html = await (await cardPage({ DB: fakeDb() }, JETON, ORIGIN)).text();
  assert.ok(!html.includes(CLE), "la clé ne doit jamais être dans la page");
  assert.equal(PHOTO_PATH.exec(`/carte/${JETON}/photo`)[1], JETON);
});

test("page de la carte : logo, et bouton photo caché tant qu'il n'y a pas de clé", async () => {
  let html = await (await cardPage({ DB: fakeDb() }, JETON, ORIGIN)).text();
  assert.match(html, /<img class="member-card-logo" src="\/logo-acca-compact\.png" alt="ACCA">/);
  assert.match(html, /<button type="button" class="member-card-photo member-card-photo-add" id="photoAdd" hidden>/);
  assert.doesNotMatch(html, /<img class="member-card-photo"/);

  html = await (await cardPage({ DB: fakeDb({ withPhoto: true }) }, JETON, ORIGIN)).text();
  assert.match(html, new RegExp(`<img class="member-card-photo" src="/carte/${JETON}/photo\\?v=`));
  assert.doesNotMatch(html, /id="photoAdd"/);
});

test("ajouter, afficher puis retirer la photo avec la clé", async () => {
  const env = { DB: fakeDb() };
  let res = await cardPhoto(request("GET", { cle: null }), env, JETON);
  assert.equal(res.status, 404);

  res = await cardPhoto(request("POST", { body: JPEG }), env, JETON, new Date("2026-12-29T12:00:00Z"));
  assert.equal(res.status, 200);
  assert.equal(env.DB.photos.get(1).maj_le, "2026-12-29T12:00:00.000Z");

  res = await cardPhoto(request("GET", { cle: null }), env, JETON);
  assert.equal(res.headers.get("content-type"), "image/jpeg");
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.deepEqual(new Uint8Array(await res.arrayBuffer()), JPEG);

  res = await cardPhoto(request("DELETE"), env, JETON);
  assert.equal(res.status, 200);
  assert.equal(env.DB.photos.size, 0);
});

test("sans la bonne clé, ou depuis un autre site, la photo ne change pas", async () => {
  const env = { DB: fakeDb({ withPhoto: true }) };
  for (const req of [
    request("POST", { cle: null, body: JPEG }),
    request("POST", { cle: "x".repeat(43), body: JPEG }),
    request("DELETE", { cle: CLE.slice(1) }),
    request("POST", { origin: "https://pirate.example", body: JPEG }),
  ]) {
    const res = await cardPhoto(req, env, JETON);
    assert.equal(res.status, 403);
  }
  assert.equal(env.DB.photos.size, 1);
});

test("seul un JPEG de taille raisonnable est accepté", async () => {
  const env = { DB: fakeDb() };
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
  let res = await cardPhoto(request("POST", { body: png }), env, JETON);
  assert.equal(res.status, 400);
  res = await cardPhoto(request("POST", { body: png, type: "image/png" }), env, JETON);
  assert.equal(res.status, 400);
  const big = new Uint8Array(500_000);
  big.set([0xff, 0xd8, 0xff]);
  res = await cardPhoto(request("POST", { body: big }), env, JETON);
  assert.equal(res.status, 400);
  assert.equal(env.DB.photos.size, 0);
});

test("carte inconnue : 404", async () => {
  const res = await cardPhoto(request("GET"), { DB: fakeDb() }, "z".repeat(43));
  assert.equal(res.status, 404);
});

test("e-mail de la carte : logo de l'ACCA, sans texte d'aide", () => {
  const mail = cardEmail(
    { prenom: "Aïcha", nom: "Testeuse" },
    { code: "ACCA-0001", lien: `${ORIGIN}/carte/${JETON}#cle=${CLE}`, depuis: "26/12/2026", logo: `${ORIGIN}/logo-acca-compact.png` },
    { ACCA_EMAIL: "contact.acca01@gmail.com", MAIL_FROM_NAME: "ACCA", MAIL_SIGNATURE: "Le secrétariat de l'ACCA" }
  );
  assert.match(mail.html, new RegExp(`<img src="${ORIGIN}/logo-acca-compact\\.png" width="86" height="44" alt="ACCA"`));
  assert.ok(mail.html.includes(`href="${ORIGIN}/carte/${JETON}#cle=${CLE}"`));
  assert.doesNotMatch(mail.text, /QR code|Gardez cet e-mail/);
});
