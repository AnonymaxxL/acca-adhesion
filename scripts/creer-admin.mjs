// Crée un compte de l'espace admin, ou change son mot de passe s'il existe déjà.
//
//   npm run admin:creer -- --email president@exemple.fr --nom "Prénom Nom"
//   npm run admin:creer -- --email president@exemple.fr --nom "Prénom Nom" --en-ligne
//
// Sans --mot-de-passe, un mot de passe solide est créé et affiché une seule fois.
// Sans --en-ligne, le compte est créé dans la base locale (tests sur ton PC).

import { spawnSync } from "node:child_process";
import { pbkdf2Sync, randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const ITERATIONS = 100000; // même valeur que src/auth.js

const { values } = parseArgs({
  options: {
    email: { type: "string" },
    nom: { type: "string" },
    "mot-de-passe": { type: "string" },
    "en-ligne": { type: "boolean", default: false },
  },
});

const email = String(values.email || "").trim().toLowerCase();
const nom = String(values.nom || "").trim();
if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || !nom) {
  console.error('Usage : npm run admin:creer -- --email adresse@exemple.fr --nom "Prénom Nom" [--en-ligne]');
  process.exit(1);
}

const generated = !values["mot-de-passe"];
const password = values["mot-de-passe"] || randomBytes(12).toString("base64url");
if (password.length < 10) {
  console.error("Le mot de passe doit faire au moins 10 caractères.");
  process.exit(1);
}

const salt = randomBytes(16);
const hash = pbkdf2Sync(password, salt, ITERATIONS, 32, "sha256");
const stored = `pbkdf2$${ITERATIONS}$${salt.toString("base64")}$${hash.toString("base64")}`;

const sql = (text) => "'" + text.replace(/'/g, "''") + "'";
const command =
  "INSERT INTO admins (email, nom, mot_de_passe, cree_le) VALUES (" +
  [sql(email), sql(nom), sql(stored), sql(new Date().toISOString())].join(", ") +
  ") ON CONFLICT (email) DO UPDATE SET nom = excluded.nom, mot_de_passe = excluded.mot_de_passe;" +
  // Un mot de passe changé déconnecte les sessions ouvertes de ce compte.
  ` DELETE FROM sessions WHERE admin_id = (SELECT id FROM admins WHERE email = ${sql(email)});`;

const wrangler = fileURLToPath(new URL("../node_modules/wrangler/bin/wrangler.js", import.meta.url));
const target = values["en-ligne"] ? "--remote" : "--local";
const result = spawnSync(
  process.execPath,
  [wrangler, "d1", "execute", "acca-adhesion", target, "--command", command],
  { stdio: ["inherit", "pipe", "inherit"], encoding: "utf8" }
);
if (result.status !== 0) {
  console.error("La création du compte a échoué (voir le message ci-dessus).");
  process.exit(result.status || 1);
}

console.log(`\nCompte prêt (${values["en-ligne"] ? "en ligne" : "local"}) : ${nom} <${email}>`);
if (generated) {
  console.log(`Mot de passe : ${password}`);
  console.log("Note-le maintenant : il ne sera plus jamais affiché.");
}
