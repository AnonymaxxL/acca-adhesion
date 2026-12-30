// Point d'entrée du site de l'ACCA sur Cloudflare Workers.

import { handleAdmin } from "./admin.js";
import { CARD_PATH, PDF_PATH, PHOTO_PATH, cardPage, cardPdfDownload, cardPhoto } from "./cartes.js";
import { formIsOpen, submitApplication } from "./demandes.js";
import { escapeHtml, fail, withSecurityHeaders } from "./http.js";
import { dailyMaintenance } from "./maintenance.js";

// Pages où le serveur place l'adresse e-mail de l'ACCA et les liens des documents.
const PAGES = new Set(["/", "/index.html", "/confidentialite", "/mentions-legales"]);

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

  async scheduled(controller, env, ctx) {
    ctx.waitUntil(dailyMaintenance(env));
  },
};

async function route(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname;

  if (PAGES.has(path) && request.method === "GET") return page(request, env, path);
  if (path === "/api/demandes") {
    if (request.method !== "POST") return fail(405, "method", "Méthode non autorisée.");
    return submitApplication(request, env, ctx);
  }
  if (path.startsWith("/api/admin/")) return handleAdmin(request, env, url);
  if (path.startsWith("/api/")) return fail(404, "not_found", "Adresse inconnue.");

  const card = CARD_PATH.exec(path);
  if (card && request.method === "GET") return cardPage(env, card[1], url.origin);
  const photo = PHOTO_PATH.exec(path);
  if (photo) return cardPhoto(request, env, photo[1]);
  const pdf = PDF_PATH.exec(path);
  if (pdf && request.method === "GET") return cardPdfDownload(env, pdf[1], url.origin);

  return env.ASSETS.fetch(request);
}

// L'adresse e-mail n'est écrite qu'à un seul endroit (ACCA_EMAIL dans wrangler.toml) :
// le serveur la place dans chaque élément marqué data-email.
async function page(request, env, path) {
  const isForm = path === "/" || path === "/index.html";
  if (isForm && !formIsOpen(env)) return closedPage(env);

  const asset = await env.ASSETS.fetch(new Request(new URL(isForm ? "/" : path, request.url)));
  if (!asset.ok) return asset;

  const email = env.ACCA_EMAIL || "";
  const rewritten = new HTMLRewriter()
    .on("[data-email]", {
      element(el) {
        el.setInnerContent(email);
        if (el.tagName === "a") el.setAttribute("href", `mailto:${email}`);
      },
    })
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
    .transform(asset);

  const response = new Response(rewritten.body, rewritten);
  response.headers.delete("etag");
  response.headers.set("cache-control", "no-cache");
  return response;
}

function closedPage(env) {
  const email = escapeHtml(env.ACCA_EMAIL || "");
  const html =
    '<!doctype html><html lang="fr"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    "<title>Demande d'adhésion – ACCA</title>" +
    '<link rel="stylesheet" href="/style.css"></head>' +
    '<body><main class="card"><h1>Le formulaire n\'est pas encore ouvert</h1>' +
    '<p class="step-intro">Aucune donnée ne peut être envoyée pour le moment. ' +
    "La notice de confidentialité et les statuts seront mis à disposition avant l'ouverture.</p>" +
    (email ? `<p class="step-intro">Contact : <a href="mailto:${email}">${email}</a></p>` : "") +
    "</main></body></html>";
  return new Response(html, {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" },
  });
}
