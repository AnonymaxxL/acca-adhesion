import assert from "node:assert/strict";
import test from "node:test";
import { CARD_PATH, cardCode, cardForAdmin, cardUrl, isCardValid, qrSvg } from "../src/cartes.js";
import { toCsv } from "../src/csv.js";
import { cardEmail, memberName } from "../src/emails.js";

const env = {
  ACCA_EMAIL: "contact.acca01@gmail.com",
  MAIL_FROM_NAME: "ACCA",
  MAIL_SIGNATURE: "Le secrétariat de l'ACCA",
};

test("numéro de membre lisible", () => {
  assert.equal(cardCode(1), "ACCA-0001");
  assert.equal(cardCode(42), "ACCA-0042");
  assert.equal(cardCode(12345), "ACCA-12345");
});

test("adresse de la carte reconnue, et seulement elle", () => {
  const jeton = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcd";
  assert.equal(CARD_PATH.exec(new URL(cardUrl("https://x.dev", jeton)).pathname)[1], jeton);
  assert.equal(CARD_PATH.exec("/carte/court"), null);
  assert.equal(CARD_PATH.exec("/carte/" + jeton + "/autre"), null);
  assert.equal(CARD_PATH.exec("/carte/<script>alert(1)</script>xxxxxxxx"), null);
});

test("QR code en SVG, sans style en ligne", () => {
  const svg = qrSvg("https://acca-adhesion.acca-adhesion.workers.dev/carte/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcd");
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 (\d+) \1"/);
  assert.match(svg, /<path fill="#17323a" d="(M\d+ \d+h1v1h-1z)+"\/>/);
  assert.doesNotMatch(svg, /style=/);
});

test("validité : demande acceptée et carte active", () => {
  assert.equal(isCardValid({ active: 1 }, { statut: "Accepté" }), true);
  assert.equal(isCardValid({ active: 0 }, { statut: "Accepté" }), false);
  assert.equal(isCardValid({ active: 1 }, { statut: "En attente" }), false);
  assert.equal(isCardValid(null, { statut: "Accepté" }), false);
});

test("ce que l'admin voit de la carte", () => {
  assert.equal(cardForAdmin(null, "https://x.dev"), null);
  const c = cardForAdmin(
    { numero: 7, jeton: "j".repeat(43), cotisation_le: "2026-12-26T10:00:00.000Z", confirmee_par: "Roland", envoi: "Envoyé le …", active: 1, desactivee_le: null },
    "https://x.dev"
  );
  assert.equal(c.code, "ACCA-0007");
  assert.equal(c.lien, "https://x.dev/carte/" + "j".repeat(43));
  assert.equal(c.active, true);
});

test("e-mail de la carte : pièce jointe annoncée, bouton photo, HTML échappé", () => {
  const demande = { prenom: "Aïcha <b>", nom: "Testeuse" };
  assert.equal(memberName({ prenom: "Aïcha", nom: "Testeuse" }), "Aïcha TESTEUSE");
  const mail = cardEmail(demande, { lien: "https://x.dev/carte/abc#cle=k", photo: false }, env);
  assert.equal(mail.subject, "ACCA — Votre carte de membre");
  assert.equal(mail.tag, "carte");
  assert.match(mail.text, /Votre carte de membre est en pièce jointe ci-dessous\./);
  assert.match(mail.text, /Ajouter ma photo :\nhttps:\/\/x\.dev\/carte\/abc#cle=k/);
  assert.match(mail.html, /href="https:\/\/x\.dev\/carte\/abc#cle=k"/);
  assert.match(mail.html, /Bonjour Aïcha &lt;b&gt;,/);
  assert.doesNotMatch(mail.html, /Aïcha <b>/);
  assert.match(cardEmail(demande, { lien: "https://x.dev/carte/abc", photo: true }, env).text, /Changer ma photo :/);
});

test("export Excel : colonnes de la carte", () => {
  const base = { cree_le: "2026-12-26T10:00:00.000Z", prenom: "A", nom: "B", statut: "Accepté" };
  const csv = toCsv([
    { ...base, carte_numero: 3, carte_cotisation_le: "2026-12-26T11:00:00.000Z", carte_envoi: "Envoyé le 26/12/2026", carte_active: 1 },
    { ...base, carte_numero: 4, carte_cotisation_le: "2026-12-26T11:00:00.000Z", carte_envoi: "Envoyé", carte_active: 0 },
    { ...base },
  ]);
  const [head, first, second, third] = csv.replace(/^\uFEFF/, "").trim().split(/\r?\n/);
  assert.match(head, /;N° de membre;Cotisation reçue le;Carte envoyée;Carte$/);
  assert.match(first, /;ACCA-0003;[^;]+;Envoyé le 26\/12\/2026;Active$/);
  assert.match(second, /;ACCA-0004;[^;]+;Envoyé;Désactivée$/);
  assert.match(third, /;;;;$/);
});
