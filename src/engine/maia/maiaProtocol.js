export const MAIA_MESSAGE = Object.freeze({
  INIT: "maia:init",
  PRELOAD: "maia:preload",
  REQUEST: "maia:request",
  CANCEL: "maia:cancel",
  DISPOSE: "maia:dispose",
  RESULT: "maia:result",
  READY: "maia:ready",
  DISPOSED: "maia:disposed",
  ERROR: "maia:error",
});

export function isMaiaRequestMessage(value) {
  return Boolean(
    value &&
      value.type === MAIA_MESSAGE.REQUEST &&
      typeof value.requestId === "string" &&
      value.requestId.length > 0 &&
      typeof value.fen === "string" &&
      Number.isFinite(value.eloSelf) &&
      Number.isFinite(value.eloOppo)
  );
}
