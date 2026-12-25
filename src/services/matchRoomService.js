import { createAdminMatch as createAdminMatchRequest } from "./authorizationClient.js";
import { DEFAULT_CLOCK_MINUTES } from "../constants/playConstants.js";

export const createMatchRoom = async ({ user, clockMinutes = DEFAULT_CLOCK_MINUTES }) => {
  const parsedMinutes = Number(clockMinutes);
  const minutes = Number.isFinite(parsedMinutes) ? Math.max(0, Math.min(180, Math.floor(parsedMinutes))) : DEFAULT_CLOCK_MINUTES;
  const clockMode = minutes === 0 ? "unlimited" : "minutes";
  if (!user?.uid) throw new Error("A signed-in Teacher is required to create a match.");
  const { roomId, expiresAt } = await createAdminMatchRequest({ clockMinutes: minutes, clockMode });
  const appPath = window.location.pathname.replace(/\/+$/, "");
  const base = `${window.location.origin}${appPath}/#/play-online?room=${encodeURIComponent(roomId)}&join=1`;
  return {
    whiteUrl: `${base}&seat=white`,
    blackUrl: `${base}&seat=black`,
    expiresAt,
    minutes,
    clockMode
  };
};
