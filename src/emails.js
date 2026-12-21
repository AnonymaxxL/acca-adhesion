// E-mails de l'ACCA : textes (repris de Code.gs) et envoi par l'API Brevo.

import { escapeHtml, parisDateTime } from "./http.js";

const BREVO_API_URL = "https://api.brevo.com/v3/smtp/email";
const ASSOCIATION = "Association Congolaise de la Côte d’Azur (ACCA)";

// Sans clé Brevo, rien ne part : les e-mails s'affichent dans le terminal (mode test).
export function isTestMode(env) {
  return !env.BREVO_API_KEY;
}

function signature(env) {
  return [
    "Cordialement,",
    env.MAIL_SIGNATURE,
    ASSOCIATION,
    env.SECRETARY_EMAIL,
  ]
    .filter(Boolean)
    .join("\n");
}

// Version HTML simple du texte : liens cliquables, retours à la ligne gardés.
export function textToHtml(text) {
  const body = escapeHtml(text)
    .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>')
    .replace(/\n/g, "<br>\n");
  return (
    '<!doctype html><html lang="fr"><head><meta charset="utf-8"></head>' +
    '<body><div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#222">' +
    body +
    "</div></body></html>"
  );
}

export function confirmationEmail(demande, env) {
  return {
    subject: "ACCA — Confirmation de réception de votre demande",
    text:
      `Bonjour ${demande.prenom},\n\n` +
      "Nous avons bien reçu votre demande d’adhésion à l’ACCA. " +
      "Le secrétariat vous répondra sous 72 heures.\n\n" +
      signature(env),
    tag: "confirmation",
  };
}

export function secretariatEmail(demande, adminUrl) {
  return {
    subject: "ACCA — Nouvelle demande d’adhésion",
    text:
      "Une nouvelle demande d’adhésion a été reçue.\n\n" +
      `Candidat : ${demande.prenom} ${demande.nom}\n` +
      `E-mail : ${demande.email}\n\n` +
      `Pour traiter la demande, ouvrez l’espace d’administration :\n${adminUrl}`,
    tag: "secretariat",
  };
}

export function acceptanceEmail(demande, env) {
  return {
    subject: "ACCA — Votre demande d’adhésion est acceptée",
    text:
      `Bonjour ${demande.prenom},\n\n` +
      "Votre demande d’adhésion à l’ACCA a été acceptée. " +
      "Pour finaliser votre adhésion, vous pouvez procéder au paiement ici :\n" +
      `${env.HELLOASSO_URL}\n\n` +
      signature(env),
    tag: "acceptation",
  };
}

export function refusalEmail(demande, env) {
  return {
    subject: "ACCA — Décision concernant votre demande d’adhésion",
    text:
      `Bonjour ${demande.prenom},\n\n` +
      "Après examen de votre demande, nous sommes au regret de vous informer " +
      "qu’elle n’a pas été acceptée.\n\n" +
      `Motif : ${demande.motif_refus}\n\n` +
      signature(env),
    tag: "refus",
  };
}

// Envoie un e-mail. Renvoie "brevo" ou "test" ; lève une erreur si Brevo refuse.
export async function sendEmail(env, to, message) {
  if (isTestMode(env)) {
    console.log(
      "\n===== E-MAIL (mode test : rien n'est envoyé) =====\n" +
        `De : ${env.MAIL_FROM_NAME} <${env.MAIL_FROM}>\n` +
        `À : ${to}\nObjet : ${message.subject}\n\n${message.text}\n` +
        "==================================================\n"
    );
    return "test";
  }

  const response = await fetch(BREVO_API_URL, {
    method: "POST",
    headers: {
      "api-key": env.BREVO_API_KEY,
      "content-type": "application/json",
      accept: "application/json",
    },
    body: JSON.stringify({
      sender: { name: env.MAIL_FROM_NAME, email: env.MAIL_FROM },
      to: [{ email: to }],
      replyTo: { email: env.SECRETARY_EMAIL },
      subject: message.subject,
      textContent: message.text,
      htmlContent: textToHtml(message.text),
      tags: [`acca-${message.tag}`],
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Brevo a répondu ${response.status} ${detail}`.trim());
  }
  return "brevo";
}

// Marqueur lisible dans l'espace admin, comme les colonnes « Mail envoyé » du tableau.
export function sentMarker(mode, date = new Date()) {
  return mode === "test"
    ? `Simulé le ${parisDateTime(date)} (mode test, rien n’est parti)`
    : `Envoyé le ${parisDateTime(date)}`;
}

export function failureMarker(error) {
  const message = String(error && error.message ? error.message : error);
  return `Échec : ${message.slice(0, 180)}`;
}

export function isSent(marker) {
  return /^(Envoyé|Simulé)/.test(marker || "");
}
