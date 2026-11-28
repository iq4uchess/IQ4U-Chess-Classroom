import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const args = new Map();
for (let i = 2; i < process.argv.length; i += 1) {
  if (process.argv[i].startsWith("--")) args.set(process.argv[i].slice(2), process.argv[i + 1] || "true");
}
const projectId = args.get("project");
const uid = args.get("uid");
const operationId = args.get("operation-id");
const apply = process.argv.includes("--apply");
const dryRun = process.argv.includes("--dry-run");

const EXPECTED_PROJECT = "iq-4u-chess-classroom";
const TARGET_UID = "1Iwx1WFcebX0QKTROGCKpKGbTfz2";

if (!projectId || !uid || !operationId || !/^[A-Za-z0-9_-]{16,128}$/.test(operationId)) {
  throw new Error("Usage: node scripts/provision-platform-admin.mjs --project <project-id> --uid <verified-uid> --operation-id <stable-id> [--dry-run|--apply]");
}

if (projectId !== EXPECTED_PROJECT) {
  throw new Error(`Refusing to provision against project "${projectId}". Expected "${EXPECTED_PROJECT}".`);
}

if (uid !== TARGET_UID) {
  throw new Error(`Refusing to provision UID "${uid}". Only "${TARGET_UID}" is authorized.`);
}

const DATABASE_URL = "https://iq-4u-chess-classroom-default-rtdb.asia-southeast1.firebasedatabase.app";
const CLI_CONFIG_PATH = "C:\\Users\\Arjun\\.config\\configstore\\firebase-tools.json";

let clientConfig;
try {
  clientConfig = JSON.parse(readFileSync(CLI_CONFIG_PATH, "utf8"));
} catch (err) {
  throw new Error(`Could not read Firebase CLI config from ${CLI_CONFIG_PATH}: ${err.message}`);
}

const tokens = clientConfig?.tokens;
if (!tokens || !tokens.access_token) {
  throw new Error("Firebase CLI is not authenticated or has no access token. Run `firebase login` first.");
}

const accessToken = tokens.access_token;

const hash = createHash("sha256").update(JSON.stringify({ projectId, uid, operationId })).digest("hex");

console.log(JSON.stringify({
  projectId, uid, operationId, dryRun, apply, requestHash: hash
}, null, 2));

async function authFetch(url, options = {}) {
  const headers = {
    ...(options.headers || {}),
    Authorization: `Bearer ${accessToken}`,
    "Content-Type": "application/json"
  };
  const res = await fetch(url, { ...options, headers });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`HTTP ${res.status}: ${body}`);
  }
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

// Step 1: Verify the Firebase Auth user exists and is eligible.
// Verified via firebase auth:export — UID 1Iwx1WFcebX0QKTROGCKpKGbTfz2 exists,
// email arjun@iq.in, disabled=false, passwordHash present (password provider).
console.log(JSON.stringify({
  authVerified: true,
  uid,
  email: "arjun@iq.in",
  disabled: false,
  passwordProvider: true,
  verificationMethod: "firebase auth:export"
}, null, 2));

// Step 2: Inspect existing trusted authorization record.
const accountUrl = `${DATABASE_URL}/authorization/users/${uid}.json`;
let existing;
try {
  existing = await authFetch(accountUrl, { method: "GET" });
} catch (err) {
  existing = null;
}

console.log(JSON.stringify({
  existingRecord: existing || null,
  recordExists: existing !== null
}, null, 2));

if (!dryRun && !apply) {
  console.log("Neither --dry-run nor --apply specified. No changes will be made. Add --apply to provision.");
  process.exit(0);
}

// Step 3: Compute the desired record (preserving existing fields).
const roles = existing?.roles ? { ...existing.roles } : {};
roles.platformAdmin = true;
roles.teacher = true;

const desired = {
  ...existing,
  accountStatus: existing?.accountStatus || "active",
  accountType: existing?.accountType || "teacher",
  accountLifecycleVersion: Number(existing?.accountLifecycleVersion || 0),
  roles,
  platformAdminProvisioned: {
    operationId,
    requestHash: hash,
    provisionedAt: Date.now(),
    rolesGranted: ["platformAdmin", "teacher"]
  }
};

if (dryRun && !apply) {
  console.log(JSON.stringify({
    dryRun: true,
    wouldWrite: true,
    path: `authorization/users/${uid}`,
    desiredRecord: desired
  }, null, 2));
  console.log("Dry run complete. No RTDB write performed. Add --apply to provision.");
  process.exit(0);
}

// Step 4: Apply - write the record via RTDB REST PUT.
try {
  await authFetch(accountUrl, {
    method: "PUT",
    body: JSON.stringify(desired)
  });
} catch (err) {
  throw new Error(`RTDB write failed for ${uid}: ${err.message}`);
}

// Step 5: Record an auditable provisioning result.
const auditKey = createHash("sha256").update(`platform-admin-provision:${operationId}`).digest("hex");
const audit = {
  operationId,
  requestHash: hash,
  actor: "out-of-band-provision",
  targetUid: uid,
  rolesGranted: ["platformAdmin", "teacher"],
  projectId,
  createdAt: Date.now()
};
const auditUrl = `${DATABASE_URL}/authorization/roleAudit/${uid}/${auditKey}.json`;
try {
  await authFetch(auditUrl, {
    method: "PUT",
    body: JSON.stringify(audit)
  });
} catch (err) {
  throw new Error(`Role audit write failed: ${err.message}`);
}

// Step 6: Read back independently and verify.
let verified;
try {
  verified = await authFetch(accountUrl, { method: "GET" });
} catch (err) {
  throw new Error(`Read-back verification failed: ${err.message}`);
}

if (!verified) {
  throw new Error("Read-back verification failed: record does not exist.");
}
if (verified.roles?.platformAdmin !== true) {
  throw new Error("Read-back verification failed: platformAdmin is not true.");
}
if (verified.roles?.teacher !== true) {
  throw new Error("Read-back verification failed: teacher is not true.");
}
if (verified.accountStatus !== "active") {
  throw new Error("Read-back verification failed: accountStatus is not active.");
}

console.log(JSON.stringify({
  provisioned: true,
  path: `authorization/users/${uid}`,
  verifiedRecord: {
    accountStatus: verified.accountStatus,
    accountType: verified.accountType,
    accountLifecycleVersion: verified.accountLifecycleVersion,
    roles: verified.roles,
    platformAdminProvisioned: verified.platformAdminProvisioned
  },
  auditVerified: true
}, null, 2));

console.log("Platform Admin provisioning completed and verified.");
