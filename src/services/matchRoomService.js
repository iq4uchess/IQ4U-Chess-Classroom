import { ref, set, push, serverTimestamp } from "firebase/database";
import { db } from "./firebase.js";
import { DEFAULT_FEN, MATCH_LINK_TTL_MS } from "../constants/adminConstants.js";
import { DEFAULT_CLOCK_MINUTES } from "../constants/playConstants.js";

const generateRoomId = () => Math.random().toString(36).slice(2, 10);

export const createMatchRoom = async ({ user, clockMinutes = DEFAULT_CLOCK_MINUTES }) => {
  const roomId = generateRoomId();
  const expiresAt = Date.now() + MATCH_LINK_TTL_MS;
  const minutes = Math.max(1, Math.min(180, Math.floor(Number(clockMinutes) || DEFAULT_CLOCK_MINUTES)));
  const initialMs = minutes * 60 * 1000;
  await set(ref(db, `rooms/${roomId}`), {
    meta: {
      createdBy: user.uid,
      createdByEmail: user.email || null,
      createdAt: serverTimestamp(),
      expiresAt,
      shareMode: "link",
      matchSeats: {}
    },
    participants: {},
    status: "pending",
    clockState: {
      status: "ready",
      activeColor: "white",
      whiteMs: initialMs,
      blackMs: initialMs,
      startedAt: null,
      revision: 0,
      clockMode: "minutes",
      minutes,
      autoStartOnFirstMove: true
    },
    spectators: {},
    board: {
      fen: DEFAULT_FEN,
      lastActionBy: null,
      updatedAt: serverTimestamp(),
      rev: 0
    },
    history: {}
  });
  await push(ref(db, `rooms/${roomId}/history`), {
    fen: DEFAULT_FEN,
    by: user.uid,
    ts: serverTimestamp()
  });
  const appPath = window.location.pathname.replace(/\/+$/, "");
  const base = `${window.location.origin}${appPath}/#/play-online?room=${encodeURIComponent(roomId)}&join=1`;
  return {
    whiteUrl: `${base}&seat=white`,
    blackUrl: `${base}&seat=black`,
    expiresAt,
    minutes
  };
};
