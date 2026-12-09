import { execFileSync, execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const rootDir = process.cwd();
const outDir = path.join(rootDir, ".tmp-test");
const tmpTsConfig = path.join(rootDir, ".tmp-test-tsconfig.json");
const withCoverage = process.argv.includes("--coverage");

const tsconfig = {
  extends: "./tsconfig.json",
  compilerOptions: {
    noEmit: false,
    outDir: ".tmp-test",
    rootDir: ".",
    module: "commonjs",
    moduleResolution: "node",
    sourceMap: true,
    types: ["node"],
    incremental: false,
  },
  include: [
    "tests/auth-browse.test.ts",
    "tests/phase8-9.test.ts",
    "tests/unit/**/*.test.ts",
    "app/api/**/*.ts",
    "agents/**/*.ts",
    "services/**/*.ts",
    "lib/**/*.ts",
    "types/**/*.ts",
    "utils/**/*.ts",
  ],
};

function cleanup() {
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.rmSync(tmpTsConfig, { force: true });
}

const testEnv = {
  ...process.env,
  NODE_ENV: "test",
  AUTH_OTP_SECRET:
    process.env.AUTH_OTP_SECRET ||
    "test-only-auth-otp-secret-at-least-32-chars",
  RECOVERY_CODE_SECRET:
    process.env.RECOVERY_CODE_SECRET ||
    "test-only-recovery-code-secret-32-chars",
};

try {
  cleanup();
  fs.writeFileSync(tmpTsConfig, JSON.stringify(tsconfig, null, 2), "utf8");
  execSync(`npx tsc -p "${tmpTsConfig}"`, { stdio: "inherit" });

  // Execute existing deterministic script tests
  for (const scriptFile of [
    path.join(outDir, "tests", "auth-browse.test.js"),
    path.join(outDir, "tests", "phase8-9.test.js"),
  ]) {
    execFileSync(
      process.execPath,
      ["--require", path.join(rootDir, "scripts", "register-alias.cjs"), scriptFile],
      { stdio: "inherit", env: testEnv }
    );
  }

  // Execute comprehensive unit & API handler suites via node --test
  const unitTestFiles = [
    path.join(outDir, "tests", "unit", "security-auth.test.js"),
    path.join(outDir, "tests", "unit", "agents-matching.test.js"),
    path.join(outDir, "tests", "unit", "api-handlers.test.js"),
  ];

  const nodeArgs = [
    "--test",
    "--require",
    path.join(rootDir, "scripts", "register-alias.cjs"),
  ];

  if (withCoverage) {
    nodeArgs.push(
      "--experimental-test-coverage",
      "--test-coverage-include=.tmp-test/utils/**",
      "--test-coverage-include=.tmp-test/lib/security/**",
      "--test-coverage-include=.tmp-test/agents/orchestrator/state-machine.js",
      "--test-coverage-lines=90"
    );
  }

  nodeArgs.push(...unitTestFiles);
  execFileSync(process.execPath, nodeArgs, { stdio: "inherit", env: testEnv });
} finally {
  cleanup();
}
