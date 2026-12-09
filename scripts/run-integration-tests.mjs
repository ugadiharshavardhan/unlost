import { execFileSync, execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const rootDir = process.cwd();
const outDir = path.join(rootDir, ".tmp-test");
const tmpTsConfig = path.join(rootDir, ".tmp-test-tsconfig.json");

const tsconfig = {
  extends: "./tsconfig.json",
  compilerOptions: {
    noEmit: false,
    outDir: ".tmp-test",
    rootDir: ".",
    module: "commonjs",
    moduleResolution: "node",
    types: ["node"],
    incremental: false,
  },
  include: [
    "tests/phase5-6.test.ts",
    "tests/phase7.test.ts",
    "tests/e2e-flows.test.ts",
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

try {
  cleanup();
  fs.writeFileSync(tmpTsConfig, JSON.stringify(tsconfig, null, 2), "utf8");
  execSync(`npx tsc -p "${tmpTsConfig}"`, { stdio: "inherit" });

  for (const file of [
    path.join(outDir, "tests", "phase5-6.test.js"),
    path.join(outDir, "tests", "phase7.test.js"),
    path.join(outDir, "tests", "e2e-flows.test.js"),
  ]) {
    execFileSync(
      process.execPath,
      ["--require", path.join(rootDir, "scripts", "register-alias.cjs"), file],
      { stdio: "inherit" }
    );
  }
} finally {
  cleanup();
}
