import { httpsCallable } from "firebase/functions";
import { app, auth, callableFunctions, functionsRegion, useFirebaseEmulators } from "../../services/firebase.js";

const LICHESS_ORIGIN = "https://lichess.org";
const OAUTH_STORAGE_KEY = "iq4u.match-lab.lichess-pkce";
const OAUTH_CLIENT_ID = "iq4u-chess-classroom-ai-match-lab";

let activeSession = null;
let lastCallbackSearch = "";
let callbackPromise = null;

function bytesToBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function randomUrlToken(cryptoApi, byteLength = 32) {
  const bytes = new Uint8Array(byteLength);
  cryptoApi.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

function getRedirectUri(baseUrl) {
  if (baseUrl) return new URL(baseUrl, globalThis.location?.origin || LICHESS_ORIGIN).toString();
  const url = new URL(import.meta.env?.BASE_URL || "./", window.location.href);
  return `${url.origin}${url.pathname}`;
}

export async function createLichessAuthorizationUrl({ cryptoApi = globalThis.crypto, storage = globalThis.sessionStorage, baseUrl, clientId = OAUTH_CLIENT_ID } = {}) {
  if (!cryptoApi?.subtle || !cryptoApi?.getRandomValues) throw new Error("Secure PKCE requires a secure browser context (HTTPS or localhost).");
  const verifier = randomUrlToken(cryptoApi, 48);
  const state = randomUrlToken(cryptoApi, 32);
  const digest = await cryptoApi.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const challenge = bytesToBase64Url(new Uint8Array(digest));
  const redirectUri = getRedirectUri(baseUrl);
  storage?.setItem(OAUTH_STORAGE_KEY, JSON.stringify({ verifier, state, redirectUri, clientId }));
  const params = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUri,
    code_challenge_method: "S256",
    code_challenge: challenge,
    scope: "bot:play",
    state,
  });
  return `${LICHESS_ORIGIN}/oauth?${params.toString()}`;
}

export function consumeLichessOAuthCallback(options = {}) {
  const search = options.search ?? globalThis.window?.location?.search ?? "";
  if (search && search === lastCallbackSearch && callbackPromise) return callbackPromise;
  lastCallbackSearch = search;
  callbackPromise = consumeLichessOAuthCallbackOnce({ ...options, search });
  return callbackPromise;
}

async function consumeLichessOAuthCallbackOnce({ search, fetchImpl = fetch, storage = globalThis.sessionStorage, history = globalThis.window?.history, location = globalThis.window?.location, navigate = () => {} } = {}) {
  const params = new URLSearchParams(search);
  const code = params.get("code");
  const state = params.get("state");
  if (!code && !params.has("error")) return null;
  const saved = JSON.parse(storage?.getItem(OAUTH_STORAGE_KEY) || "null");
  storage?.removeItem(OAUTH_STORAGE_KEY);
  const cleanUrl = () => {
    if (location?.pathname) history?.replaceState?.({}, "", `${location.pathname}${location.hash || ""}`);
  };
  try {
    if (params.has("error")) throw new Error(`Lichess authorization failed: ${params.get("error_description") || params.get("error")}`);
    if (!saved?.verifier || !saved?.state || state !== saved.state) throw new Error("Lichess OAuth state did not match. Start Connect Lichess again.");

    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      code_verifier: saved.verifier,
      redirect_uri: saved.redirectUri,
      client_id: saved.clientId || OAUTH_CLIENT_ID,
    });
    const tokenResponse = await fetchImpl(`${LICHESS_ORIGIN}/api/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });
    if (!tokenResponse.ok) throw new Error(`Lichess token exchange failed (${tokenResponse.status}).`);
    const tokenPayload = await tokenResponse.json();
    if (!tokenPayload?.access_token) throw new Error("Lichess did not return an access token.");

    if (!auth.currentUser) throw new Error("Sign in to IQ4U before connecting the Lichess Bot account.");
    const result = await httpsCallable(callableFunctions, "storeLichessTokenCallable")({ token: tokenPayload.access_token });
    const account = result.data?.account;
    if (account?.title !== "BOT") throw new Error("Connect a dedicated Lichess Bot account with bot:play access. The account must show BOT.");
    activeSession = { account };
    cleanUrl();
    navigate();
    return activeSession.account;
  } catch (error) {
    cleanUrl();
    throw error;
  }
}

export function getLichessAccount() {
  return activeSession?.account || null;
}

export async function loadLichessAccount() {
  if (!auth.currentUser) {
    activeSession = null;
    return null;
  }
  const result = await httpsCallable(callableFunctions, "getLichessAccountCallable")({});
  activeSession = result.data?.account ? { account: result.data.account } : null;
  return activeSession?.account || null;
}

export async function disconnectLichess() {
  await httpsCallable(callableFunctions, "disconnectLichessCallable")({});
  activeSession = null;
}

export function hasLichessToken() {
  return Boolean(activeSession?.account);
}

export function createLichessBotClient({ fetchImpl = fetch } = {}) {
  const call = async (name, data = {}) => {
    if (!activeSession?.account) throw new Error("Connect the Lichess Bot account before starting this match.");
    try { return (await httpsCallable(callableFunctions, name)(data)).data; }
    catch (error) {
      if (error?.code === "functions/unauthenticated") activeSession = null;
      throw new Error(error?.message || "The Lichess request failed.");
    }
  };
  const streamUrl = () => useFirebaseEmulators
    ? `http://127.0.0.1:5001/${app.options.projectId}/${functionsRegion}/streamLichessGameHttp`
    : `https://${functionsRegion}-${app.options.projectId}.cloudfunctions.net/streamLichessGameHttp`;
  const requestStream = async (gameId, signal) => {
    if (!activeSession?.account) throw new Error("Connect the Lichess Bot account before starting this match.");
    const user = auth.currentUser;
    if (!user) throw new Error("Sign in to IQ4U to resume this Lichess game.");
    const response = await fetchImpl(`${streamUrl()}?gameId=${encodeURIComponent(gameId)}`, {
      signal,
      headers: { Authorization: `Bearer ${await user.getIdToken()}`, Accept: "application/x-ndjson" },
    });
    if (!response.ok) {
      if (response.status === 401) activeSession = null;
      const message = await response.json().catch(() => ({}));
      throw new Error(message?.error || `Lichess game stream failed (${response.status}).`);
    }
    return response;
  };
  return {
    async createAiGame({ level, botColor, signal }) {
      if (signal?.aborted) throw new DOMException("The operation was aborted.", "AbortError");
      if (botColor !== "white" && botColor !== "black") throw new TypeError("The Lichess Bot must choose white or black.");
      return call("createLichessAiGameCallable", { level, botColor });
    },
    async streamGame(gameId, { signal, onEvent = () => {} } = {}) {
      const response = await requestStream(gameId, signal);
      if (!response.body?.getReader) {
        const text = await response.text();
        for (const line of text.split(/\r?\n/)) if (line.trim()) await onEvent(JSON.parse(line));
        return;
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let pending = "";
      try {
        while (true) {
          const { value, done } = await reader.read();
          pending += decoder.decode(value || new Uint8Array(), { stream: !done });
          const lines = pending.split(/\r?\n/);
          pending = lines.pop() || "";
          for (const line of lines) if (line.trim()) await onEvent(JSON.parse(line));
          if (done) break;
        }
        if (pending.trim()) await onEvent(JSON.parse(pending));
      } finally {
        try { reader.releaseLock(); } catch {}
      }
    },
    async sendMove(gameId, uci) {
      if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(uci)) throw new TypeError("Lichess move must be a legal UCI coordinate string.");
      return call("sendLichessMoveCallable", { gameId, uci });
    },
    async abortGame(gameId) {
      return call("abortLichessGameCallable", { gameId });
    },
  };
}
