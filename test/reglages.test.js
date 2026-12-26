import assert from "node:assert/strict";
import test from "node:test";
import { acceptanceEmail } from "../src/emails.js";
import { cleanHelloassoUrl, getHelloassoSetting, helloassoUrl, saveHelloassoSetting } from "../src/reglages.js";

const ORG = "https://www.helloasso.com/associations/association-congolaise-de-la-cote-d-azur";
const DEFAULT = `${ORG}/adhesions/rejoignez-nous-pour-la-saison-2026-2027/widget`;
const NEXT = `${ORG}/adhesions/rejoignez-nous-pour-la-saison-2027-2028/widget`;

// Base minimale : la table reglages.
function fakeDb({ broken = false } = {}) {
  const rows = new Map();
  return {
    rows,
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async first() {
              if (broken) throw new Error("no such table: reglages");
              return rows.get(args[0]) || null;
            },
            async run() {
              const [cle, valeur, modifie_le, modifie_par] = args;
              rows.set(cle, { valeur, modifie_le, modifie_par });
            },
          };
        },
      };
    },
  };
}

function post(body) {
  return new Request("https://acca.example/api/admin/reglages/helloasso", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("le lien collé est remis au format /widget", () => {
  const campaign = `${ORG}/adhesions/rejoignez-nous-pour-la-saison-2027-2028`;
  assert.equal(cleanHelloassoUrl(campaign, DEFAULT).url, NEXT);
  assert.equal(cleanHelloassoUrl(`  ${campaign}/  `, DEFAULT).url, NEXT);
  assert.equal(cleanHelloassoUrl(NEXT, DEFAULT).url, NEXT);
  // Copié en plein parcours, avec des paramètres, ou sans « www » : même résultat.
  assert.equal(cleanHelloassoUrl(`${campaign}/widget/etapes/adherents?utm_source=x#haut`, DEFAULT).url, NEXT);
  assert.equal(cleanHelloassoUrl(campaign.replace("www.", ""), DEFAULT).url, NEXT);
});

test("les liens qui ne sont pas une campagne d'adhésion de l'ACCA sont refusés", () => {
  assert.match(cleanHelloassoUrl("", DEFAULT).error, /Collez le lien/);
  assert.match(cleanHelloassoUrl("helloasso", DEFAULT).error, /pas un lien valide/);
  assert.match(cleanHelloassoUrl(`http://www.helloasso.com/associations/x/adhesions/y`, DEFAULT).error, /page HelloAsso/);
  assert.match(cleanHelloassoUrl("https://helloasso.com.exemple.fr/associations/x/adhesions/y", DEFAULT).error, /page HelloAsso/);
  assert.match(cleanHelloassoUrl(ORG, DEFAULT).error, /campagne d'adhésion/);
  assert.match(cleanHelloassoUrl(`${ORG}/formulaires/1`, DEFAULT).error, /campagne d'adhésion/);
  assert.match(
    cleanHelloassoUrl("https://www.helloasso.com/associations/autre-asso/adhesions/saison", DEFAULT).error,
    /autre association.*association-congolaise-de-la-cote-d-azur/
  );
});

test("sans réglage en base, le lien de wrangler.toml est utilisé", async () => {
  const env = { DB: fakeDb(), HELLOASSO_URL: DEFAULT };
  assert.equal(await helloassoUrl(env), DEFAULT);
  const data = await (await getHelloassoSetting(env)).json();
  assert.equal(data.lien, DEFAULT);
  assert.equal(data.parDefaut, true);
});

test("une base sans la table reglages ne bloque pas l'e-mail d'acceptation", async () => {
  const originalError = console.error;
  console.error = () => {};
  try {
    assert.equal(await helloassoUrl({ DB: fakeDb({ broken: true }), HELLOASSO_URL: DEFAULT }), DEFAULT);
  } finally {
    console.error = originalError;
  }
});

test("un admin enregistre le lien de la nouvelle saison", async () => {
  const env = { DB: fakeDb(), HELLOASSO_URL: DEFAULT };
  const admin = { nom: "Président ACCA", email: "president@example.com" };
  const now = new Date("2027-09-01T08:00:00Z");

  const response = await saveHelloassoSetting(post({ lien: `${ORG}/adhesions/rejoignez-nous-pour-la-saison-2027-2028` }), env, admin, now);
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.lien, NEXT);
  assert.equal(data.parDefaut, false);
  assert.equal(data.modifiePar, "Président ACCA");
  assert.equal(data.modifieLe, now.toISOString());
  assert.equal(await helloassoUrl(env), NEXT);

  // L'e-mail d'acceptation reprend le lien donné.
  const mail = acceptanceEmail({ prenom: "A" }, { ACCA_EMAIL: "contact.acca01@gmail.com", HELLOASSO_URL: DEFAULT }, NEXT);
  assert.ok(mail.html.includes(`<a href="${NEXT}"`));
  assert.ok(!mail.text.includes(DEFAULT));
});

test("un lien refusé n'est pas enregistré", async () => {
  const env = { DB: fakeDb(), HELLOASSO_URL: DEFAULT };
  const response = await saveHelloassoSetting(post({ lien: "https://exemple.fr/payer" }), env, { nom: "A" });
  assert.equal(response.status, 400);
  assert.match((await response.json()).message, /page HelloAsso/);
  assert.equal(env.DB.rows.size, 0);
  assert.equal(await helloassoUrl(env), DEFAULT);
});
