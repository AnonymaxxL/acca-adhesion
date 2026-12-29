// Cartes de membre numériques.
//
// Quand un adhérent a réglé sa cotisation, l'admin clique sur « Cotisation reçue » :
// la carte reçoit un numéro (ACCA-0001…) et un lien personnel, puis part par e-mail.
// La page de la carte (/carte/<jeton>) et son QR code montrent en direct si la personne
// est membre : demande toujours acceptée et carte non désactivée.
//
// Photo facultative : le lien envoyé à l'adhérent se termine par « #cle=… ». Cette clé reste
// dans le navigateur (jamais dans le QR code) et seule elle permet d'ajouter ou de retirer la photo.

import { encode } from "uqr";
import { randomToken } from "./auth.js";
import { getDemande, isUniqueViolation } from "./demandes.js";
import { cardEmail, failureMarker, memberName, sendEmail, sentMarker } from "./emails.js";
import { escapeHtml, fail, isSameOrigin, json, parisDate, parisDateTime } from "./http.js";

export const CARD_PATH = /^\/carte\/([A-Za-z0-9_-]{20,100})$/;
export const PHOTO_PATH = /^\/carte\/([A-Za-z0-9_-]{20,100})\/photo$/;
const MAX_PHOTO_BYTES = 400_000;

export function cardCode(numero) {
  return "ACCA-" + String(numero).padStart(4, "0");
}

export function cardUrl(origin, jeton) {
  return `${origin}/carte/${jeton}`;
}

// Lien de l'adhérent : celui de la carte, avec la clé qui permet de gérer la photo.
export function ownerUrl(origin, carte) {
  return cardUrl(origin, carte.jeton) + (carte.cle_photo ? `#cle=${carte.cle_photo}` : "");
}

export function isCardValid(carte, demande) {
  return Boolean(carte && carte.active && demande && demande.statut === "Accepté");
}

export async function getCard(env, demandeId) {
  return env.DB.prepare("SELECT * FROM cartes WHERE demande_id = ?").bind(demandeId).first();
}

// Ce que l'espace admin affiche de la carte (ou null s'il n'y en a pas encore).
export function cardForAdmin(carte, origin) {
  if (!carte) return null;
  return {
    numero: carte.numero,
    code: cardCode(carte.numero),
    lien: ownerUrl(origin, carte),
    cotisation_le: carte.cotisation_le,
    confirmee_par: carte.confirmee_par,
    envoi: carte.envoi,
    active: Boolean(carte.active),
    desactivee_le: carte.desactivee_le,
  };
}

async function sendCard(env, demande, carte, origin) {
  const message = cardEmail(
    demande,
    {
      code: cardCode(carte.numero),
      lien: ownerUrl(origin, carte),
      depuis: parisDate(new Date(carte.cotisation_le)),
      logo: `${origin}/logo-acca-compact.png`,
    },
    env
  );
  let marker;
  try {
    marker = sentMarker(await sendEmail(env, demande.email, message));
  } catch (error) {
    console.error("Carte de membre non envoyée", error);
    marker = failureMarker(error);
  }
  await env.DB.prepare("UPDATE cartes SET envoi = ? WHERE numero = ?").bind(marker, carte.numero).run();
}

// POST /api/admin/demandes/:id/carte — cotisation reçue : crée la carte et l'envoie.
export async function issueCard(env, admin, id, origin) {
  const demande = await getDemande(env, id);
  if (!demande) return fail(404, "not_found", "Cette demande n'existe plus.");
  if (demande.statut !== "Accepté") {
    return fail(409, "invalid", "La carte de membre ne peut être envoyée qu'après l'acceptation de la demande.");
  }
  try {
    await env.DB.prepare(
      "INSERT INTO cartes (demande_id, jeton, cotisation_le, confirmee_par, cle_photo) VALUES (?, ?, ?, ?, ?)"
    )
      .bind(id, randomToken(), new Date().toISOString(), admin.nom, randomToken())
      .run();
  } catch (error) {
    if (isUniqueViolation(error)) {
      return fail(409, "duplicate", "La carte de cette personne existe déjà. Utilisez « Renvoyer la carte ».");
    }
    throw error;
  }
  await sendCard(env, demande, await getCard(env, id), origin);
  return null;
}

// POST /api/admin/demandes/:id/carte/renvoyer — même numéro, même lien.
export async function resendCard(env, id, origin) {
  const demande = await getDemande(env, id);
  const carte = demande && (await getCard(env, id));
  if (!carte) return fail(404, "not_found", "Cette personne n'a pas encore de carte de membre.");
  if (!isCardValid(carte, demande)) {
    return fail(409, "invalid", "Cette carte n'est pas valide : réactivez-la avant de la renvoyer.");
  }
  await sendCard(env, demande, carte, origin);
  return null;
}

// POST /api/admin/demandes/:id/carte/etat { active } — radiation ou retour du membre.
export async function setCardActive(env, id, body) {
  if (!body || typeof body.active !== "boolean") return fail(400, "invalid", "État de carte inconnu.");
  const result = await env.DB.prepare("UPDATE cartes SET active = ?, desactivee_le = ? WHERE demande_id = ?")
    .bind(body.active ? 1 : 0, body.active ? null : new Date().toISOString(), id)
    .run();
  if (!result.meta.changes) return fail(404, "not_found", "Cette personne n'a pas encore de carte de membre.");
  return null;
}

/* ---------- Page publique de la carte ---------- */

// QR code en SVG, sans style en ligne (compatible avec la politique de sécurité du site).
export function qrSvg(text) {
  const { size, data } = encode(text, { ecc: "M", border: 0 });
  const margin = 2;
  const full = size + margin * 2;
  let path = "";
  data.forEach((row, y) =>
    row.forEach((dark, x) => {
      if (dark) path += `M${x + margin} ${y + margin}h1v1h-1z`;
    })
  );
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${full} ${full}" shape-rendering="crispEdges" ` +
    `role="img" aria-label="QR code de vérification de la carte">` +
    `<rect width="${full}" height="${full}" fill="#fff"/><path fill="#17323a" d="${path}"/></svg>`
  );
}

function htmlPage(title, body, status = 200) {
  const html =
    '<!doctype html><html lang="fr"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<meta name="robots" content="noindex, nofollow">' +
    `<title>${escapeHtml(title)}</title>` +
    '<link rel="icon" href="/logo-acca-compact.png">' +
    '<link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/carte.css"></head>' +
    `<body class="carte-body">${body}</body></html>`;
  return new Response(html, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      // L'état de la carte est lu en direct : jamais de copie en cache.
      "cache-control": "no-store",
      "x-robots-tag": "noindex, nofollow",
    },
  });
}

// GET /carte/<jeton>
export async function cardPage(env, jeton, origin) {
  const row = await env.DB.prepare(
    `SELECT c.numero, c.jeton, c.cotisation_le, c.active, d.prenom, d.nom, d.statut, p.maj_le AS photo_le
     FROM cartes c JOIN demandes d ON d.id = c.demande_id
     LEFT JOIN photos p ON p.carte_numero = c.numero
     WHERE c.jeton = ?`
  )
    .bind(jeton)
    .first();

  if (!row) {
    return htmlPage(
      "Carte introuvable – ACCA",
      '<main class="carte-page carte-missing"><img class="carte-missing-logo" src="/logo-acca-compact.png" alt="ACCA">' +
        "<h1>Carte introuvable</h1></main>",
      404
    );
  }

  const valid = isCardValid(row, row);
  const name = escapeHtml(memberName(row));
  const code = escapeHtml(cardCode(row.numero));
  const since = escapeHtml(parisDate(new Date(row.cotisation_le)));
  const checkedAt = escapeHtml(parisDateTime(new Date()));
  const hasPhoto = Boolean(row.photo_le);

  // Sans photo, rien n'apparaît ; le bouton « + Photo » n'est montré qu'à l'adhérent (carte.js).
  const photo = hasPhoto
    ? `<img class="member-card-photo" src="/carte/${row.jeton}/photo?v=${encodeURIComponent(row.photo_le)}" alt="Photo de ${name}">`
    : '<button type="button" class="member-card-photo member-card-photo-add" id="photoAdd" hidden>' +
      '<span class="photo-plus" aria-hidden="true">+</span>Photo</button>';

  const status = valid
    ? `<p class="member-status member-status-ok" role="status"><strong>✓ Membre de l'ACCA</strong>` +
      `<span>Vérifiée le ${checkedAt}</span></p>`
    : `<p class="member-status member-status-ko" role="status"><strong>✗ Carte non valide</strong>` +
      `<span>Vérifiée le ${checkedAt}</span></p>`;

  const tools =
    '<div class="carte-tools" id="photoTools" hidden>' +
    (hasPhoto
      ? '<button type="button" class="btn btn-secondary" id="photoChange">Changer la photo</button>' +
        '<button type="button" class="carte-link-danger" id="photoRemove">Retirer la photo</button>'
      : "") +
    '<input type="file" id="photoInput" accept="image/*" hidden>' +
    '<p class="notice notice-error" id="photoError" role="alert" hidden></p></div>';

  const body =
    '<main class="carte-page">' +
    `<article class="member-card${valid ? "" : " member-card-off"}" aria-label="Carte de membre de ${name}">` +
    '<div class="member-card-head"><img class="member-card-logo" src="/logo-acca-compact.png" alt="ACCA">' +
    '<span class="member-card-kind">Carte de membre</span></div>' +
    `<div class="member-card-body">${photo}<dl>` +
    `<div><dt>Membre</dt><dd class="member-card-name">${name}</dd></div>` +
    `<div><dt>N° de membre</dt><dd>${code}</dd></div>` +
    `<div><dt>Membre depuis le</dt><dd>${since}</dd></div>` +
    "</dl>" +
    `<div class="member-card-qr">${qrSvg(cardUrl(origin, row.jeton))}</div></div>` +
    '<p class="member-card-foot">Association Congolaise de la Côte d\'Azur · Nice</p>' +
    "</article>" +
    status +
    tools +
    (valid
      ? '<div class="carte-actions"><button type="button" class="btn btn-primary" id="printCard">Imprimer</button></div>'
      : "") +
    "</main>" +
    '<script src="/carte.js" defer></script>';

  return htmlPage(`Carte de membre ${cardCode(row.numero)} – ACCA`, body);
}

/* ---------- Photo de la carte ---------- */

// Comparaison sans fuite de temps : la clé n'est pas devinable caractère par caractère.
function sameSecret(given, expected) {
  if (!expected || typeof given !== "string" || given.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= given.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

// D1 rend un BLOB sous forme d'ArrayBuffer ou de tableau de nombres selon les versions.
function toBytes(value) {
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  return Uint8Array.from(value || []);
}

function isJpeg(bytes) {
  return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

// GET, POST (JPEG brut) et DELETE /carte/<jeton>/photo
export async function cardPhoto(request, env, jeton, now = new Date()) {
  const carte = await env.DB.prepare("SELECT numero, cle_photo FROM cartes WHERE jeton = ?").bind(jeton).first();
  if (!carte) return fail(404, "not_found", "Carte introuvable.");

  if (request.method === "GET") {
    const row = await env.DB.prepare("SELECT image FROM photos WHERE carte_numero = ?").bind(carte.numero).first();
    if (!row) return fail(404, "not_found", "Pas de photo.");
    return new Response(toBytes(row.image), {
      headers: { "content-type": "image/jpeg", "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" },
    });
  }

  if (request.method !== "POST" && request.method !== "DELETE") return fail(405, "method", "Méthode non autorisée.");
  if (!isSameOrigin(request) || !sameSecret(request.headers.get("x-cle-photo"), carte.cle_photo)) {
    return fail(403, "forbidden", "Ce lien ne permet pas de modifier la photo.");
  }

  if (request.method === "DELETE") {
    await env.DB.prepare("DELETE FROM photos WHERE carte_numero = ?").bind(carte.numero).run();
    return json({ ok: true });
  }

  const type = (request.headers.get("content-type") || "").toLowerCase();
  if (!type.startsWith("image/jpeg") || Number(request.headers.get("content-length") || 0) > MAX_PHOTO_BYTES) {
    return fail(400, "invalid", "Photo non valide.");
  }
  const buffer = await request.arrayBuffer();
  if (buffer.byteLength > MAX_PHOTO_BYTES || !isJpeg(new Uint8Array(buffer))) {
    return fail(400, "invalid", "Photo non valide.");
  }
  await env.DB.prepare(
    `INSERT INTO photos (carte_numero, image, maj_le) VALUES (?, ?, ?)
     ON CONFLICT(carte_numero) DO UPDATE SET image = excluded.image, maj_le = excluded.maj_le`
  )
    .bind(carte.numero, buffer, now.toISOString())
    .run();
  return json({ ok: true });
}
