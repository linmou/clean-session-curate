// Tests that link-dependent suites skip only their link cases where the platform denies symlinks or junctions.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";

function runDenied(suite, code, denyDirectories) {
  const work = mkdtempSync(join(tmpdir(), "session-curate-symlink-denied-"));
  try {
    const preload = join(work, "deny-links.mjs");
    writeFileSync(preload, `import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
const original = fs.symlinkSync;
fs.symlinkSync = (target, path, type) => {
  if (!${denyDirectories} && (type === "junction" || type === "dir")) return original(target, path, type);
  throw Object.assign(new Error("${code}: operation not permitted, symlink"), { code: "${code}" });
};
syncBuiltinESMExports();
`);
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    delete env.GITHUB_ACTIONS;
    const path = fileURLToPath(new URL(`./${suite}`, import.meta.url));
    return spawnSync(process.execPath, ["--import", pathToFileURL(preload).href, "--test-reporter", "tap", path], { encoding: "utf8", env, maxBuffer: 64 * 1024 * 1024 });
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

test("discovery suite skips only the file-symlink case when file symlinks are denied", () => {
  const result = runDenied("find_repo_sessions.test.mjs", "EPERM", false);
  assert.equal(result.status, 0, result.stdout);
  assert.match(result.stdout, /ok \d+ - dangling directory link\n/);
  assert.match(result.stdout, /ok \d+ - symlink to a regular file # SKIP .*EPERM/);
});

test("discovery suite keeps every other assertion when junctions are denied too", () => {
  const result = runDenied("find_repo_sessions.test.mjs", "EACCES", true);
  assert.equal(result.status, 0, result.stdout);
  assert.match(result.stdout, /ok \d+ - dangling directory link # SKIP .*EACCES/);
  assert.match(result.stdout, /ok \d+ - directory alias and link escape # SKIP .*EACCES/);
});

test("path-scrub suite keeps every other assertion when junctions are denied", () => {
  const result = runDenied("scrub_export_paths.test.mjs", "EPERM", true);
  assert.equal(result.status, 0, result.stdout);
  assert.match(result.stdout, /ok \d+ - directory alias # SKIP .*EPERM/);
});
