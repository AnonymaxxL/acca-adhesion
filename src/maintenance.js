// Entretien automatique, lancé chaque nuit par Cloudflare (voir [triggers] dans wrangler.toml).

import { checkBrevo } from "./sante.js";

// La notice de confidentialité promet : demandes refusées conservées un an après la décision.
export async function dailyMaintenance(env, now = new Date()) {
  const oneYearAgo = new Date(now);
  oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);
  const oneDayAgo = new Date(now.getTime() - 24 * 3600 * 1000);

  const [refused, sessions, links, attempts] = await env.DB.batch([
    env.DB.prepare(
      "DELETE FROM demandes WHERE statut = 'Refusé' AND decide_le IS NOT NULL AND decide_le < ?"
    ).bind(oneYearAgo.toISOString()),
    env.DB.prepare("DELETE FROM sessions WHERE expire_le < ?").bind(now.toISOString()),
    env.DB.prepare("DELETE FROM jetons WHERE expire_le < ?").bind(now.toISOString()),
    env.DB.prepare("DELETE FROM tentatives WHERE cree_le < ?").bind(oneDayAgo.toISOString()),
  ]);

  const summary = {
    demandesRefuseesSupprimees: refused.meta.changes,
    sessionsExpirees: sessions.meta.changes,
    liensExpires: links.meta.changes,
    compteursEffaces: attempts.meta.changes,
  };

  // Vérifie que Brevo accepte toujours la clé : sinon, alerte dans l'espace admin.
  try {
    const brevo = await checkBrevo(env, now);
    summary.brevo = brevo.modeTest ? "mode test" : brevo.ok === true ? "ok" : brevo.message;
  } catch (error) {
    console.error("Vérification Brevo en échec", error);
    summary.brevo = "vérification impossible";
  }
  console.log("Entretien de la nuit :", JSON.stringify(summary));
  return summary;
}
