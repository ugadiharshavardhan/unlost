import { execSync } from "node:child_process";
import fs from "node:fs";
import Module from "node:module";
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
    "tests/auth-browse.test.ts",
    "tests/phase8-9.test.ts",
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

  const originalResolve = Module._resolveFilename;
  Module._resolveFilename = function (request, parent, isMain, options) {
    if (request.startsWith("@/")) {
      const mapped = path.join(outDir, request.slice(2));
      return originalResolve.call(this, mapped, parent, isMain, options);
    }
    return originalResolve.call(this, request, parent, isMain, options);
  };

  const require = Module.createRequire(import.meta.url);
  require(path.join(outDir, "tests", "auth-browse.test.js"));
  require(path.join(outDir, "tests", "phase8-9.test.js"));
} finally {
  cleanup();
}
