// Connexion à l'espace admin : mots de passe chiffrés (PBKDF2) et sessions.

import { countAttempts, recordAttempt } from "./demandes.js";
import { fail, getCookie, json, readJson, sha256Hex } from "./http.js";

// 100 000 tours : le maximum accepté par Cloudflare Workers.
export const PBKDF2_ITERATIONS = 100000;
const SESSION_HOURS = 12;
const MAX_LOGIN_FAILURES = 5; // par adresse, sur 15 minutes
export const SESSION_COOKIE = "acca_session";

function toBase64(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(text) {
  return Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
}

async function pbkdf2(password, salt, iterations) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    key,
    256
  );
  return new Uint8Array(bits);
}

// Format : pbkdf2$tours$sel$empreinte (même format que scripts/creer-admin.mjs).
export async function hashPassword(password, salt = crypto.getRandomValues(new Uint8Array(16))) {
  const hash = await pbkdf2(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${toBase64(salt)}$${toBase64(hash)}`;
}

function sameBytes(a, b) {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
  return difference === 0;
}

export async function verifyPassword(password, stored) {
  const parts = String(stored || "").split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2") return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > PBKDF2_ITERATIONS) return false;
  const hash = await pbkdf2(password, fromBase64(parts[2]), iterations);
  return sameBytes(hash, fromBase64(parts[3]));
}

export const MIN_PASSWORD_LENGTH = 10;

// Renvoie un message si le mot de passe ne convient pas, sinon "".
export function passwordProblem(password) {
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    return `Le mot de passe doit faire au moins ${MIN_PASSWORD_LENGTH} caractères.`;
  }
  if (password.length > 200) return "Le mot de passe est trop long.";
  return "";
}

export function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return toBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function sessionCookie(token, maxAgeSeconds) {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAgeSeconds}`;
}

// Renvoie l'admin connecté ({ id, email, nom, session }) ou null.
export async function currentAdmin(request, env) {
  const token = getCookie(request, SESSION_COOKIE);
  if (!token) return null;
  return env.DB.prepare(
    `SELECT admins.id, admins.email, admins.nom, sessions.jeton AS session FROM sessions
     JOIN admins ON admins.id = sessions.admin_id
     WHERE sessions.jeton = ? AND sessions.expire_le > ?`
  )
    .bind(await sha256Hex(token), new Date().toISOString())
    .first();
}

// POST /api/admin/connexion
export async function login(request, env) {
  const body = await readJson(request);
  const email = String((body && body.email) || "").trim().toLowerCase();
  const password = String((body && body.motDePasse) || "");
  if (!email || !password) {
    return fail(400, "invalid", "Indiquez votre adresse e-mail et votre mot de passe.");
  }

  const attemptKey = "connexion:" + email;
  const since = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  if ((await countAttempts(env, attemptKey, since)) >= MAX_LOGIN_FAILURES) {
    return fail(429, "rate_limited", "Trop d'essais. Réessayez dans 15 minutes.");
  }

  const admin = await env.DB.prepare("SELECT id, nom, mot_de_passe FROM admins WHERE email = ?")
    .bind(email)
    .first();
  // Même calcul quand le compte n'existe pas : la durée ne trahit pas les adresses connues.
  const valid = await verifyPassword(
    password,
    admin ? admin.mot_de_passe : `pbkdf2$${PBKDF2_ITERATIONS}$AAAAAAAAAAAAAAAAAAAAAA==$AAAA`
  );
  if (!admin || !valid) {
    await recordAttempt(env, attemptKey);
    return fail(401, "invalid_credentials", "Adresse e-mail ou mot de passe incorrect.");
  }

  const token = randomToken();
  const now = new Date();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sessions WHERE expire_le < ?").bind(now.toISOString()),
    env.DB.prepare("INSERT INTO sessions (jeton, admin_id, expire_le) VALUES (?, ?, ?)").bind(
      await sha256Hex(token),
      admin.id,
      new Date(now.getTime() + SESSION_HOURS * 3600 * 1000).toISOString()
    ),
  ]);

  return json({ ok: true, nom: admin.nom }, 200, {
    "set-cookie": sessionCookie(token, SESSION_HOURS * 3600),
  });
}

// POST /api/admin/deconnexion
export async function logout(request, env) {
  const token = getCookie(request, SESSION_COOKIE);
  if (token) {
    await env.DB.prepare("DELETE FROM sessions WHERE jeton = ?").bind(await sha256Hex(token)).run();
  }
  return json({ ok: true }, 200, { "set-cookie": sessionCookie("", 0) });
}
