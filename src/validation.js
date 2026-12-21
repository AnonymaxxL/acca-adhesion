// Vérifications d'une demande d'adhésion : mêmes règles que Code.gs (Apps Script).

export const SITUATIONS = [
  "Étudiant(e)",
  "Salarié(e)",
  "Indépendant(e) / entrepreneur",
  "En recherche d'emploi",
  "Retraité(e)",
  "Autre",
];

export const ORIGINES = [
  "Par un proche ou un membre",
  "Réseaux sociaux",
  "Lors d'un événement",
  "Autre",
];

export const PARTICIPATIONS = [
  "Bénévolat",
  "Organisation d'événements",
  "Entraide et solidarité",
  "Communication et réseaux sociaux",
  "Autre",
];

// Temps minimum pour remplir le formulaire : en dessous, c'est un robot.
export const MIN_FILL_MS = 1200;

export function failure(code, message) {
  return { ok: false, code, message };
}

// Nettoie un texte reçu. Trop long : renvoie "" (comme text_ dans Code.gs).
export function cleanText(value, maxLength) {
  if (typeof value !== "string") return "";
  const cleaned = value
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .trim();
  return cleaned.length <= maxLength ? cleaned : "";
}

export function isChecked(value) {
  return value === true || value === "on" || value === "true";
}

// Date du jour à Paris, sous la forme [année, mois, jour].
export function parisToday(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  return parts.split("-").map(Number);
}

export function validBirthDate(value, now = new Date()) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1900 || month < 1 || month > 12 || day < 1 || day > 31) return false;

  const birth = new Date(Date.UTC(year, month - 1, day));
  if (
    birth.getUTCFullYear() !== year ||
    birth.getUTCMonth() !== month - 1 ||
    birth.getUTCDate() !== day
  ) {
    return false;
  }

  const [todayYear, todayMonth, todayDay] = parisToday(now);
  if (year > todayYear) return false;

  let age = todayYear - year;
  if (todayMonth < month || (todayMonth === month && todayDay < day)) age--;
  return age >= 18;
}

export function validEmail(value) {
  if (value.length > 254) return false;
  const parts = value.split("@");
  if (parts.length !== 2) return false;

  const local = parts[0];
  if (
    !local ||
    local.length > 64 ||
    local.startsWith(".") ||
    local.endsWith(".") ||
    local.includes("..") ||
    !/^[A-Z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Z0-9!#$%&'*+/=?^_`{|}~-]+)*$/i.test(local)
  ) {
    return false;
  }

  const labels = parts[1].split(".");
  if (labels.length < 2 || labels[labels.length - 1].length < 2) return false;
  return labels.every(
    (label) =>
      label.length >= 1 &&
      label.length <= 63 &&
      /^[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?$/i.test(label)
  );
}

function validChoice(value, list) {
  return value === "" || list.includes(value);
}

// Renvoie { ok: true, data } ou { ok: false, code, message }.
export function validateApplication(payload, now = new Date()) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return failure("invalid", "Les données reçues ne sont pas valides.");
  }

  const data = {
    prenom: cleanText(payload.prenom, 100),
    nom: cleanText(payload.nom, 100),
    naissance: cleanText(payload.naissance, 10),
    situation: cleanText(payload.situation, 80),
    situationAutre: cleanText(payload.situationAutre, 150),
    email: cleanText(payload.email, 254).toLowerCase(),
    telephone: cleanText(payload.telephone, 30),
    adresse: cleanText(payload.adresse, 200),
    cp: cleanText(payload.cp, 20),
    ville: cleanText(payload.ville, 100),
    motivation: cleanText(payload.motivation, 1000),
    connu: cleanText(payload.connu, 80),
    connuAutre: cleanText(payload.connuAutre, 150),
    participationAutre: cleanText(payload.participationAutre, 150),
    accepteStatuts: isChecked(payload.accepteStatuts),
    droitsCiviques: isChecked(payload.droitsCiviques),
    consentDonnees: isChecked(payload.consentDonnees),
    newsletter: isChecked(payload.newsletter),
  };

  if (data.prenom.length < 2) return failure("invalid", "Indiquez un prénom valide.");
  if (data.nom.length < 2) return failure("invalid", "Indiquez un nom valide.");
  if (!validBirthDate(data.naissance, now)) {
    return failure("invalid", "Vous devez avoir au moins 18 ans et indiquer une date de naissance valide.");
  }
  if (!validChoice(data.situation, SITUATIONS)) {
    return failure("invalid", "La situation choisie n’est pas valide.");
  }
  if (data.situation === "Autre" && !data.situationAutre) {
    return failure("invalid", "Précisez votre situation.");
  }
  if (!validEmail(data.email)) return failure("invalid", "Indiquez une adresse e-mail valide.");
  if (!/^\+?\d{8,15}$/.test(data.telephone.replace(/[\s.\-()]/g, ""))) {
    return failure("invalid", "Indiquez un numéro de téléphone valide.");
  }
  if (data.adresse.length < 5) return failure("invalid", "Indiquez votre adresse.");
  if (!/^[A-Za-z0-9][A-Za-z0-9 -]{0,19}$/.test(data.cp)) {
    return failure(
      "invalid",
      "Indiquez un code postal valide (lettres, chiffres, espaces et tirets uniquement)."
    );
  }
  if (data.ville.length < 2) return failure("invalid", "Indiquez votre ville.");
  if (data.motivation.length < 15) {
    return failure("invalid", "La motivation doit contenir au moins 15 caractères.");
  }
  if (!validChoice(data.connu, ORIGINES)) {
    return failure("invalid", "La réponse sur l’origine de votre connaissance de l’ACCA n’est pas valide.");
  }
  if (data.connu === "Autre" && !data.connuAutre) {
    return failure("invalid", "Précisez comment vous avez connu l'ACCA.");
  }

  const rawParticipation = Array.isArray(payload.participation)
    ? payload.participation
    : payload.participation
      ? [payload.participation]
      : [];
  data.participation = [];
  for (const raw of rawParticipation) {
    const choice = cleanText(raw, 80);
    if (!PARTICIPATIONS.includes(choice)) {
      return failure("invalid", "Une participation choisie n’est pas valide.");
    }
    if (!data.participation.includes(choice)) data.participation.push(choice);
  }
  if (data.participation.includes("Autre") && !data.participationAutre) {
    return failure("invalid", "Précisez votre autre mode de participation.");
  }

  if (!data.accepteStatuts) {
    return failure("invalid", "Vous devez accepter les statuts pour continuer.");
  }
  if (!data.droitsCiviques) {
    return failure("invalid", "La déclaration sur les droits civiques est obligatoire.");
  }
  if (!data.consentDonnees) {
    return failure("invalid", "Votre accord est nécessaire pour traiter la demande.");
  }

  // Les champs « Autre, précisez » ne sont gardés que si « Autre » est choisi.
  if (data.situation !== "Autre") data.situationAutre = "";
  if (data.connu !== "Autre") data.connuAutre = "";
  if (!data.participation.includes("Autre")) data.participationAutre = "";

  return { ok: true, data };
}
