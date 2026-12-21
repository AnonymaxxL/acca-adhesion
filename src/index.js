// Point d'entrée du site de l'ACCA sur Cloudflare Workers.

import { handleAdmin } from "./admin.js";
import { formIsOpen, submitApplication } from "./demandes.js";
import { escapeHtml, fail, withSecurityHeaders } from "./http.js";

export default {
  async fetch(request, env, ctx) {
    try {
      return withSecurityHeaders(await route(request, env, ctx));
    } catch (error) {
      console.error(error);
      return withSecurityHeaders(
        fail(500, "server_error", "Une erreur inattendue est survenue. Veuillez réessayer plus tard.")
      );
    }
  },
};

async function route(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname;

  if ((path === "/" || path === "/index.html") && request.method === "GET") {
    return publicForm(request, env);
  }
  if (path === "/api/demandes") {
    if (request.method !== "POST") return fail(405, "method", "Méthode non autorisée.");
    return submitApplication(request, env, ctx);
  }
  if (path.startsWith("/api/admin/")) return handleAdmin(request, env, url);
  if (path.startsWith("/api/")) return fail(404, "not_found", "Adresse inconnue.");

  return env.ASSETS.fetch(request);
}

// Page du formulaire : on y place les liens des statuts et de la notice,
// comme le faisait le modèle Apps Script (<?= statutesUrl ?>).
async function publicForm(request, env) {
  if (!formIsOpen(env)) return closedPage();

  const asset = await env.ASSETS.fetch(new Request(new URL("/", request.url)));
  const page = new HTMLRewriter()
    .on("#statutsLink", {
      element(el) {
        el.setAttribute("href", env.STATUTES_URL);
      },
    })
    .on("#privacyLink", {
      element(el) {
        el.setAttribute("href", env.PRIVACY_NOTICE_URL);
      },
    })
    .on("#app", {
      element(el) {
        el.setAttribute("data-contact", env.SECRETARY_EMAIL || "");
      },
    })
    .transform(asset);

  const response = new Response(page.body, page);
  response.headers.delete("etag");
  response.headers.set("cache-control", "no-cache");
  return response;
}

function closedPage() {
  const title = "Demande d'adhésion – ACCA";
  const html =
    '<!doctype html><html lang="fr"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    `<title>${escapeHtml(title)}</title><link rel="stylesheet" href="/style.css"></head>` +
    '<body><main class="card"><h1>Le formulaire n\'est pas encore ouvert</h1>' +
    '<p class="step-intro">Aucune donnée ne peut être envoyée pour le moment. ' +
    "La notice de confidentialité et les statuts seront mis à disposition avant l'ouverture.</p>" +
    "</main></body></html>";
  return new Response(html, {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" },
  });
}
