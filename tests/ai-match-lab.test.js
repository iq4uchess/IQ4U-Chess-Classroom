import assert from "node:assert/strict";
import test from "node:test";
import { Chess } from "chess.js";
import {
  DEFAULT_MATCH_CONFIG,
  MAIA_ELO_BUCKETS,
  MATCH_ENGINE,
  defaultMaiaSettingsForLevel,
  sanitizeMaiaSettings,
  sanitizeMatchConfig,
} from "../src/engine/matchLab/config.js";
import { createMaiaMatchAdapter } from "../src/engine/matchLab/maiaMatchAdapter.js";
import { createLichessBotClient, consumeLichessOAuthCallback, createLichessAuthorizationUrl, disconnectLichess, getLichessAccount } from "../src/engine/matchLab/lichessBotClient.js";
import { createMatchRecord, loadMatchLabState, saveMatchLabState } from "../src/engine/matchLab/localStore.js";
import { runLocalEngineMatch } from "../src/engine/matchLab/localMatchRunner.js";
import { createStockfishMatchAdapter } from "../src/engine/matchLab/stockfishMatchAdapter.js";
import { getSearchCommand, getUciSetOptionCommand, parseUciOptionLine, sanitizeUciOptionValue } from "../src/engine/matchLab/uciOptions.js";

test("Maia settings preserve the 11 model Elo buckets and clamp sampler controls", () => {
  assert.equal(MAIA_ELO_BUCKETS.length, 11);
  assert.deepEqual(defaultMaiaSettingsForLevel(10), {
    level: 10, eloSelf: 2000, eloOppo: 2000, temperature: 0, topK: "", minP: 0.01, seed: "",
  });
  assert.deepEqual(sanitizeMaiaSettings({ level: 99, eloSelf: 1500, eloOppo: 2000, temperature: -2, topK: 999, minP: 2, seed: -10 }), {
    level: 10, eloSelf: 1500, eloOppo: 2000, temperature: 0, topK: 218, minP: 1, seed: 0,
  });
});

test("match config prevents same local engine from occupying both colors", () => {
  const config = sanitizeMatchConfig({ ...DEFAULT_MATCH_CONFIG, whiteEngine: MATCH_ENGINE.STOCKFISH, blackEngine: MATCH_ENGINE.STOCKFISH });
  assert.equal(config.whiteEngine, MATCH_ENGINE.STOCKFISH);
  assert.equal(config.blackEngine, MATCH_ENGINE.MAIA);
});

test("local match runner alternates sides and recognizes checkmate from engine moves", async () => {
  const chess = new Chess();
  const seen = [];
  const moves = { white: ["f2f3", "g2g4"], black: ["e7e5", "d8h4"] };
  const indexes = { white: 0, black: 0 };
  const adapters = Object.fromEntries(["white", "black"].map((color) => [color, {
    async requestBestMove() { seen.push(color); return moves[color][indexes[color]++]; },
  }]));
  const result = await runLocalEngineMatch({ chess, adapters, settingsByColor: { white: {}, black: {} } });
  assert.deepEqual(seen, ["white", "black", "white", "black"]);
  assert.equal(result.status, "complete");
  assert.equal(result.result, "0-1");
  assert.equal(chess.isCheckmate(), true);
});

test("local match runner rejects illegal or malformed engine moves", async () => {
  const chess = new Chess();
  const adapters = {
    white: { async requestBestMove() { return "e2e5"; } },
    black: { async requestBestMove() { return "e7e5"; } },
  };
  await assert.rejects(runLocalEngineMatch({ chess, adapters, settingsByColor: { white: {}, black: {} } }), /illegal move/i);
  assert.equal(chess.history().length, 0);
});

test("UCI option parser supports spaced names, limits, check, combo, strings, and buttons", () => {
  const spin = parseUciOptionLine("option name Move Overhead type spin default 10 min 0 max 5000");
  const combo = parseUciOptionLine("option name Style type combo default Normal var Solid var Normal var Risky");
  const string = parseUciOptionLine("option name EvalFile type string default nn-test.nnue");
  const button = parseUciOptionLine("option name Clear Hash type button");
  assert.equal(spin.name, "Move Overhead");
  assert.equal(sanitizeUciOptionValue(spin, 9000), 5000);
  assert.deepEqual(combo.vars, ["Solid", "Normal", "Risky"]);
  assert.equal(string.defaultValue, "nn-test.nnue");
  assert.equal(getUciSetOptionCommand(button), "setoption name Clear Hash");
  assert.equal(getSearchCommand({ mode: "both", depth: 12, moveTimeMs: 900 }), "go depth 12 movetime 900");
  const config = sanitizeMatchConfig({ ...DEFAULT_MATCH_CONFIG, white: { stockfish: { options: { Style: "Risky", EvalFile: "custom.nnue", Hash: 4096 } } } });
  assert.equal(config.white.stockfish.options.Style, "Risky");
  assert.equal(config.white.stockfish.options.EvalFile, undefined);
  assert.equal(config.white.stockfish.options.Hash, 1024);
});

class FakeStockfishWorker {
  constructor({ bestmove = "e2e4", allocationFailure = false } = {}) {
    this.bestmove = bestmove;
    this.allocationFailure = allocationFailure;
    this.commands = [];
    this.terminated = false;
  }
  postMessage(command) {
    this.commands.push(command);
    if (command === "uci") {
      queueMicrotask(() => {
        this.onmessage?.({ data: "option name Threads type spin default 1 min 1 max 1" });
        this.onmessage?.({ data: "option name Hash type spin default 16 min 1 max 33554432" });
        this.onmessage?.({ data: "option name Skill Level type spin default 20 min 0 max 20" });
        this.onmessage?.({ data: "option name Clear Hash type button" });
        this.onmessage?.({ data: "uciok" });
      });
    } else if (command === "isready") {
      queueMicrotask(() => this.onmessage?.({ data: "readyok" }));
    } else if (command.startsWith("go ")) {
      queueMicrotask(() => this.onmessage?.({ data: this.allocationFailure ? "Failed to allocate 128MB for transposition table." : `bestmove ${this.bestmove}` }));
    }
  }
  terminate() { this.terminated = true; }
}

test("Stockfish adapter handshakes, configures dynamic UCI options, searches, and disposes", async () => {
  const worker = new FakeStockfishWorker();
  const adapter = createStockfishMatchAdapter({ workerFactory: () => worker });
  const { options } = await adapter.initialize();
  assert.ok(options.has("Hash"));
  assert.equal(await adapter.requestBestMove(new Chess().fen(), {
    searchMode: "both", depth: 9, moveTimeMs: 800,
    options: { Hash: 64, Threads: 7, "Skill Level": 11 },
  }), "e2e4");
  assert.ok(worker.commands.includes("uci"));
  assert.ok(worker.commands.includes("isready"));
  assert.ok(worker.commands.includes("setoption name Hash value 64"));
  assert.ok(worker.commands.includes("setoption name Threads value 1"));
  assert.ok(worker.commands.includes("setoption name Skill Level value 11"));
  assert.ok(worker.commands.includes("go depth 9 movetime 800"));
  await adapter.triggerButton("Clear Hash");
  assert.ok(worker.commands.includes("setoption name Clear Hash"));
  adapter.dispose();
  assert.equal(worker.terminated, true);
});

test("Stockfish allocation failure rejects search and terminates worker without lowering Hash", async () => {
  const worker = new FakeStockfishWorker({ allocationFailure: true });
  const adapter = createStockfishMatchAdapter({ workerFactory: () => worker });
  await assert.rejects(adapter.requestBestMove(new Chess().fen(), {
    searchMode: "time", moveTimeMs: 1000, options: { Hash: 1024 },
  }), { name: "StockfishMemoryAllocationError", hashMb: 128 });
  assert.ok(worker.commands.includes("setoption name Hash value 1024"));
  assert.equal(worker.terminated, true);
});

test("Stockfish search cancellation settles the request and allows clean worker disposal", async () => {
  const worker = new FakeStockfishWorker({ bestmove: "" });
  worker.postMessage = function postMessage(command) {
    this.commands.push(command);
    if (command === "uci") queueMicrotask(() => { this.onmessage({ data: "option name Hash type spin default 16 min 1 max 33554432" }); this.onmessage({ data: "uciok" }); });
    else if (command === "isready") queueMicrotask(() => this.onmessage({ data: "readyok" }));
  };
  const adapter = createStockfishMatchAdapter({ workerFactory: () => worker });
  await adapter.initialize();
  const request = adapter.requestBestMove(new Chess().fen(), { searchMode: "time", moveTimeMs: 10000, options: { Hash: 16 } });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(adapter.cancelSearch(), true);
  assert.equal(await request, null);
  assert.ok(worker.commands.includes("stop"));
  adapter.dispose();
  assert.equal(worker.terminated, true);
});

test("disposing during UCI initialization rejects the pending handshake", async () => {
  const worker = { commands: [], postMessage(command) { this.commands.push(command); }, terminate() { this.terminated = true; } };
  const adapter = createStockfishMatchAdapter({ workerFactory: () => worker });
  const init = adapter.initialize();
  adapter.dispose();
  await assert.rejects(init, /disposed/i);
  assert.equal(worker.terminated, true);
});

test("Maia adapter forwards Elo and all sampler controls, with optional seeded RNG", async () => {
  let predictInput;
  let sampledOptions;
  let disposed = false;
  const client = {
    async preload() { return { ready: true }; },
    async predict(input) { predictInput = input; return { prediction: { moves: [{ uci: "e2e4" }] } }; },
    async dispose() { disposed = true; },
  };
  const adapter = createMaiaMatchAdapter({ clientFactory: () => client, sampleMoveFn: (_prediction, options) => { sampledOptions = options; return { uci: "e2e4" }; } });
  assert.equal(await adapter.requestBestMove(new Chess().fen(), { eloSelf: 1400, eloOppo: 1800, temperature: 0.7, topK: 5, minP: 0.02, seed: 44 }), "e2e4");
  assert.deepEqual(predictInput, { fen: new Chess().fen(), eloSelf: 1400, eloOppo: 1800 });
  assert.equal(sampledOptions.temperature, 0.7);
  assert.equal(sampledOptions.topK, 5);
  assert.equal(sampledOptions.minP, 0.02);
  assert.equal(typeof sampledOptions.rng, "function");
  await adapter.dispose();
  assert.equal(disposed, true);
});

function memoryStorage() {
  const values = new Map();
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: (key) => values.delete(key), values };
}

test("OAuth PKCE callback verifies state, exchanges token, accepts a Bot account and keeps token out of session storage", async () => {
  disconnectLichess();
  const storage = memoryStorage();
  const cryptoApi = globalThis.crypto;
  const authorizeUrl = await createLichessAuthorizationUrl({ cryptoApi, storage, baseUrl: "https://example.test/" });
  const params = new URL(authorizeUrl).searchParams;
  const pending = JSON.parse(storage.getItem("iq4u.match-lab.lichess-pkce"));
  assert.equal(params.get("code_challenge_method"), "S256");
  assert.equal(params.get("scope"), "bot:play");
  assert.equal(params.get("state"), pending.state);
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return url.endsWith("/api/token")
      ? new Response(JSON.stringify({ access_token: "secret-token" }), { status: 200, headers: { "Content-Type": "application/json" } })
      : new Response(JSON.stringify({ id: "bot1", username: "iq4u-bot", title: "BOT" }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  let navigated = false;
  const account = await consumeLichessOAuthCallback({
    search: `?code=auth-code&state=${pending.state}`, fetchImpl, storage,
    location: { pathname: "/", hash: "" }, history: { replaceState() {} }, navigate: () => { navigated = true; },
  });
  assert.equal(account.username, "iq4u-bot");
  assert.equal(getLichessAccount().title, "BOT");
  assert.equal(navigated, true);
  assert.equal(storage.getItem("iq4u.match-lab.lichess-pkce"), null);
  assert.ok(calls[1].init.headers.Authorization.includes("secret-token"));
  assert.equal([...storage.values.values()].some((value) => String(value).includes("secret-token")), false);
  disconnectLichess();
});

test("OAuth state mismatch is rejected", async () => {
  const storage = memoryStorage();
  storage.setItem("iq4u.match-lab.lichess-pkce", JSON.stringify({ verifier: "v", state: "expected", redirectUri: "https://example.test/" }));
  await assert.rejects(consumeLichessOAuthCallback({ search: "?code=abc&state=wrong", storage, location: { pathname: "/", hash: "" }, history: { replaceState() {} } }), /state did not match/i);
});

test("Lichess client starts requested AI level/color and streams/submits/aborts Bot API moves", async () => {
  const calls = [];
  const stream = new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode('{"type":"gameFull"}\n{"type":"gameState","moves":"e2e4"}\n')); controller.close(); } });
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith("/api/challenge/ai")) return new Response(JSON.stringify({ id: "game1234" }), { status: 201, headers: { "Content-Type": "application/json" } });
    if (url.includes("/stream/")) return new Response(stream, { status: 200 });
    return new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });
  };
  const client = createLichessBotClient({ fetchImpl, tokenProvider: () => "test-token" });
  const game = await client.createAiGame({ level: 8, botColor: "white" });
  assert.equal(game.gameId, "game1234");
  assert.equal(new URLSearchParams(calls[0].init.body).get("level"), "8");
  assert.equal(new URLSearchParams(calls[0].init.body).get("color"), "white");
  assert.equal(new URLSearchParams(calls[0].init.body).get("clock.limit"), "300");
  const events = [];
  await client.streamGame(game.gameId, { onEvent: (event) => events.push(event) });
  assert.equal(events.length, 2);
  await client.sendMove(game.gameId, "e2e4");
  await client.abortGame(game.gameId);
  assert.ok(calls.some((call) => call.url.endsWith("/move/e2e4")));
  assert.ok(calls.some((call) => call.url.endsWith("/abort")));
});

test("Lichess client reports 429 and malformed NDJSON without hiding the failure", async () => {
  const rateLimited = createLichessBotClient({ fetchImpl: async () => new Response("slow down", { status: 429 }), tokenProvider: () => "token" });
  await assert.rejects(rateLimited.createAiGame({ level: 3, botColor: "black" }), /wait at least one minute/i);
  const malformed = createLichessBotClient({ fetchImpl: async () => new Response("not json\n", { status: 200 }), tokenProvider: () => "token" });
  await assert.rejects(malformed.streamGame("game1234"), SyntaxError);
});

test("local match history persists PGN/settings only and ignores corrupt storage", () => {
  const storage = memoryStorage();
  const chess = new Chess();
  chess.move("e4");
  const record = createMatchRecord({ id: "match-1", status: "complete", result: "1-0", config: DEFAULT_MATCH_CONFIG, chess });
  saveMatchLabState({ config: DEFAULT_MATCH_CONFIG, matches: [record] }, storage);
  const loaded = loadMatchLabState(storage);
  assert.equal(loaded.matches[0].pgn.includes("1. e4"), true);
  assert.deepEqual(loaded.matches[0].moves, ["e2e4"]);
  assert.equal(JSON.stringify(loaded).includes("access_token"), false);
  storage.setItem("iq4u.match-lab.v1", "not-json");
  assert.deepEqual(loadMatchLabState(storage).matches, []);
});
