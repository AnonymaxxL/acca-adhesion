// E-mails de l'ACCA : même schéma que Joxial (API Brevo, version texte + HTML sobre).

import { escapeHtml, parisDateTime } from "./http.js";
import { noteBrevoResponse } from "./sante.js";

const BREVO_API_URL = "https://api.brevo.com/v3/smtp/email";
const ASSOCIATION = "Association Congolaise de la Côte d’Azur (ACCA)";
const ADDRESS = "Maison des associations, 12 T place Garibaldi, 06300 Nice";

// Sans clé Brevo, rien ne part : les e-mails s'affichent dans le terminal (mode test).
export function isTestMode(env) {
  return !env.BREVO_API_KEY;
}

// Construit la version texte et la version HTML d'un e-mail.
// paragraphs : textes simples ; cta : bouton facultatif { label, url }.
export function renderEmail(env, { greeting, paragraphs, cta, after = [] }) {
  const signature = ["Cordialement,", env.MAIL_SIGNATURE, ASSOCIATION, env.ACCA_EMAIL].filter(Boolean);

  const text = [
    greeting,
    ...paragraphs,
    ...(cta ? [`${cta.label} :\n${cta.url}`] : []),
    ...after,
    signature.join("\n"),
  ].join("\n\n");

  const paragraph = (value, style) =>
    `<p style="${style}">${escapeHtml(value).replace(/\n/g, "<br>")}</p>`;
  const body = "margin:0 0 16px;font-size:15px;line-height:1.55;color:#263b3e;";

  const html = `<!DOCTYPE html>
<html lang="fr">
  <head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
  <body style="margin:0;padding:24px;background-color:#f2f6f5;font-family:Arial,Helvetica,sans-serif;color:#263b3e;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:540px;margin:0 auto;background:#ffffff;border:1px solid #dce7e4;border-radius:14px;">
      <tr>
        <td style="padding:22px 28px 14px;border-bottom:3px solid #d3ad58;">
          <span style="font-size:22px;font-weight:800;color:#17323a;letter-spacing:0.04em;">ACCA</span>
          <span style="display:block;font-size:13px;color:#617477;">Association Congolaise de la Côte d’Azur</span>
        </td>
      </tr>
      <tr>
        <td style="padding:24px 28px;">
          ${paragraph(greeting, "margin:0 0 16px;font-size:16px;font-weight:bold;color:#17323a;")}
          ${paragraphs.map((value) => paragraph(value, body)).join("\n          ")}
          ${
            cta
              ? `<p style="margin:6px 0 22px;"><a href="${escapeHtml(cta.url)}" style="display:inline-block;padding:12px 22px;background-color:#176b70;color:#ffffff;text-decoration:none;font-size:15px;font-weight:bold;border-radius:10px;">${escapeHtml(cta.label)}</a></p>`
              : ""
          }
          ${after.map((value) => paragraph(value, "margin:0 0 16px;font-size:13px;line-height:1.5;color:#617477;")).join("\n          ")}
          ${paragraph(signature.join("\n"), "margin:8px 0 0;font-size:14px;line-height:1.5;color:#263b3e;")}
        </td>
      </tr>
      <tr>
        <td style="padding:14px 28px;border-top:1px solid #eef3f2;font-size:12px;line-height:1.5;color:#8a9a9c;">
          ${escapeHtml(ASSOCIATION)} · ${escapeHtml(ADDRESS)}
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return { text, html };
}

export function confirmationEmail(demande, env) {
  return {
    subject: "ACCA — Confirmation de réception de votre demande",
    tag: "confirmation",
    ...renderEmail(env, {
      greeting: `Bonjour ${demande.prenom},`,
      paragraphs: [
        "Nous avons bien reçu votre demande d’adhésion à l’ACCA. Le secrétariat vous répondra sous 72 heures.",
        `Pour être sûr(e) de recevoir notre réponse, ajoutez l’adresse ${env.ACCA_EMAIL} à vos contacts. ` +
          "Pensez aussi à regarder dans vos courriers indésirables (spam).",
      ],
    }),
  };
}

export function secretariatEmail(demande, adminUrl, env) {
  return {
    subject: `ACCA — Nouvelle demande d’adhésion : ${demande.prenom} ${demande.nom}`,
    tag: "secretariat",
    ...renderEmail(env, {
      greeting: "Bonjour,",
      paragraphs: [
        "Une nouvelle demande d’adhésion a été reçue.",
        `Candidat : ${demande.prenom} ${demande.nom}\nE-mail : ${demande.email}\nVille : ${demande.ville}`,
      ],
      cta: { label: "Ouvrir l’espace d’administration", url: adminUrl },
    }),
  };
}

export function acceptanceEmail(demande, env) {
  return {
    subject: "ACCA — Votre demande d’adhésion est acceptée",
    tag: "acceptation",
    ...renderEmail(env, {
      greeting: `Bonjour ${demande.prenom},`,
      paragraphs: [
        "Votre demande d’adhésion à l’ACCA a été acceptée.",
        "Pour finaliser votre adhésion, il vous reste à régler votre cotisation sur HelloAsso :",
      ],
      cta: { label: "Régler ma cotisation", url: env.HELLOASSO_URL },
    }),
  };
}

export function refusalEmail(demande, env) {
  return {
    subject: "ACCA — Décision concernant votre demande d’adhésion",
    tag: "refus",
    ...renderEmail(env, {
      greeting: `Bonjour ${demande.prenom},`,
      paragraphs: [
        "Après examen de votre demande, nous sommes au regret de vous informer qu’elle n’a pas été acceptée.",
        `Motif : ${demande.motif_refus}`,
      ],
    }),
  };
}

export function invitationEmail({ nom, invitePar, lien }, env) {
  return {
    subject: "ACCA — Votre accès à l’espace d’administration",
    tag: "invitation",
    ...renderEmail(env, {
      greeting: `Bonjour ${nom},`,
      paragraphs: [
        `${invitePar} vous a donné accès à l’espace d’administration des demandes d’adhésion de l’ACCA.`,
        "Pour activer votre compte, choisissez votre mot de passe. Ce lien est valable 3 jours :",
      ],
      cta: { label: "Choisir mon mot de passe", url: lien },
    }),
  };
}

export function resetEmail({ nom, lien }, env) {
  return {
    subject: "ACCA — Nouveau mot de passe",
    tag: "mot-de-passe",
    ...renderEmail(env, {
      greeting: `Bonjour ${nom},`,
      paragraphs: [
        "Vous avez demandé à changer le mot de passe de votre compte de l’espace d’administration de l’ACCA. Ce lien est valable 1 heure :",
      ],
      cta: { label: "Choisir un nouveau mot de passe", url: lien },
      after: ["Si vous n’êtes pas à l’origine de cette demande, ignorez cet e-mail : votre mot de passe ne change pas."],
    }),
  };
}

// Envoie un e-mail. Renvoie "brevo" ou "test" ; lève une erreur si Brevo refuse.
export async function sendEmail(env, to, message) {
  if (isTestMode(env)) {
    console.log(
      "\n===== E-MAIL (mode test : rien n'est envoyé) =====\n" +
        `De : ${env.MAIL_FROM_NAME} <${env.ACCA_EMAIL}>\n` +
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
      sender: { name: env.MAIL_FROM_NAME, email: env.ACCA_EMAIL },
      to: [{ email: to }],
      replyTo: { email: env.ACCA_EMAIL },
      subject: message.subject,
      textContent: message.text,
      htmlContent: message.html,
      tags: [`acca-${message.tag}`],
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    await noteBrevoResponse(env, response.status, detail);
    throw new Error(`Brevo a répondu ${response.status} ${detail}`.trim());
  }
  await noteBrevoResponse(env, response.status);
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
