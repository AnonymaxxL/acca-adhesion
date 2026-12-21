// API de l'espace admin (/api/admin/...). Tout est réservé aux comptes connectés.

import { currentAdmin, login, logout } from "./auth.js";
import { toCsv } from "./csv.js";
import { decide, getDemande, resend } from "./demandes.js";
import { isTestMode } from "./emails.js";
import { fail, isSameOrigin, json, readJson } from "./http.js";
import { parisToday } from "./validation.js";

const LIST_COLUMNS =
  "id, cree_le, prenom, nom, email, ville, statut, mail_confirmation, decision_notifiee, decide_par";

export async function handleAdmin(request, env, url) {
  const path = url.pathname.slice("/api/admin".length);
  const method = request.method;

  // Toute action qui modifie quelque chose doit venir du site lui-même.
  if (method !== "GET" && !isSameOrigin(request)) {
    return fail(403, "forbidden", "Requête refusée.");
  }

  if (path === "/connexion" && method === "POST") return login(request, env);
  if (path === "/deconnexion" && method === "POST") return logout(request, env);

  const admin = await currentAdmin(request, env);
  if (!admin) return fail(401, "unauthenticated", "Connectez-vous pour continuer.");

  if (path === "/moi" && method === "GET") {
    return json({ ok: true, nom: admin.nom, email: admin.email, modeTest: isTestMode(env) });
  }

  if (path === "/demandes" && method === "GET") {
    const { results } = await env.DB.prepare(
      `SELECT ${LIST_COLUMNS} FROM demandes ORDER BY cree_le DESC LIMIT 5000`
    ).all();
    return json({ ok: true, demandes: results });
  }

  if (path === "/export.csv" && method === "GET") {
    const { results } = await env.DB.prepare("SELECT * FROM demandes ORDER BY cree_le").all();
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

  const match = /^\/demandes\/(\d+)(\/decision|\/renvoyer)?$/.exec(path);
  if (match) {
    const id = Number(match[1]);
    const action = match[2] || "";

    if (!action && method === "GET") return sendDemande(env, id);

    if (!action && method === "DELETE") {
      const result = await env.DB.prepare("DELETE FROM demandes WHERE id = ?").bind(id).run();
      if (!result.meta.changes) return fail(404, "not_found", "Cette demande n'existe plus.");
      return json({ ok: true });
    }

    if (action === "/decision" && method === "POST") {
      const error = await decide(env, admin, id, await readJson(request));
      return error || sendDemande(env, id);
    }

    if (action === "/renvoyer" && method === "POST") {
      const body = await readJson(request);
      const error = await resend(env, id, body && body.type);
      return error || sendDemande(env, id);
    }
  }

  return fail(404, "not_found", "Adresse inconnue.");
}

async function sendDemande(env, id) {
  const demande = await getDemande(env, id);
  if (!demande) return fail(404, "not_found", "Cette demande n'existe plus.");
  return json({ ok: true, demande });
}
