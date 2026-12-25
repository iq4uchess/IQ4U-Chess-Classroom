import { PRESENCE_ONLINE_FRESH_MS } from "../constants/adminConstants.js";

export const toMillis = (value) => {
  if (typeof value === "number") return value;
  if (value && typeof value === "object" && typeof value.seconds === "number") {
    return value.seconds * 1000;
  }
  if (value && typeof value === "object" && typeof value.toMillis === "function") {
    try {
      return value.toMillis();
    } catch (e) {
      return null;
    }
  }
  return null;
};

export const getPresenceEmail = (presenceValue) => {
  if (!presenceValue) return "";
  if (typeof presenceValue === "string") return presenceValue;
  if (typeof presenceValue === "object" && typeof presenceValue.email === "string") {
    return presenceValue.email;
  }
  return "";
};

export const isPresenceOnline = (presenceValue, onlineFreshMs = PRESENCE_ONLINE_FRESH_MS) => {
  if (!presenceValue) return false;
  if (typeof presenceValue === "object") {
    if (presenceValue.online === true) return true;
    const last = toMillis(presenceValue.lastActive || presenceValue.lastSeen || presenceValue.lastActiveAt);
    if (last && Date.now() - last <= onlineFreshMs) return true;
    return false;
  }
  return false;
};
