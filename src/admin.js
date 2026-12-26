// API de l'espace admin (/api/admin/...).

import { currentAdmin, login, logout } from "./auth.js";
import { cardForAdmin, getCard, issueCard, resendCard, setCardActive } from "./cartes.js";
import { toCsv } from "./csv.js";
import { decide, getDemande, resend } from "./demandes.js";
import { isTestMode } from "./emails.js";
import {
  addMember,
  changePassword,
  forgotPassword,
  listTeam,
  removeMember,
  resendMemberLink,
  setPasswordWithLink,
} from "./equipe.js";
import { fail, isSameOrigin, json, readJson } from "./http.js";
import { getHelloassoSetting, saveHelloassoSetting } from "./reglages.js";
import { brevoAlert, checkBrevo } from "./sante.js";
import { parisToday } from "./validation.js";

const LIST_QUERY = `SELECT d.id, d.cree_le, d.prenom, d.nom, d.email, d.ville, d.statut,
    d.mail_confirmation, d.decision_notifiee, d.decide_par,
    c.numero AS carte_numero, c.envoi AS carte_envoi, c.active AS carte_active
  FROM demandes d LEFT JOIN cartes c ON c.demande_id = d.id
  ORDER BY d.cree_le DESC LIMIT 5000`;

const EXPORT_QUERY = `SELECT d.*, c.numero AS carte_numero, c.cotisation_le AS carte_cotisation_le,
    c.envoi AS carte_envoi, c.active AS carte_active
  FROM demandes d LEFT JOIN cartes c ON c.demande_id = d.id
  ORDER BY d.cree_le`;

export async function handleAdmin(request, env, url) {
  const path = url.pathname.slice("/api/admin".length);
  const method = request.method;

  // Toute action qui modifie quelque chose doit venir du site lui-même.
  if (method !== "GET" && !isSameOrigin(request)) {
    return fail(403, "forbidden", "Requête refusée.");
  }

  // Accessibles sans être connecté.
  if (method === "POST") {
    if (path === "/connexion") return login(request, env);
    if (path === "/deconnexion") return logout(request, env);
    if (path === "/mot-de-passe-oublie") return forgotPassword(request, env);
    if (path === "/definir-mot-de-passe") return setPasswordWithLink(request, env);
  }

  const admin = await currentAdmin(request, env);
  if (!admin) return fail(401, "unauthenticated", "Connectez-vous pour continuer.");

  if (path === "/moi" && method === "GET") {
    return json({
      ok: true,
      id: admin.id,
      nom: admin.nom,
      email: admin.email,
      modeTest: isTestMode(env),
      alerteEmail: await brevoAlert(env),
    });
  }
  if (path === "/brevo/verifier" && method === "POST") {
    const resultat = await checkBrevo(env);
    return json({ ok: true, resultat, alerteEmail: await brevoAlert(env) });
  }
  if (path === "/compte/mot-de-passe" && method === "POST") return changePassword(request, env, admin);

  if (path === "/reglages/helloasso" && method === "GET") return getHelloassoSetting(env);
  if (path === "/reglages/helloasso" && method === "POST") return saveHelloassoSetting(request, env, admin);

  if (path === "/equipe" && method === "GET") return listTeam(env, admin);
  if (path === "/equipe" && method === "POST") return addMember(request, env, admin);
  const member = /^\/equipe\/(\d+)(\/lien)?$/.exec(path);
  if (member) {
    const id = Number(member[1]);
    if (member[2] && method === "POST") return resendMemberLink(request, env, admin, id);
    if (!member[2] && method === "DELETE") return removeMember(env, admin, id);
  }

  if (path === "/demandes" && method === "GET") {
    const { results } = await env.DB.prepare(LIST_QUERY).all();
    return json({ ok: true, demandes: results });
  }

  if (path === "/export.csv" && method === "GET") {
    const { results } = await env.DB.prepare(EXPORT_QUERY).all();
    const day = parisToday()
      .map((part) => String(part).padStart(2, "0"))
      .join("-");
    return new Response(toCsv(results), {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="demandes-acca-${day}.csv"`,
        "cache-control": "no-store",
      },
    });
  }

  const match = /^\/demandes\/(\d+)(\/decision|\/renvoyer|\/carte|\/carte\/renvoyer|\/carte\/etat)?$/.exec(path);
  if (match) {
    const id = Number(match[1]);
    const action = match[2] || "";
    // Réponse commune : la demande à jour, avec sa carte de membre.
    const reply = () => sendDemandeWithCard(env, id, url.origin);

    if (!action && method === "GET") return reply();

    if (method === "POST" && action === "/carte") {
      return (await issueCard(env, admin, id, url.origin)) || reply();
    }
    if (method === "POST" && action === "/carte/renvoyer") {
      return (await resendCard(env, id, url.origin)) || reply();
    }
    if (method === "POST" && action === "/carte/etat") {
      return (await setCardActive(env, id, await readJson(request))) || reply();
    }

    if (!action && method === "DELETE") {
      const result = await env.DB.prepare("DELETE FROM demandes WHERE id = ?").bind(id).run();
      if (!result.meta.changes) return fail(404, "not_found", "Cette demande n'existe plus.");
      return json({ ok: true });
    }

    if (action === "/decision" && method === "POST") {
      const error = await decide(env, admin, id, await readJson(request));
      return error || reply();
    }

    if (action === "/renvoyer" && method === "POST") {
      const body = await readJson(request);
      const error = await resend(env, id, body && body.type);
      return error || reply();
    }
  }

  return fail(404, "not_found", "Adresse inconnue.");
}

async function sendDemandeWithCard(env, id, origin) {
  const demande = await getDemande(env, id);
  if (!demande) return fail(404, "not_found", "Cette demande n'existe plus.");
  const carte = cardForAdmin(await getCard(env, id), origin);
  return json({ ok: true, demande: { ...demande, carte } });
}
