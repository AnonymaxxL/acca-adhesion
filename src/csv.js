// Export du registre en CSV, lisible directement par Excel (séparateur « ; », UTF-8 avec BOM).

import { cardCode } from "./cartes.js";
import { parisDateTime } from "./http.js";

const COLUMNS = [
  ["Créée le", (d) => dateCell(d.cree_le)],
  ["Prénom", (d) => d.prenom],
  ["Nom", (d) => d.nom],
  ["Date de naissance", (d) => d.naissance],
  ["Situation", (d) => d.situation],
  ["Autre situation", (d) => d.situation_autre],
  ["Adresse e-mail", (d) => d.email],
  ["Téléphone", (d) => d.telephone],
  ["Adresse", (d) => d.adresse],
  ["Code postal", (d) => d.code_postal],
  ["Ville", (d) => d.ville],
  ["Motivation", (d) => d.motivation],
  ["Connu par", (d) => d.connu],
  ["Autre origine", (d) => d.connu_autre],
  ["Participation", (d) => d.participation],
  ["Autre participation", (d) => d.participation_autre],
  ["Statuts acceptés", (d) => yesNo(d.statuts_acceptes)],
  ["Droits civiques", (d) => yesNo(d.droits_civiques)],
  ["Consentement données", (d) => yesNo(d.consentement_donnees)],
  ["Newsletter", (d) => yesNo(d.newsletter)],
  ["Statut", (d) => d.statut],
  ["Motif du refus", (d) => d.motif_refus],
  ["Mail envoyé (confirmation)", (d) => d.mail_confirmation],
  ["Mail envoyé (secrétariat)", (d) => d.mail_secretariat],
  ["Décision notifiée", (d) => d.decision_notifiee],
  ["Décidée le", (d) => dateCell(d.decide_le)],
  ["Décidée par", (d) => d.decide_par],
  ["N° de membre", (d) => (d.carte_numero ? cardCode(d.carte_numero) : "")],
  ["Cotisation reçue le", (d) => dateCell(d.carte_cotisation_le)],
  ["Carte envoyée", (d) => d.carte_envoi],
  ["Carte", (d) => (d.carte_numero ? (d.carte_active ? "Active" : "Désactivée") : "")],
];

function yesNo(value) {
  return value ? "Oui" : "Non";
}

function dateCell(iso) {
  return iso ? parisDateTime(new Date(iso)) : "";
}

// Une cellule qui commence par = + - @ serait lue comme une formule par Excel.
export function csvCell(value) {
  let text = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
  return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(demandes) {
  const lines = [COLUMNS.map(([title]) => csvCell(title)).join(";")];
  for (const demande of demandes) {
    lines.push(COLUMNS.map(([, read]) => csvCell(read(demande))).join(";"));
  }
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}
