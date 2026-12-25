import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { defineSecret } from "firebase-functions/params";
import { HttpsError } from "firebase-functions/v2/https";
import { authAdmin, db, requireCaller } from "./shared.js";

export const lichessTokenKey = defineSecret("LICHESS_TOKEN_ENCRYPTION_KEY");
const LICHESS_ORIGIN = "https://lichess.org";
const TOKEN_PATH = (uid) => `serverSecrets/lichessTokens/${uid}`;

function encryptionKey() {
  const raw = String(lichessTokenKey.value() || "").trim();
  const key = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, "hex") : Buffer.from(raw, "base64");
  if (key.length !== 32) throw new HttpsError("failed-precondition", "Lichess token encryption is not configured.");
  return key;
}

function encryptToken(token) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return { version: 1, iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), ciphertext: ciphertext.toString("base64") };
}

function decryptToken(record) {
  if (record?.version !== 1) throw new HttpsError("internal", "Stored Lichess authorization is invalid.");
  try {
    const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(record.iv, "base64"));
    decipher.setAuthTag(Buffer.from(record.tag, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(record.ciphertext, "base64")), decipher.final()]).toString("utf8");
  } catch {
    throw new HttpsError("internal", "Stored Lichess authorization could not be decrypted.");
  }
}

function publicAccount(account) {
  if (account?.title !== "BOT" || !account?.id || !account?.username) {
    throw new HttpsError("failed-precondition", "Connect a dedicated Lichess Bot account with bot:play access.");
  }
  return { id: account.id, username: account.username, title: account.title };
}

async function tokenFor(uid) {
  const snapshot = await db().ref(TOKEN_PATH(uid)).get();
  const record = snapshot.val();
  if (!record) throw new HttpsError("failed-precondition", "Connect the Lichess Bot account before starting this match.");
  if (record.connected === false) throw new HttpsError("failed-precondition", "Reconnect the saved Lichess Bot account before starting this match.");
  return decryptToken(record);
}

async function markLichessTokenUnavailable(uid, status) {
  await db().ref(TOKEN_PATH(uid)).transaction((current) => current
    ? { ...current, connected: false, authorizationStatus: status, statusUpdatedAt: Date.now() }
    : current, undefined, false);
}

async function lichessRequest(uid, path, init = {}) {
  const token = await tokenFor(uid);
  const response = await fetch(`${LICHESS_ORIGIN}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init.body != null ? { "Content-Type": "application/x-www-form-urlencoded" } : {}), ...(init.headers || {}) },
  });
  if (response.status === 401) {
    await markLichessTokenUnavailable(uid, "revoked");
    throw new HttpsError("unauthenticated", "Lichess authorization was revoked. Connect the Bot account again.");
  }
  if (!response.ok) {
    const message = response.status === 429
      ? "Lichess rate limit reached. Wait at least one minute before trying again."
      : `Lichess request failed (${response.status}).`;
    throw new HttpsError("unavailable", message);
  }
  return response;
}

export async function storeLichessToken(request) {
  const uid = requireCaller(request);
  const token = String(request.data?.token || "").trim();
  if (!token || token.length > 4096) throw new HttpsError("invalid-argument", "A valid Lichess token is required.");
  const response = await fetch(`${LICHESS_ORIGIN}/api/account`, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } });
  if (!response.ok) throw new HttpsError("unauthenticated", `Could not verify the Lichess account (${response.status}).`);
  const account = publicAccount(await response.json());
  await db().ref(TOKEN_PATH(uid)).set({ ...encryptToken(token), account, connected: true,
    authorizationStatus: "active", updatedAt: Date.now() });
  return { account };
}

export async function getLichessAccount(request) {
  const uid = requireCaller(request);
  const snapshot = await db().ref(TOKEN_PATH(uid)).get();
  if (!snapshot.exists()) return { account: null };
  const record = snapshot.val();
  if (record.connected === false) return { account: null, disconnected: true };
  const token = decryptToken(record);
  const response = await fetch(`${LICHESS_ORIGIN}/api/account`, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } });
  if (response.status === 401) {
    await markLichessTokenUnavailable(uid, "revoked");
    return { account: null, revoked: true };
  }
  if (!response.ok) throw new HttpsError("unavailable", `Could not verify the Lichess account (${response.status}).`);
  return { account: publicAccount(await response.json()) };
}

export async function disconnectLichess(request) {
  const uid = requireCaller(request);
  await db().ref(TOKEN_PATH(uid)).transaction((current) => current
    ? { ...current, connected: false, authorizationStatus: "disconnected", statusUpdatedAt: Date.now() }
    : current, undefined, false);
  return { ok: true };
}

export async function createLichessAiGame(request) {
  const uid = requireCaller(request);
  const level = Math.max(1, Math.min(8, Math.round(Number(request.data?.level) || 1)));
  const color = request.data?.botColor;
  if (color !== "white" && color !== "black") throw new HttpsError("invalid-argument", "The Bot must choose white or black.");
  const body = new URLSearchParams({ level: String(level), color, variant: "standard", "clock.limit": "300", "clock.increment": "0" });
  const response = await lichessRequest(uid, "/api/challenge/ai", { method: "POST", body, headers: { Accept: "application/json" } });
  const game = await response.json();
  const gameId = game?.id || game?.game?.id;
  if (!gameId) throw new HttpsError("internal", "Lichess created a response without a game ID.");
  return { gameId, gameUrl: `${LICHESS_ORIGIN}/${gameId}`, botColor: color };
}

export async function sendLichessMove(request) {
  const uid = requireCaller(request);
  const { gameId, uci } = request.data || {};
  if (!/^[\w-]{4,32}$/.test(String(gameId || "")) || !/^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(String(uci || ""))) {
    throw new HttpsError("invalid-argument", "A valid game ID and UCI move are required.");
  }
  const response = await lichessRequest(uid, `/api/bot/game/${encodeURIComponent(gameId)}/move/${uci}`, { method: "POST", body: "" });
  return response.json().catch(() => ({ ok: true }));
}

export async function abortLichessGame(request) {
  const uid = requireCaller(request);
  const gameId = String(request.data?.gameId || "");
  if (!/^[\w-]{4,32}$/.test(gameId)) throw new HttpsError("invalid-argument", "A valid game ID is required.");
  const response = await lichessRequest(uid, `/api/bot/game/${encodeURIComponent(gameId)}/abort`, { method: "POST", body: "" });
  return response.json().catch(() => ({ ok: true }));
}

export async function streamLichessGame(req, res) {
  const origin = req.get("origin");
  if (origin) res.set("Access-Control-Allow-Origin", origin).set("Vary", "Origin");
  res.set("Access-Control-Allow-Headers", "Authorization, Content-Type").set("Access-Control-Allow-Methods", "GET, OPTIONS");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed." });
  let uid;
  try {
    const authorization = String(req.get("authorization") || "");
    const idToken = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!idToken) return res.status(401).json({ error: "Sign in is required." });
    uid = (await authAdmin().verifyIdToken(idToken)).uid;
  } catch {
    return res.status(401).json({ error: "Sign in is required." });
  }
  const gameId = String(req.query.gameId || "");
  if (!/^[\w-]{4,32}$/.test(gameId)) return res.status(400).json({ error: "A valid game ID is required." });
  const controller = new AbortController();
  res.on("close", () => { if (!res.writableEnded) controller.abort(); });
  try {
    const response = await lichessRequest(uid, `/api/bot/game/stream/${encodeURIComponent(gameId)}`, { signal: controller.signal, headers: { Accept: "application/x-ndjson" } });
    res.status(response.status).set("Content-Type", "application/x-ndjson; charset=utf-8").set("Cache-Control", "no-store");
    if (!response.body) return res.end();
    for await (const chunk of response.body) {
      if (controller.signal.aborted || res.destroyed) break;
      if (!res.write(chunk)) await new Promise((resolve) => res.once("drain", resolve));
    }
    if (!res.destroyed) res.end();
  } catch (error) {
    if (controller.signal.aborted) return;
    if (!res.headersSent) res.status(error?.code === "unauthenticated" ? 401 : error?.code === "failed-precondition" ? 409 : 502).json({ error: error?.message || "Lichess stream failed." });
    else res.end();
  }
}
