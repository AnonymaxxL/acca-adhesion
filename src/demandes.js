// Demandes d'adhésion : envoi du formulaire et décisions (accepter / refuser).

import {
  acceptanceEmail,
  confirmationEmail,
  failureMarker,
  isSent,
  refusalEmail,
  secretariatEmail,
  sendEmail,
  sentMarker,
} from "./emails.js";
import { fail, json, readJson, sha256Hex } from "./http.js";
import { helloassoUrl } from "./reglages.js";
import { MIN_FILL_MS, cleanText, validateApplication } from "./validation.js";

export const STATUTS = ["En attente", "Accepté", "Refusé"];

// Au plus 5 demandes par heure depuis une même connexion internet.
const MAX_SUBMISSIONS_PER_HOUR = 5;

const BOT_MESSAGE =
  "La demande n’a pas pu être acceptée. Vérifiez le formulaire ou réessayez plus tard.";
const DUPLICATE_MESSAGE =
  "Une demande avec cette adresse e-mail est déjà en attente ou a été acceptée. " +
  "Une nouvelle demande est possible après un refus.";

// Le formulaire reste fermé tant que les statuts et la notice ne sont pas en ligne.
export function formIsOpen(env) {
  return Boolean(env.STATUTES_URL && env.PRIVACY_NOTICE_URL);
}

export function isUniqueViolation(error) {
  return /UNIQUE constraint failed/i.test(String(error && error.message));
}

function hoursAgo(hours) {
  return new Date(Date.now() - hours * 3600 * 1000).toISOString();
}

export async function countAttempts(env, key, sinceIso) {
  const row = await env.DB.prepare(
    "SELECT COUNT(*) AS total FROM tentatives WHERE cle = ? AND cree_le > ?"
  )
    .bind(key, sinceIso)
    .first();
  return row ? row.total : 0;
}

export async function recordAttempt(env, key) {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM tentatives WHERE cree_le < ?").bind(hoursAgo(24)),
    env.DB.prepare("INSERT INTO tentatives (cle, cree_le) VALUES (?, ?)").bind(
      key,
      new Date().toISOString()
    ),
  ]);
}

export async function getDemande(env, id) {
  return env.DB.prepare("SELECT * FROM demandes WHERE id = ?").bind(id).first();
}

async function setColumn(env, id, column, value) {
  // column vient toujours du code, jamais de l'utilisateur.
  await env.DB.prepare(`UPDATE demandes SET ${column} = ? WHERE id = ?`).bind(value, id).run();
}

// POST /api/demandes
export async function submitApplication(request, env, ctx) {
  if (!formIsOpen(env)) {
    return fail(
      503,
      "configuration_incomplete",
      "Le formulaire n'est pas encore ouvert. Aucune demande n'a été enregistrée."
    );
  }

  const payload = await readJson(request);
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return fail(400, "invalid", "Les données reçues ne sont pas valides.");
  }

  // Champ piège invisible : seuls les robots le remplissent.
  if (payload.website !== undefined && payload.website !== null && String(payload.website).trim()) {
    return fail(400, "spam", BOT_MESSAGE);
  }
  // Durée de remplissage mesurée par le navigateur (pas d'heure absolue :
  // une horloge d'ordinateur mal réglée ne bloque plus personne).
  const elapsed = Number(payload.formElapsedMs);
  if (!Number.isFinite(elapsed) || elapsed < MIN_FILL_MS) {
    return fail(400, "spam", BOT_MESSAGE);
  }

  const validation = validateApplication(payload);
  if (!validation.ok) return json(validation, 400);
  const data = validation.data;

  const ip = request.headers.get("cf-connecting-ip") || "local";
  const ipKey = "demande:" + (await sha256Hex(ip));
  if ((await countAttempts(env, ipKey, hoursAgo(1))) >= MAX_SUBMISSIONS_PER_HOUR) {
    return fail(
      429,
      "rate_limited",
      "Trop de demandes ont été envoyées depuis cette connexion. Veuillez réessayer dans une heure."
    );
  }

  const active = await env.DB.prepare(
    "SELECT id FROM demandes WHERE email = ? AND statut <> 'Refusé' LIMIT 1"
  )
    .bind(data.email)
    .first();
  if (active) return fail(409, "duplicate", DUPLICATE_MESSAGE);

  let inserted;
  try {
    inserted = await env.DB.prepare(
      `INSERT INTO demandes (
        cree_le, prenom, nom, naissance, situation, situation_autre, email, telephone,
        adresse, code_postal, ville, motivation, connu, connu_autre, participation,
        participation_autre, statuts_acceptes, droits_civiques, consentement_donnees, newsletter
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      RETURNING id`
    )
      .bind(
        new Date().toISOString(),
        data.prenom,
        data.nom,
        data.naissance,
        data.situation,
        data.situationAutre,
        data.email,
        data.telephone,
        data.adresse,
        data.cp,
        data.ville,
        data.motivation,
        data.connu,
        data.connuAutre,
        data.participation.join(", "),
        data.participationAutre,
        data.accepteStatuts ? 1 : 0,
        data.droitsCiviques ? 1 : 0,
        data.consentDonnees ? 1 : 0,
        data.newsletter ? 1 : 0
      )
      .first();
  } catch (error) {
    // Deux envois simultanés avec la même adresse : la base n'en garde qu'un.
    if (isUniqueViolation(error)) return fail(409, "duplicate", DUPLICATE_MESSAGE);
    throw error;
  }
  await recordAttempt(env, ipKey);

  const id = inserted.id;
  const demande = { prenom: data.prenom, nom: data.nom, email: data.email, ville: data.ville };

  // Accusé de réception : on attend le résultat pour l'afficher au candidat.
  let confirmationSent = false;
  try {
    const mode = await sendEmail(env, data.email, confirmationEmail(demande, env));
    confirmationSent = true;
    await setColumn(env, id, "mail_confirmation", sentMarker(mode));
  } catch (error) {
    console.error("Accusé de réception non envoyé", error);
    await setColumn(env, id, "mail_confirmation", failureMarker(error));
  }

  // Notification du secrétariat : envoyée après la réponse, sans faire attendre le candidat.
  const adminUrl = new URL("/admin/", request.url).toString();
  ctx.waitUntil(notifySecretariat(env, id, demande, adminUrl));

  return json({ ok: true, confirmationSent });
}

async function notifySecretariat(env, id, demande, adminUrl) {
  if (!env.ACCA_EMAIL) {
    await setColumn(env, id, "mail_secretariat", "Non configuré");
    return;
  }
  try {
    const mode = await sendEmail(env, env.ACCA_EMAIL, secretariatEmail(demande, adminUrl, env));
    await setColumn(env, id, "mail_secretariat", sentMarker(mode));
  } catch (error) {
    console.error("Notification du secrétariat non envoyée", error);
    await setColumn(env, id, "mail_secretariat", failureMarker(error));
  }
}

// Envoie l'e-mail de décision s'il n'est pas déjà parti pour ce statut.
export async function notifyDecision(env, id) {
  const demande = await getDemande(env, id);
  if (!demande || (demande.statut !== "Accepté" && demande.statut !== "Refusé")) return;

  const statut = demande.statut;
  const prefix = `${statut} — `;
  const marker = demande.decision_notifiee || "";
  if (marker.startsWith(prefix) && isSent(marker.slice(prefix.length))) return;

  let message;
  if (statut === "Accepté") {
    // Lien de la saison : celui de l'espace admin (« Lien de paiement »), sinon wrangler.toml.
    const lien = await helloassoUrl(env);
    if (!lien) {
      await setColumn(env, id, "decision_notifiee", "Accepté — En attente : lien HelloAsso non configuré");
      return;
    }
    message = acceptanceEmail(demande, env, lien);
  } else {
    if (!demande.motif_refus) {
      await setColumn(env, id, "decision_notifiee", "Refusé — En attente : motif à renseigner");
      return;
    }
    message = refusalEmail(demande, env);
  }

  try {
    const mode = await sendEmail(env, demande.email, message);
    await setColumn(env, id, "decision_notifiee", `${statut} — ${sentMarker(mode)}`);
  } catch (error) {
    console.error("E-mail de décision non envoyé", error);
    await setColumn(env, id, "decision_notifiee", `${statut} — ${failureMarker(error)}`);
  }
}

// Change le statut d'une demande. Renvoie { ok, demande } ou une réponse d'erreur.
export async function decide(env, admin, id, body) {
  const statut = body && body.statut;
  if (!STATUTS.includes(statut)) return fail(400, "invalid", "Statut inconnu.");
  const motif = cleanText(body.motif ?? "", 1000);
  if (statut === "Refusé" && !motif) {
    return fail(400, "invalid", "Indiquez le motif du refus : il sera envoyé au candidat.");
  }

  const demande = await getDemande(env, id);
  if (!demande) return fail(404, "not_found", "Cette demande n'existe plus.");
  if (demande.statut === statut) {
    return fail(409, "unchanged", `La demande est déjà « ${statut} ».`);
  }

  const decided = statut !== "En attente";
  let result;
  try {
    // « AND statut = ? » : si quelqu'un d'autre a décidé entre-temps, rien n'est modifié.
    result = await env.DB.prepare(
      `UPDATE demandes SET statut = ?, motif_refus = ?, decide_le = ?, decide_par = ?
       WHERE id = ? AND statut = ?`
    )
      .bind(
        statut,
        statut === "Refusé" ? motif : "",
        decided ? new Date().toISOString() : null,
        decided ? admin.nom : null,
        id,
        demande.statut
      )
      .run();
  } catch (error) {
    if (isUniqueViolation(error)) {
      return fail(
        409,
        "duplicate",
        "Cette personne a déjà une autre demande en attente ou acceptée. Traitez plutôt celle-là."
      );
    }
    throw error;
  }
  if (!result.meta.changes) {
    return fail(409, "conflict", "La demande vient d'être modifiée par quelqu'un d'autre. Rechargez la page.");
  }

  if (decided) await notifyDecision(env, id);
  return null;
}

// Renvoie un e-mail qui a échoué (accusé de réception ou décision).
export async function resend(env, id, type) {
  const demande = await getDemande(env, id);
  if (!demande) return fail(404, "not_found", "Cette demande n'existe plus.");

  if (type === "decision") {
    if (demande.statut === "En attente") {
      return fail(409, "invalid", "Aucune décision à notifier : la demande est en attente.");
    }
    await notifyDecision(env, id);
    return null;
  }

  if (type === "confirmation") {
    if (isSent(demande.mail_confirmation)) {
      return fail(409, "invalid", "L'accusé de réception est déjà parti.");
    }
    try {
      const mode = await sendEmail(env, demande.email, confirmationEmail(demande, env));
      await setColumn(env, id, "mail_confirmation", sentMarker(mode));
    } catch (error) {
      await setColumn(env, id, "mail_confirmation", failureMarker(error));
    }
    return null;
  }

  return fail(400, "invalid", "Type d'e-mail inconnu.");
}
