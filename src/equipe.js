// Comptes de l'espace admin : équipe, invitations, mot de passe oublié ou changé.
// L'association gère ses comptes seule, sans passer par un développeur.

import { hashPassword, passwordProblem, randomToken, verifyPassword } from "./auth.js";
import { countAttempts, recordAttempt } from "./demandes.js";
import { invitationEmail, resetEmail, sendEmail } from "./emails.js";
import { fail, json, readJson, sha256Hex } from "./http.js";
import { cleanText, validEmail } from "./validation.js";

const LINK_HOURS = { invitation: 72, reinitialisation: 1 };

function hoursFromNow(hours) {
  return new Date(Date.now() + hours * 3600 * 1000).toISOString();
}

// Crée un lien à usage unique (les anciens liens du compte ne marchent plus).
async function createLink(env, request, adminId, objet) {
  const token = randomToken();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM jetons WHERE admin_id = ?").bind(adminId),
    env.DB.prepare("INSERT INTO jetons (jeton, admin_id, objet, expire_le) VALUES (?, ?, ?, ?)").bind(
      await sha256Hex(token),
      adminId,
      objet,
      hoursFromNow(LINK_HOURS[objet])
    ),
  ]);
  // Le jeton est placé après « # » : il n'est jamais envoyé au serveur ni gardé dans les journaux.
  return new URL(`/admin/#jeton=${token}`, request.url).toString();
}

// Envoie l'e-mail d'invitation ou de nouveau mot de passe. Renvoie le lien et le résultat.
async function sendLink(env, request, member, invitePar) {
  const objet = member.mot_de_passe ? "reinitialisation" : "invitation";
  const lien = await createLink(env, request, member.id, objet);
  const message =
    objet === "invitation"
      ? invitationEmail({ nom: member.nom, invitePar, lien }, env)
      : resetEmail({ nom: member.nom, lien }, env);
  try {
    const mode = await sendEmail(env, member.email, message);
    return { lien, envoye: true, modeTest: mode === "test" };
  } catch (error) {
    console.error("Lien de mot de passe non envoyé", error);
    return { lien, envoye: false, modeTest: false };
  }
}

// POST /api/admin/mot-de-passe-oublie  (sans connexion)
export async function forgotPassword(request, env) {
  const body = await readJson(request);
  const email = cleanText(body && body.email, 254).toLowerCase();
  const done = json({
    ok: true,
    message: "Si un compte existe pour cette adresse, un e-mail avec un lien vient de lui être envoyé.",
  });
  if (!validEmail(email)) return done;

  const ipKey = "oubli-ip:" + (await sha256Hex(request.headers.get("cf-connecting-ip") || "local"));
  const emailKey = "oubli:" + email;
  const since = new Date(Date.now() - 3600 * 1000).toISOString();
  if ((await countAttempts(env, emailKey, since)) >= 3 || (await countAttempts(env, ipKey, since)) >= 10) {
    return fail(429, "rate_limited", "Trop de demandes. Réessayez dans une heure.");
  }
  await recordAttempt(env, emailKey);
  await recordAttempt(env, ipKey);

  const member = await env.DB.prepare("SELECT id, nom, email, mot_de_passe FROM admins WHERE email = ?")
    .bind(email)
    .first();
  // Même réponse qu'il existe ou non : on ne révèle pas quelles adresses ont un compte.
  if (member) await sendLink(env, request, member, member.nom);
  return done;
}

// POST /api/admin/definir-mot-de-passe  (sans connexion, avec le lien reçu)
export async function setPasswordWithLink(request, env) {
  const body = await readJson(request);
  const token = String((body && body.jeton) || "");
  const password = body && body.motDePasse;
  const problem = passwordProblem(password);
  if (problem) return fail(400, "invalid", problem);

  const link = token
    ? await env.DB.prepare(
        `SELECT jetons.admin_id, admins.email FROM jetons JOIN admins ON admins.id = jetons.admin_id
         WHERE jetons.jeton = ? AND jetons.expire_le > ?`
      )
        .bind(await sha256Hex(token), new Date().toISOString())
        .first()
    : null;
  if (!link) {
    return fail(
      400,
      "invalid_link",
      "Ce lien n'est plus valable (déjà utilisé ou expiré). Demandez-en un nouveau avec « Mot de passe oublié »."
    );
  }

  await env.DB.batch([
    env.DB.prepare("UPDATE admins SET mot_de_passe = ? WHERE id = ?").bind(await hashPassword(password), link.admin_id),
    env.DB.prepare("DELETE FROM jetons WHERE admin_id = ?").bind(link.admin_id),
    env.DB.prepare("DELETE FROM sessions WHERE admin_id = ?").bind(link.admin_id),
  ]);
  return json({ ok: true, email: link.email });
}

// POST /api/admin/compte/mot-de-passe  (connecté)
export async function changePassword(request, env, admin) {
  const body = await readJson(request);
  const current = String((body && body.actuel) || "");
  const next = body && body.nouveau;
  const problem = passwordProblem(next);
  if (problem) return fail(400, "invalid", problem);

  const row = await env.DB.prepare("SELECT mot_de_passe FROM admins WHERE id = ?").bind(admin.id).first();
  if (!row || !(await verifyPassword(current, row.mot_de_passe))) {
    return fail(400, "invalid", "Le mot de passe actuel est incorrect.");
  }
  // Les autres appareils connectés sont déconnectés ; celui-ci reste connecté.
  await env.DB.batch([
    env.DB.prepare("UPDATE admins SET mot_de_passe = ? WHERE id = ?").bind(await hashPassword(next), admin.id),
    env.DB.prepare("DELETE FROM sessions WHERE admin_id = ? AND jeton <> ?").bind(admin.id, admin.session),
  ]);
  return json({ ok: true });
}

// GET /api/admin/equipe
export async function listTeam(env, admin) {
  const { results } = await env.DB.prepare(
    "SELECT id, nom, email, cree_le, mot_de_passe <> '' AS actif FROM admins ORDER BY nom COLLATE NOCASE"
  ).all();
  return json({ ok: true, moi: admin.id, equipe: results.map((m) => ({ ...m, actif: Boolean(m.actif) })) });
}

// POST /api/admin/equipe  : invite une nouvelle personne
export async function addMember(request, env, admin) {
  const body = await readJson(request);
  const nom = cleanText(body && body.nom, 100);
  const email = cleanText(body && body.email, 254).toLowerCase();
  if (nom.length < 2) return fail(400, "invalid", "Indiquez le nom de la personne.");
  if (!validEmail(email)) return fail(400, "invalid", "Indiquez une adresse e-mail valide.");

  let member;
  try {
    member = await env.DB.prepare(
      "INSERT INTO admins (email, nom, mot_de_passe, cree_le) VALUES (?, ?, '', ?) RETURNING id, nom, email, mot_de_passe"
    )
      .bind(email, nom, new Date().toISOString())
      .first();
  } catch (error) {
    if (/UNIQUE constraint failed/i.test(String(error && error.message))) {
      return fail(409, "duplicate", "Cette adresse a déjà un compte.");
    }
    throw error;
  }
  const result = await sendLink(env, request, member, admin.nom);
  return json({ ok: true, ...result });
}

// POST /api/admin/equipe/:id/lien  : renvoie une invitation ou un lien de nouveau mot de passe
export async function resendMemberLink(request, env, admin, id) {
  const member = await env.DB.prepare("SELECT id, nom, email, mot_de_passe FROM admins WHERE id = ?")
    .bind(id)
    .first();
  if (!member) return fail(404, "not_found", "Ce compte n'existe plus.");
  const result = await sendLink(env, request, member, admin.nom);
  return json({ ok: true, ...result });
}

// DELETE /api/admin/equipe/:id
export async function removeMember(env, admin, id) {
  if (id === admin.id) {
    return fail(400, "invalid", "Vous ne pouvez pas retirer votre propre compte.");
  }
  const result = await env.DB.prepare("DELETE FROM admins WHERE id = ?").bind(id).run();
  if (!result.meta.changes) return fail(404, "not_found", "Ce compte n'existe plus.");
  return json({ ok: true });
}
