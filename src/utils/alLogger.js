export const AL_BUILD_ID = "AL-INSTR-1";

export const AL = (event, payload) => {
  try {
    console.log(
      "[AL]",
      event,
      JSON.stringify(payload, (k, v) => (typeof v === "undefined" ? "__undefined__" : v))
    );
  } catch (e) {
    console.log("[AL]", event, payload, "(stringify failed)", e?.message);
  }
};
