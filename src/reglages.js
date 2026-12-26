// Réglages modifiables depuis l'espace admin : pour l'instant, le lien de paiement HelloAsso.
// La campagne d'adhésion HelloAsso change d'adresse à chaque saison ; le président peut
// coller la nouvelle adresse lui-même. Sans réglage en base, on garde HELLOASSO_URL.

import { fail, json, readJson } from "./http.js";

const HELLOASSO_KEY = "helloasso_url";
const CAMPAIGN_PATH = /^\/associations\/([^/]+)\/adhesions\/([^/]+)/;

// Association HelloAsso d'un lien (« association-congolaise-de-la-cote-d-azur »), ou "".
function associationOf(link) {
  try {
    const match = /^\/associations\/([^/]+)/.exec(new URL(link).pathname);
    return match ? match[1] : "";
  } catch {
    return "";
  }
}

// Vérifie un lien collé par un admin et le met au bon format :
// https://www.helloasso.com/associations/<association>/adhesions/<campagne>/widget
// (la version « /widget » ouvre directement le choix de la formule).
// Renvoie { url } ou { error }.
export function cleanHelloassoUrl(value, defaultUrl = "") {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) return { error: "Collez le lien de la campagne d'adhésion HelloAsso." };
  if (text.length > 500) return { error: "Ce lien est trop long." };

  let url;
  try {
    url = new URL(text);
  } catch {
    return { error: "Ce n'est pas un lien valide. Copiez-le depuis la barre d'adresse de la page HelloAsso." };
  }
  if (url.protocol !== "https:" || (url.hostname !== "www.helloasso.com" && url.hostname !== "helloasso.com")) {
    return { error: "Le lien doit être une page HelloAsso (il commence par https://www.helloasso.com/)." };
  }

  const match = CAMPAIGN_PATH.exec(url.pathname);
  if (!match) {
    return {
      error:
        "Ce lien n'est pas celui d'une campagne d'adhésion. Ouvrez la campagne de la saison sur HelloAsso : son adresse contient « /adhesions/ ».",
    };
  }

  const [, association, campaign] = match;
  const expected = associationOf(defaultUrl);
  if (expected && association !== expected) {
    return { error: `Ce lien est celui d'une autre association. Le lien de l'ACCA contient « ${expected} ».` };
  }

  return { url: `https://www.helloasso.com/associations/${association}/adhesions/${campaign}/widget` };
}

async function readSetting(env) {
  return env.DB.prepare("SELECT valeur, modifie_le, modifie_par FROM reglages WHERE cle = ?")
    .bind(HELLOASSO_KEY)
    .first();
}

// Lien à mettre dans l'e-mail d'acceptation. Si la base ne répond pas (par exemple une
// base locale sans la migration 0004), on garde le lien de wrangler.toml.
export async function helloassoUrl(env) {
  try {
    const row = await readSetting(env);
    if (row && row.valeur) return row.valeur;
  } catch (error) {
    console.error("Réglage du lien HelloAsso illisible, lien par défaut utilisé", error);
  }
  return env.HELLOASSO_URL || "";
}

async function describe(env) {
  const row = await readSetting(env);
  if (row && row.valeur) {
    return { lien: row.valeur, parDefaut: false, modifieLe: row.modifie_le, modifiePar: row.modifie_par };
  }
  return { lien: env.HELLOASSO_URL || "", parDefaut: true, modifieLe: null, modifiePar: null };
}

// GET /api/admin/reglages/helloasso
export async function getHelloassoSetting(env) {
  return json({ ok: true, ...(await describe(env)) });
}

// POST /api/admin/reglages/helloasso { lien }
export async function saveHelloassoSetting(request, env, admin, now = new Date()) {
  const body = await readJson(request);
  const { url, error } = cleanHelloassoUrl(body && body.lien, env.HELLOASSO_URL);
  if (error) return fail(400, "invalid", error);

  await env.DB.prepare(
    `INSERT INTO reglages (cle, valeur, modifie_le, modifie_par) VALUES (?, ?, ?, ?)
     ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur, modifie_le = excluded.modifie_le,
       modifie_par = excluded.modifie_par`
  )
    .bind(HELLOASSO_KEY, url, now.toISOString(), admin.nom || admin.email)
    .run();
  return json({ ok: true, ...(await describe(env)) });
}
