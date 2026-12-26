import assert from "node:assert/strict";
import { pbkdf2Sync, randomBytes } from "node:crypto";
import test from "node:test";
import { hashPassword, passwordProblem, verifyPassword } from "../src/auth.js";
import { csvCell, toCsv } from "../src/csv.js";
import {
  acceptanceEmail,
  confirmationEmail,
  invitationEmail,
  isSent,
  refusalEmail,
  renderEmail,
  resetEmail,
  secretariatEmail,
  sendEmail,
} from "../src/emails.js";

const env = {
  ACCA_EMAIL: "contact.acca01@gmail.com",
  MAIL_FROM_NAME: "ACCA",
  MAIL_SIGNATURE: "Le secrétariat de l'ACCA",
  HELLOASSO_URL: "https://www.helloasso.com/associations/acca/adhesions/bulletin",
};

function quiet(fn) {
  const original = console.log;
  console.log = () => {};
  return Promise.resolve(fn()).finally(() => (console.log = original));
}

test("l'accusé de réception reprend le texte d'origine, la signature et l'adresse unique", () => {
  const mail = confirmationEmail({ prenom: "Aïcha" }, env);
  assert.match(mail.subject, /Confirmation de réception/);
  assert.match(mail.text, /^Bonjour Aïcha,/);
  assert.match(mail.text, /72 heures/);
  assert.match(mail.text, /ajoutez l’adresse contact\.acca01@gmail\.com à vos contacts/);
  assert.match(mail.text, /Le secrétariat de l'ACCA\nAssociation Congolaise de la Côte d’Azur \(ACCA\)\ncontact\.acca01@gmail\.com$/);
  assert.match(mail.html, /^<!DOCTYPE html>/);
});

test("l'e-mail d'acceptation a un bouton vers HelloAsso", () => {
  const mail = acceptanceEmail({ prenom: "A" }, env);
  assert.ok(mail.text.includes(env.HELLOASSO_URL));
  assert.ok(mail.html.includes(`<a href="${env.HELLOASSO_URL}"`));
  assert.match(mail.html, /Régler ma cotisation/);
});

test("l'e-mail d'acceptation guide le paiement HelloAsso, contribution comprise", () => {
  const mail = acceptanceEmail({ prenom: "A" }, env);
  // Version texte : 5 étapes numérotées, sans les ** de mise en forme.
  for (const n of [1, 2, 3, 4, 5]) assert.match(mail.text, new RegExp(`^${n}\\. `, "m"));
  assert.doesNotMatch(mail.text, /\*\*/);
  // Les espaces insécables (guillemets, euros) sont ramenés à des espaces pour les vérifications.
  const t = mail.text.replace(/\u00a0/g, " ");
  assert.match(t, /« Cotisation mensuelle » \(5 € par mois\) ou « Adhésion Annuelle » \(60 € en une fois\)/);
  assert.match(t, /Pour la retirer : « Modifier », puis « Autre montant », et tapez 0\./);
  assert.match(t, /Le « Total » doit alors être de 60 €/);
  assert.match(t, /En mensuel, le panier affiche 60 € : c’est le total de l’année/);
  assert.match(mail.text, /«\u00a0Sélectionner\u00a0»/);
  // Le guide vient avant le bouton de paiement.
  assert.ok(mail.text.indexOf("4. Important") < mail.text.indexOf("Régler ma cotisation :"));
  // Version HTML : libellés en gras, étape importante encadrée.
  assert.match(mail.html, /<strong style="color:#17323a;">«\u00a0Autre montant\u00a0»<\/strong>/);
  assert.match(mail.html, /⚠ Important : la contribution à HelloAsso/);
  assert.match(mail.html, /border:2px solid #d3ad58/);
  assert.ok(mail.html.indexOf("Important : la contribution") < mail.html.indexOf(">Régler ma cotisation<"));
});

test("l'e-mail de refus contient le motif", () => {
  assert.match(refusalEmail({ prenom: "A", motif_refus: "Dossier incomplet" }, env).text, /Motif : Dossier incomplet/);
});

test("le secrétariat reçoit le nom, l'e-mail, la ville et le lien de l'espace admin", () => {
  const mail = secretariatEmail({ prenom: "A", nom: "B", email: "a@b.fr", ville: "Nice" }, "https://site/admin/", env);
  assert.match(mail.subject, /A B/);
  assert.match(mail.text, /Ville : Nice/);
  assert.match(mail.text, /https:\/\/site\/admin\//);
});

test("les e-mails d'invitation et de mot de passe contiennent le lien", () => {
  const lien = "https://site/admin/#jeton=abc";
  assert.ok(invitationEmail({ nom: "N", invitePar: "P", lien }, env).text.includes(lien));
  assert.ok(resetEmail({ nom: "N", lien }, env).html.includes(`href="${lien}"`));
});

test("la version HTML neutralise le texte saisi par le candidat", () => {
  const { html } = renderEmail(env, {
    greeting: "Bonjour <script>alert(1)</script>,",
    paragraphs: ["Motif : <b>gras</b> & co"],
    cta: { label: "Lien", url: "https://exemple.fr/a?b=1&c=2" },
  });
  assert.ok(!html.includes("<script>"));
  assert.ok(html.includes("&lt;script&gt;"));
  assert.ok(html.includes("&lt;b&gt;gras&lt;/b&gt; &amp; co"));
  assert.ok(html.includes('href="https://exemple.fr/a?b=1&amp;c=2"'));
});

test("sans clé Brevo, rien ne part (mode test)", async () => {
  await quiet(async () =>
    assert.equal(await sendEmail(env, "x@exemple.fr", confirmationEmail({ prenom: "A" }, env)), "test")
  );
});

test("avec une clé, l'e-mail part par l'API Brevo depuis l'adresse unique, réponses comprises", async () => {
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
    assert.deepEqual(body.sender, { name: "ACCA", email: "contact.acca01@gmail.com" });
    assert.deepEqual(body.replyTo, { email: "contact.acca01@gmail.com" });
    assert.ok(body.textContent && body.htmlContent);
    assert.deepEqual(body.tags, ["acca-confirmation"]);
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

test("un compte invité (mot de passe vide) ne peut pas se connecter", async () => {
  assert.equal(await verifyPassword("", ""), false);
  assert.equal(await verifyPassword("x", "texte-en-clair"), false);
  assert.equal(await verifyPassword("x", "pbkdf2$999999999$AA==$AA=="), false);
});

test("un mot de passe trop court est refusé", () => {
  assert.match(passwordProblem("court"), /10 caractères/);
  assert.equal(passwordProblem("assez-long-1"), "");
});
