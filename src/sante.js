// Surveille Brevo : si la clé ne marche plus, les e-mails ne partent plus sans que personne
// ne le voie. Le résultat est gardé en base et affiché en alerte dans l'espace admin.
//
// Seules les erreurs de réglage (401, 403) déclenchent l'alerte. Une panne passagère de Brevo
// (5xx, réseau, trop de requêtes) est seulement notée dans les journaux.

const CHECK_URL = "https://api.brevo.com/v3/smtp/statistics/aggregatedReport?days=1";

function isSettingsProblem(status) {
  return status === 401 || status === 403;
}

// Traduit un refus de Brevo en consigne claire pour l'espace admin.
export function brevoProblem(status, body = "") {
  if (/unrecognised IP address/i.test(body)) {
    return "Brevo bloque les envois du site, qui passent par des adresses IP qu'il ne connaît pas. Dans Brevo, ouvrez Settings > Security et désactivez le blocage des adresses IP inconnues.";
  }
  if (status === 401) {
    return "Brevo refuse la clé API du site : elle a été supprimée ou a expiré. Il faut créer une nouvelle clé dans Brevo et l'enregistrer sur Cloudflare (voir le README du projet).";
  }
  let detail = "";
  try {
    detail = String(JSON.parse(body).message || "");
  } catch {
    detail = "";
  }
  return (
    "La clé Brevo n'a pas le droit d'envoyer les e-mails. Dans Brevo, donnez-lui la permission « Transactional email : All »." +
    (detail ? ` (Brevo : ${detail.slice(0, 160)})` : "")
  );
}

async function saveStatus(env, ok, message, now) {
  await env.DB.prepare(
    `INSERT INTO etat_services (nom, ok, message, verifie_le) VALUES ('brevo', ?, ?, ?)
     ON CONFLICT(nom) DO UPDATE SET ok = excluded.ok, message = excluded.message, verifie_le = excluded.verifie_le`
  )
    .bind(ok ? 1 : 0, message, now.toISOString())
    .run();
}

// Demande à Brevo si la clé fonctionne (simple lecture, aucun e-mail envoyé).
// Renvoie { ok: true }, { ok: false, message } (réglage à corriger) ou { ok: null, message } (passager).
export async function checkBrevo(env, now = new Date()) {
  if (!env.BREVO_API_KEY) return { ok: true, modeTest: true };

  let response;
  try {
    response = await fetch(CHECK_URL, {
      headers: { "api-key": env.BREVO_API_KEY, accept: "application/json" },
      signal: AbortSignal.timeout(10000),
    });
  } catch (error) {
    console.error("Vérification Brevo impossible", error);
    return { ok: null, message: "Brevo ne répond pas pour le moment. Réessayez dans quelques minutes." };
  }

  if (response.ok) {
    await saveStatus(env, true, "", now);
    return { ok: true };
  }
  const body = await response.text().catch(() => "");
  if (isSettingsProblem(response.status)) {
    const message = brevoProblem(response.status, body);
    await saveStatus(env, false, message, now);
    return { ok: false, message };
  }
  console.error("Vérification Brevo : réponse inattendue", response.status, body.slice(0, 200));
  return {
    ok: null,
    message: `Brevo n'a pas pu être vérifié pour le moment (code ${response.status}). Réessayez plus tard.`,
  };
}

// Appelé après chaque envoi : un refus de la clé s'affiche tout de suite dans l'admin,
// et l'alerte disparaît dès qu'un envoi repasse.
export async function noteBrevoResponse(env, status, body = "", now = new Date()) {
  if (!env.DB) return;
  try {
    if (status >= 200 && status < 300) {
      await env.DB.prepare(
        "UPDATE etat_services SET ok = 1, message = '', verifie_le = ? WHERE nom = 'brevo' AND ok = 0"
      )
        .bind(now.toISOString())
        .run();
    } else if (isSettingsProblem(status)) {
      await saveStatus(env, false, brevoProblem(status, body), now);
    }
  } catch (error) {
    console.error("État de Brevo non enregistré", error);
  }
}

// Alerte à afficher dans l'espace admin, ou null si tout va bien.
// Ne bloque jamais l'espace admin (par exemple si la migration 0002 n'a pas encore été appliquée).
export async function brevoAlert(env) {
  if (!env.BREVO_API_KEY) return null;
  try {
    const row = await env.DB.prepare("SELECT ok, message, verifie_le FROM etat_services WHERE nom = 'brevo'").first();
    return row && !row.ok ? { message: row.message, verifieLe: row.verifie_le } : null;
  } catch (error) {
    console.error("État de Brevo illisible", error);
    return null;
  }
}
