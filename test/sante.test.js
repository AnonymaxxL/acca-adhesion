import assert from "node:assert/strict";
import test from "node:test";
import { confirmationEmail, sendEmail } from "../src/emails.js";
import { brevoAlert, brevoProblem, checkBrevo } from "../src/sante.js";

// Base minimale : la table etat_services, une seule ligne possible ('brevo').
function fakeDb() {
  let row = null;
  return {
    get row() {
      return row;
    },
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async run() {
              if (sql.startsWith("INSERT INTO etat_services")) {
                row = { ok: args[0], message: args[1], verifie_le: args[2] };
              } else if (sql.startsWith("UPDATE etat_services") && row && row.ok === 0) {
                row = { ok: 1, message: "", verifie_le: args[0] };
              }
            },
          };
        },
        async first() {
          return row;
        },
      };
    },
  };
}

const base = {
  ACCA_EMAIL: "contact.acca01@gmail.com",
  MAIL_FROM_NAME: "ACCA",
  MAIL_SIGNATURE: "Le secrétariat de l'ACCA",
  BREVO_API_KEY: "cle",
};

async function withFetch(handler, fn) {
  const original = globalThis.fetch;
  const originalError = console.error;
  globalThis.fetch = handler;
  console.error = () => {};
  try {
    return await fn();
  } finally {
    globalThis.fetch = original;
    console.error = originalError;
  }
}

test("messages clairs selon le refus de Brevo", () => {
  assert.match(
    brevoProblem(401, '{"message":"We have detected you are using an unrecognised IP address 1.2.3.4"}'),
    /Settings > Security/
  );
  assert.match(brevoProblem(401, '{"message":"Key not found"}'), /supprimée ou a expiré/);
  assert.match(brevoProblem(403, '{"message":"permission denied"}'), /Transactional email : All.*permission denied/);
});

test("sans clé : mode test, Brevo n'est pas appelé", async () => {
  let called = false;
  await withFetch(
    async () => {
      called = true;
    },
    async () => {
      const env = { ...base, BREVO_API_KEY: "", DB: fakeDb() };
      assert.deepEqual(await checkBrevo(env), { ok: true, modeTest: true });
      assert.equal(await brevoAlert(env), null);
    }
  );
  assert.equal(called, false);
});

test("clé acceptée : pas d'alerte, lecture seule avec la clé", async () => {
  let call;
  const env = { ...base, DB: fakeDb() };
  await withFetch(
    async (url, init) => {
      call = { url, init };
      return new Response("{}", { status: 200 });
    },
    async () => {
      assert.equal((await checkBrevo(env)).ok, true);
    }
  );
  assert.match(call.url, /^https:\/\/api\.brevo\.com\/v3\/smtp\/statistics\//);
  assert.equal(call.init.method, undefined);
  assert.equal(call.init.headers["api-key"], "cle");
  assert.equal(env.DB.row.ok, 1);
  assert.equal(await brevoAlert(env), null);
});

test("clé refusée : alerte, puis elle disparaît au premier envoi réussi", async () => {
  const env = { ...base, DB: fakeDb() };
  await withFetch(
    async () => new Response('{"message":"Key not found","code":"unauthorized"}', { status: 401 }),
    async () => {
      const result = await checkBrevo(env);
      assert.equal(result.ok, false);
    }
  );
  const alert = await brevoAlert(env);
  assert.match(alert.message, /supprimée ou a expiré/);
  assert.ok(alert.verifieLe);

  await withFetch(
    async () => new Response('{"messageId":"1"}', { status: 201 }),
    () => sendEmail(env, "x@exemple.fr", confirmationEmail({ prenom: "A" }, env))
  );
  assert.equal(await brevoAlert(env), null);
});

test("envoi bloqué pour IP inconnue : alerte tout de suite", async () => {
  const env = { ...base, DB: fakeDb() };
  await withFetch(
    async () =>
      new Response('{"message":"We have detected you are using an unrecognised IP address 1.2.3.4","code":"unauthorized"}', {
        status: 401,
      }),
    () => assert.rejects(sendEmail(env, "x@exemple.fr", confirmationEmail({ prenom: "A" }, env)), /Brevo a répondu 401/)
  );
  assert.match((await brevoAlert(env)).message, /adresses IP inconnues/);
});

test("adresse du candidat refusée (400) : pas d'alerte générale", async () => {
  const env = { ...base, DB: fakeDb() };
  await withFetch(
    async () => new Response('{"message":"email is not valid"}', { status: 400 }),
    () => assert.rejects(sendEmail(env, "x@exemple.fr", confirmationEmail({ prenom: "A" }, env)))
  );
  assert.equal(await brevoAlert(env), null);
});

test("panne passagère de Brevo : rien n'est enregistré, l'état d'avant reste", async () => {
  const env = { ...base, DB: fakeDb() };
  await withFetch(
    async () => new Response("{}", { status: 200 }),
    () => checkBrevo(env)
  );
  await withFetch(
    async () => new Response("oops", { status: 503 }),
    async () => {
      const result = await checkBrevo(env);
      assert.equal(result.ok, null);
      assert.match(result.message, /503/);
    }
  );
  await withFetch(
    async () => {
      throw new TypeError("fetch failed");
    },
    async () => assert.equal((await checkBrevo(env)).ok, null)
  );
  assert.equal(env.DB.row.ok, 1);
  assert.equal(await brevoAlert(env), null);
});
