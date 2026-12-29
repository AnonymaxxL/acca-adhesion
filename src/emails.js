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
// paragraphs : textes simples ; block : encadré facultatif { text, html } (HTML déjà échappé) ;
// cta : bouton facultatif { label, url }.
export function renderEmail(env, { greeting, paragraphs, block, cta, after = [] }) {
  const signature = ["Cordialement,", env.MAIL_SIGNATURE, ASSOCIATION, env.ACCA_EMAIL].filter(Boolean);

  const text = [
    greeting,
    ...paragraphs,
    ...(block ? [block.text] : []),
    ...(cta ? [`${cta.label} :\n${cta.url}`] : []),
    ...after,
    signature.join("\n"),
  ].join("\n\n");

  const paragraph = (value, style) =>
    `<p style="${style}">${escapeHtml(value).replace(/\n/g, "<br>")}</p>`;
  const body = "margin:0 0 16px;font-size:15px;line-height:1.55;color:#263b3e;";

  const html = `<!DOCTYPE html>
<html lang="fr">
  <head>
    <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <style>
      /* Téléphone : marges réduites, pour que le texte occupe toute la largeur de l'écran. */
      @media only screen and (max-width: 620px) {
        .acca-page { padding: 10px 4px !important; }
        .acca-pad { padding-left: 16px !important; padding-right: 16px !important; }
      }
    </style>
  </head>
  <body class="acca-page" style="margin:0;padding:24px 12px;background-color:#f2f6f5;font-family:Arial,Helvetica,sans-serif;color:#263b3e;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:760px;margin:0 auto;background:#ffffff;border:1px solid #dce7e4;border-radius:14px;">
      <tr>
        <td class="acca-pad" style="padding:22px 32px 14px;border-bottom:3px solid #d3ad58;">
          <span style="font-size:22px;font-weight:800;color:#17323a;letter-spacing:0.04em;">ACCA</span>
          <span style="display:block;font-size:13px;color:#617477;">Association Congolaise de la Côte d’Azur</span>
        </td>
      </tr>
      <tr>
        <td class="acca-pad" style="padding:24px 32px;">
          ${paragraph(greeting, "margin:0 0 16px;font-size:16px;font-weight:bold;color:#17323a;")}
          ${paragraphs.map((value) => paragraph(value, body)).join("\n          ")}
          ${block ? block.html : ""}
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
        <td class="acca-pad" style="padding:14px 32px;border-top:1px solid #eef3f2;font-size:12px;line-height:1.5;color:#8a9a9c;">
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

// Guide du paiement HelloAsso, étape par étape. Libellés relevés sur la campagne 2026-2027
// (choix de la formule > panier > Adhérents > Payeur > Récapitulatif). À relire si HelloAsso change sa page.
// La cotisation est fixée par les statuts (article 6).
// Les libellés HelloAsso sont entre « » (dans les deux versions) ; ** ** met en gras dans la version HTML.
const PAYMENT_STEPS = [
  {
    title: "Choisissez votre formule",
    text: "**« Cotisation mensuelle »** (5 € par mois) ou **« Adhésion Annuelle »** (60 € en une fois), puis **« Sélectionner »**. Le don à l’ACCA, en bas de la page, est facultatif.",
  },
  {
    title: "Remplissez le panier",
    text:
      "Votre prénom et votre nom, puis **« Enregistrer »**, **« Ajouter au panier »** et **« Valider le panier »**.\n" +
      "En mensuel, le panier affiche 60 € : c’est le total de l’année, payé 5 € par mois.",
  },
  {
    title: "Complétez vos informations",
    text:
      "Votre téléphone, la case **« Cet adhérent va effectuer le paiement »**, puis **« Continuer »**.\n" +
      "Votre e-mail (de préférence celui de votre demande), puis **« Voir le récapitulatif »**.",
  },
  {
    title: "Important : la contribution à HelloAsso",
    warning: true,
    text:
      "Au récapitulatif, HelloAsso ajoute d’office **« Votre contribution à HelloAsso »**. Elle ne va pas à l’ACCA et elle est **facultative**.\n" +
      "Pour la retirer : **« Modifier »**, puis **« Autre montant »**, et tapez **0**. Le **« Total »** doit alors être de **60 €** (en mensuel : 5 € par échéance).",
  },
  {
    title: "Payez",
    text: "Cochez les **Conditions Générales d’Utilisation** et réglez par carte bancaire.",
  },
];

// « **texte** » marque les mots à mettre en gras (libellés des boutons HelloAsso).
function boldHtml(value) {
  return escapeHtml(value)
    .replace(/\*\*(.+?)\*\*/g, '<strong style="color:#17323a;">$1</strong>')
    .replace(/\n/g, "<br>");
}

// Espaces insécables : « Suivant » et 5 € ne sont jamais coupés en fin de ligne.
function keepTogether(value) {
  return value.replace(/« /g, "«\u00a0").replace(/ »/g, "\u00a0»").replace(/(\d) €/g, "$1\u00a0€");
}

function stepsBlock(rawSteps) {
  const steps = rawSteps.map((step) => ({ ...step, title: keepTogether(step.title), text: keepTogether(step.text) }));
  const text = steps
    .map((step, i) => `${i + 1}. ${step.title}\n${step.text.replace(/\*\*/g, "")}`)
    .join("\n\n");

  // Chaque étape : une ligne, avec un tableau imbriqué (numéro + texte). L'étape importante
  // est encadrée en jaune ; le fond est porté par une seule cellule (fiable dans Outlook).
  const rows = steps
    .map((step, i) => {
      const box = step.warning
        ? "padding:12px;background-color:#fff6d9;border:2px solid #d3ad58;border-radius:10px;"
        : "padding:8px 0;";
      const color = step.warning ? "#b06a00" : "#176b70";
      return `<tr>
              <td style="${box}">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                  <tr>
                    <td style="width:36px;vertical-align:top;">
                      <span style="display:inline-block;width:26px;height:26px;line-height:26px;border-radius:13px;background-color:${color};color:#ffffff;font-size:14px;font-weight:bold;text-align:center;">${i + 1}</span>
                    </td>
                    <td style="vertical-align:top;">
                      <span style="display:block;margin:2px 0 4px;font-size:15px;font-weight:bold;color:${step.warning ? "#8a4f00" : "#17323a"};">${step.warning ? "⚠ " : ""}${escapeHtml(step.title)}</span>
                      <span style="display:block;font-size:14px;line-height:1.55;color:#263b3e;">${boldHtml(step.text)}</span>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>`;
    })
    .join("\n            ");

  const html = `<p style="margin:4px 0 8px;font-size:16px;font-weight:bold;color:#17323a;">Comment régler votre cotisation sur HelloAsso</p>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 20px;">
            ${rows}
          </table>`;

  return { text: `Comment régler votre cotisation sur HelloAsso :\n\n${text}`, html };
}

// lien : le lien de paiement HelloAsso de la saison (voir reglages.js).
export function acceptanceEmail(demande, env, lien = env.HELLOASSO_URL) {
  return {
    subject: "ACCA — Votre demande d’adhésion est acceptée",
    tag: "acceptation",
    ...renderEmail(env, {
      greeting: `Bonjour ${demande.prenom},`,
      paragraphs: [
        "Votre demande d’adhésion à l’ACCA a été acceptée.",
        "Pour finaliser votre adhésion, il vous reste à régler votre cotisation sur HelloAsso, la plateforme de paiement de l’association. Cela prend quelques minutes.",
      ],
      block: stepsBlock(PAYMENT_STEPS),
      cta: { label: "Régler ma cotisation", url: lien },
    }),
  };
}

// Nom tel qu'il apparaît sur la carte : « Aïcha TESTEUSE ».
export function memberName(demande) {
  return `${demande.prenom} ${String(demande.nom).toLocaleUpperCase("fr-FR")}`;
}

// carte : { code: "ACCA-0001", lien, depuis: "26/12/2026", logo: adresse du logo (facultatif) }
export function cardEmail(demande, carte, env) {
  const name = memberName(demande);
  const label = (value) =>
    `<span style="display:block;font-size:10px;font-weight:bold;letter-spacing:0.08em;text-transform:uppercase;color:#617477;">${value}</span>`;
  const value = (text, size) =>
    `<span style="display:block;margin:1px 0 10px;font-size:${size}px;font-weight:bold;color:#17323a;">${escapeHtml(text)}</span>`;
  const logo = carte.logo
    ? `<img src="${escapeHtml(carte.logo)}" width="86" height="44" alt="ACCA" style="display:block;border:0;">`
    : '<span style="font-size:18px;font-weight:800;letter-spacing:0.08em;color:#1f7a3f;">A.C.C.A</span>';
  const html = `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:4px 0 22px;max-width:440px;background-color:#ffffff;border:1px solid #dce7e4;border-radius:14px;">
            <tr>
              <td style="padding:12px 20px 9px;border-bottom:3px solid #d3ad58;">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                  <tr>
                    <td style="vertical-align:middle;">${logo}</td>
                    <td style="vertical-align:middle;text-align:right;font-size:11px;font-weight:bold;letter-spacing:0.12em;text-transform:uppercase;color:#176b70;">Carte de membre</td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:14px 20px 4px;">
                ${label("Membre")}${value(name, 19)}
                ${label("N° de membre")}${value(carte.code, 15)}
                ${label("Membre depuis le")}${value(carte.depuis, 15)}
              </td>
            </tr>
            <tr>
              <td style="padding:6px 20px;background-color:#176b70;border-radius:0 0 13px 13px;font-size:11px;color:#ffffff;">Association Congolaise de la Côte d’Azur · Nice</td>
            </tr>
          </table>`;
  const text = `Carte de membre n° ${carte.code}\n${name}\nMembre depuis le ${carte.depuis}`;

  return {
    subject: "ACCA — Votre carte de membre",
    tag: "carte",
    ...renderEmail(env, {
      greeting: `Bonjour ${demande.prenom},`,
      paragraphs: [
        "Nous avons bien reçu votre cotisation : vous êtes désormais membre de l’Association Congolaise de la Côte d’Azur. Bienvenue !",
        "Voici votre carte de membre numérique :",
      ],
      block: { text, html },
      cta: { label: "Afficher ma carte", url: carte.lien },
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
