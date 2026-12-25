import { randomBytes } from "node:crypto";
import { existsSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";

// The emulator asks Secret Manager for bound secrets unless .secret.local is
// present. Use an ephemeral, emulator-only value and never replace a user's
// existing local secret file.
export function withEmulatorSecretLocal(functionsDir, run) {
  const secretPath = path.join(functionsDir, ".secret.local");
  let created = false;
  try {
    if (!existsSync(secretPath)) {
      try {
        writeFileSync(secretPath,
          `LICHESS_TOKEN_ENCRYPTION_KEY=${randomBytes(32).toString("base64")}\n`,
          { encoding: "utf8", flag: "wx", mode: 0o600 });
        created = true;
      } catch (error) {
        if (error?.code !== "EEXIST") throw error;
      }
    }
    return run();
  } finally {
    if (created) unlinkSync(secretPath);
  }
}
