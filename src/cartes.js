// Cartes de membre numériques.
//
// Quand un adhérent a réglé sa cotisation, l'admin clique sur « Cotisation reçue » :
// la carte reçoit un numéro (ACCA-0001…) et un lien personnel, puis part par e-mail.
// La page de la carte (/carte/<jeton>) et son QR code montrent en direct si la personne
// est membre : demande toujours acceptée et carte non désactivée.

import { encode } from "uqr";
import { randomToken } from "./auth.js";
import { getDemande, isUniqueViolation } from "./demandes.js";
import { cardEmail, failureMarker, memberName, sendEmail, sentMarker } from "./emails.js";
import { escapeHtml, fail, parisDate, parisDateTime } from "./http.js";

export const CARD_PATH = /^\/carte\/([A-Za-z0-9_-]{20,100})$/;

export function cardCode(numero) {
  return "ACCA-" + String(numero).padStart(4, "0");
}

export function cardUrl(origin, jeton) {
  return `${origin}/carte/${jeton}`;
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
    lien: cardUrl(origin, carte.jeton),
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
      lien: cardUrl(origin, carte.jeton),
      depuis: parisDate(new Date(carte.cotisation_le)),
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
      "INSERT INTO cartes (demande_id, jeton, cotisation_le, confirmee_par) VALUES (?, ?, ?, ?)"
    )
      .bind(id, randomToken(), new Date().toISOString(), admin.nom)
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
    `<body>${body}</body></html>`;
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

const BRAND =
  '<header class="brand"><a href="/"><img class="brand-logo" src="/logo-acca-compact.png" alt="Logo de l\'ACCA">' +
  "<span class=\"brand-name\">Association Congolaise<br>de la Côte d'Azur</span></a></header>";

// GET /carte/<jeton>
export async function cardPage(env, jeton, origin) {
  const row = await env.DB.prepare(
    `SELECT c.numero, c.jeton, c.cotisation_le, c.active, d.prenom, d.nom, d.statut
     FROM cartes c JOIN demandes d ON d.id = c.demande_id WHERE c.jeton = ?`
  )
    .bind(jeton)
    .first();
  const email = escapeHtml(env.ACCA_EMAIL || "");

  if (!row) {
    return htmlPage(
      "Carte introuvable – ACCA",
      `<main class="card doc">${BRAND}<h1>Carte introuvable</h1>` +
        "<p>Ce lien ne correspond à aucune carte de membre de l'ACCA. Vérifiez qu'il a été copié en entier.</p>" +
        (email ? `<p>Contact : <a href="mailto:${email}">${email}</a></p>` : "") +
        "</main>",
      404
    );
  }

  const valid = isCardValid(row, row);
  const name = escapeHtml(memberName(row));
  const code = escapeHtml(cardCode(row.numero));
  const since = escapeHtml(parisDate(new Date(row.cotisation_le)));
  const checkedAt = escapeHtml(parisDateTime(new Date()));

  const status = valid
    ? `<p class="member-status member-status-ok" role="status"><strong>✓ Membre de l'ACCA</strong>` +
      `<span>Carte valide · vérifiée le ${checkedAt}</span></p>`
    : `<p class="member-status member-status-ko" role="status"><strong>✗ Carte non valide</strong>` +
      `<span>Cette personne n'est plus membre de l'ACCA. Vérifié le ${checkedAt}.` +
      (email ? ` Contact : <a href="mailto:${email}">${email}</a>` : "") +
      "</span></p>";

  const body =
    `<main class="card carte-page">${BRAND}` +
    '<h1 class="carte-title">Carte de membre</h1>' +
    `<article class="member-card${valid ? "" : " member-card-off"}" aria-label="Carte de membre de ${name}">` +
    '<div class="member-card-head"><span class="member-card-acca">A.C.C.A</span>' +
    '<span class="member-card-kind">Carte de membre</span></div>' +
    '<div class="member-card-body"><dl>' +
    `<div><dt>Membre</dt><dd class="member-card-name">${name}</dd></div>` +
    `<div><dt>N° de membre</dt><dd>${code}</dd></div>` +
    `<div><dt>Membre depuis le</dt><dd>${since}</dd></div>` +
    "</dl>" +
    `<div class="member-card-qr">${qrSvg(cardUrl(origin, row.jeton))}</div></div>` +
    '<p class="member-card-foot">Association Congolaise de la Côte d\'Azur · Nice</p>' +
    "</article>" +
    status +
    (valid
      ? '<div class="actions actions-end carte-actions">' +
        '<button type="button" class="btn btn-primary" id="printCard">Imprimer ou enregistrer en PDF</button></div>' +
        '<p class="carte-help">Le QR code ouvre cette page : il permet de vérifier à tout moment que la carte est valide. ' +
        "Gardez le lien de cette page, par exemple dans vos favoris ou sur l'écran d'accueil de votre téléphone.</p>"
      : "") +
    "</main>" +
    '<script src="/carte.js" defer></script>';

  return htmlPage(`Carte de membre ${cardCode(row.numero)} – ACCA`, body);
}
