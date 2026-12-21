import assert from "node:assert/strict";
import { pbkdf2Sync, randomBytes } from "node:crypto";
import test from "node:test";
import { hashPassword, verifyPassword } from "../src/auth.js";
import { csvCell, toCsv } from "../src/csv.js";
import {
  acceptanceEmail,
  confirmationEmail,
  isSent,
  refusalEmail,
  sendEmail,
  textToHtml,
} from "../src/emails.js";

const env = {
  MAIL_FROM: "contact@exemple.fr",
  MAIL_FROM_NAME: "ACCA",
  MAIL_SIGNATURE: "Roland Agbolan",
  SECRETARY_EMAIL: "secretariat@exemple.fr",
  HELLOASSO_URL: "https://www.helloasso.com/associations/acca/adhesions/bulletin",
};

test("l'accusé de réception reprend le texte d'origine et la signature", () => {
  const mail = confirmationEmail({ prenom: "Aïcha" }, env);
  assert.match(mail.subject, /Confirmation de réception/);
  assert.match(mail.text, /^Bonjour Aïcha,/);
  assert.match(mail.text, /72 heures/);
  assert.match(mail.text, /Roland Agbolan\nAssociation Congolaise de la Côte d’Azur \(ACCA\)\nsecretariat@exemple\.fr$/);
});

test("l'e-mail d'acceptation contient le lien HelloAsso", () => {
  assert.ok(acceptanceEmail({ prenom: "A" }, env).text.includes(env.HELLOASSO_URL));
});

test("l'e-mail de refus contient le motif", () => {
  assert.match(refusalEmail({ prenom: "A", motif_refus: "Dossier incomplet" }, env).text, /Motif : Dossier incomplet/);
});

test("la version HTML neutralise le texte saisi et rend les liens cliquables", () => {
  const html = textToHtml("Bonjour <script>alert(1)</script>\nhttps://exemple.fr/a?b=1&c=2");
  assert.ok(!html.includes("<script>"));
  assert.ok(html.includes("&lt;script&gt;"));
  assert.ok(html.includes('<a href="https://exemple.fr/a?b=1&amp;c=2">'));
});

test("sans clé Brevo, rien ne part (mode test)", async () => {
  const original = console.log;
  console.log = () => {};
  try {
    assert.equal(await sendEmail(env, "x@exemple.fr", confirmationEmail({ prenom: "A" }, env)), "test");
  } finally {
    console.log = original;
  }
});

test("avec une clé, l'e-mail part par l'API Brevo avec la bonne adresse d'envoi", async () => {
  const original = globalThis.fetch;
  let call;
  globalThis.fetch = async (url, init) => {
    call = { url, init };
    return new Response('{"messageId":"1"}', { status: 201 });
  };
  try {
    const mode = await sendEmail({ ...env, BREVO_API_KEY: "cle" }, "x@exemple.fr", confirmationEmail({ prenom: "A" }, env));
    assert.equal(mode, "brevo");
    assert.equal(call.url, "https://api.brevo.com/v3/smtp/email");
    assert.equal(call.init.headers["api-key"], "cle");
    const body = JSON.parse(call.init.body);
    assert.deepEqual(body.sender, { name: "ACCA", email: "contact@exemple.fr" });
    assert.deepEqual(body.replyTo, { email: "secretariat@exemple.fr" });
    assert.ok(body.textContent && body.htmlContent);
  } finally {
    globalThis.fetch = original;
  }
});

test("une erreur Brevo est remontée", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response('{"message":"sender not valid"}', { status: 400 });
  try {
    await assert.rejects(
      sendEmail({ ...env, BREVO_API_KEY: "cle" }, "x@exemple.fr", confirmationEmail({ prenom: "A" }, env)),
      /Brevo a répondu 400/
    );
  } finally {
    globalThis.fetch = original;
  }
});

test("reconnaît les marqueurs d'envoi réussi", () => {
  assert.equal(isSent("Envoyé le 16/11/2026 10:00:00"), true);
  assert.equal(isSent("Simulé le 16/11/2026 10:00:00 (mode test, rien n’est parti)"), true);
  assert.equal(isSent("Échec : Brevo a répondu 401"), false);
});

test("le CSV protège Excel des formules et des séparateurs", () => {
  assert.equal(csvCell("=HYPERLINK(\"x\")"), "\"'=HYPERLINK(\"\"x\"\")\"");
  assert.equal(csvCell("a;b"), '"a;b"');
  assert.equal(csvCell("ligne 1\nligne 2"), '"ligne 1\nligne 2"');
  const csv = toCsv([{ prenom: "Aïcha", nom: "-Test", statuts_acceptes: 1, newsletter: 0, cree_le: "2026-11-16T10:00:00Z" }]);
  assert.ok(csv.startsWith("\uFEFFCréée le;Prénom;Nom"));
  assert.ok(csv.includes(";Aïcha;'-Test;"));
});

test("un mot de passe chiffré par le serveur se vérifie", async () => {
  const stored = await hashPassword("un mot de passe solide");
  assert.equal(await verifyPassword("un mot de passe solide", stored), true);
  assert.equal(await verifyPassword("mauvais", stored), false);
});

test("un mot de passe créé par scripts/creer-admin.mjs se vérifie sur le serveur", async () => {
  const salt = randomBytes(16);
  const hash = pbkdf2Sync("motdepasse-du-script", salt, 100000, 32, "sha256");
  const stored = `pbkdf2$100000$${salt.toString("base64")}$${hash.toString("base64")}`;
  assert.equal(await verifyPassword("motdepasse-du-script", stored), true);
});

test("un format de mot de passe inconnu est refusé", async () => {
  assert.equal(await verifyPassword("x", "texte-en-clair"), false);
  assert.equal(await verifyPassword("x", "pbkdf2$999999999$AA==$AA=="), false);
});
