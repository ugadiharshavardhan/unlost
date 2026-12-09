import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const rootDir = process.cwd();
const clientDirs = ["components", "hooks", "utils", "types"];
const forbiddenInClient = [
  "GEMINI_API_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "AUTH_OTP_SECRET",
  "RECOVERY_CODE_SECRET",
  "GMAIL_APP_PASSWORD",
  "createAdminClient",
];

function walkFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walkFiles(full));
    else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry.name)) files.push(full);
  }
  return files;
}

let failures = 0;

// 1. Secret & admin client exposure scan in client directories
for (const dir of clientDirs) {
  for (const file of walkFiles(path.join(rootDir, dir))) {
    if (file.endsWith(path.join("utils", "rate-limit.ts"))) continue;
    const content = fs.readFileSync(file, "utf8");
    for (const token of forbiddenInClient) {
      if (content.includes(token)) {
        console.error(`[SECURITY] Forbidden token "${token}" found in ${file}`);
        failures++;
      }
    }
  }
}

// 2. Hardcoded fallback secrets check
for (const file of [
  "services/auth-otp.service.ts",
  "agents/recovery.agent.ts",
  "lib/security/env.ts",
]) {
  const full = path.join(rootDir, file);
  const content = fs.readFileSync(full, "utf8");
  if (
    content.includes("reclaim-local-auth-otp-secret") ||
    content.includes("reclaim-recovery-fallback-key")
  ) {
    console.error(`[SECURITY] Hardcoded fallback secret detected in ${file}`);
    failures++;
  }
}

// 3. Git tracked env check
const trackedEnv = execSync('git ls-files ".env*"', { encoding: "utf8" })
  .split(/\r?\n/)
  .map((s) => s.trim())
  .filter((s) => s && s !== ".env.example");

if (trackedEnv.length > 0) {
  console.error(`[SECURITY] Forbidden env files tracked in git: ${trackedEnv.join(", ")}`);
  failures++;
}

if (failures > 0) {
  process.exit(1);
}

console.log("Static security & secret hygiene checks passed (0 issues).");

// 4. Dependency vulnerability audit (production dependencies, high/critical)
try {
  execSync("npm audit --omit=dev --audit-level=high", { stdio: "inherit" });
} catch {
  console.error("[SECURITY] Production npm audit reported high or critical vulnerabilities.");
  process.exit(1);
}
