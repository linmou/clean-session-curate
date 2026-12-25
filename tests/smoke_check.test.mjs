// Tests scripts/smoke_check.mjs as the end-user gate: it passes on a working install and blocks on a privacy failure.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { copyFolder } from "./support.mjs";

const scripts = dirname(fileURLToPath(new URL("../scripts/smoke_check.mjs", import.meta.url)));

function withWork(body) {
  const work = mkdtempSync(join(tmpdir(), "curate-smoke-test-"));
  try { return body(work); } finally { rmSync(work, { recursive: true, force: true }); }
}

function smoke(root, workDir) {
  return spawnSync(process.execPath, [join(root, "smoke_check.mjs"), "--work-dir", workDir], { encoding: "utf8" });
}

test("smoke check passes in a work folder with spaces and CJK characters and cleans up", () => withWork((work) => {
  const folder = join(work, "临时 folder");
  mkdirSync(folder);
  const result = smoke(scripts, folder);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^smoke: ok$/m);
  assert.deepEqual(readdirSync(folder), []);
}));

for (const [name, stub, step] of [
  ["anonymize_session.mjs", `import { copyFileSync } from "node:fs"; const at = (n) => process.argv[process.argv.indexOf(n) + 1]; copyFileSync(at("--input"), at("--output"));`, /anonymize/],
  ["chunk_for_hunter.mjs", "", /chunk/],
  ["package_export.mjs", "", /packaging gate/],
]) {
  test(`smoke check fails when ${name} does not do its job`, () => withWork((work) => {
    const copy = join(work, "scripts");
    copyFolder(scripts, copy);
    writeFileSync(join(copy, name), stub);
    const result = smoke(copy, work);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /^smoke: failed/m);
    assert.match(result.stderr, step);
  }));
}

test("the end-user build keeps the runtime and privacy checks as a gate; CI also runs the full suite", () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
  const { scripts: commands } = JSON.parse(read("../package.json"));
  assert.equal(commands.build, "npm run setup && npm run smoke && npm run test:privacy");
  for (const suite of ["anonymize_session", "chunk_for_hunter", "package_export", "scrub_export_paths", "windows_paths"]) {
    assert.match(commands["test:privacy"], new RegExp(`tests/${suite}\\.test\\.mjs`));
  }
  assert.match(read("../.github/workflows/test.yml"), /npm run build[\s\S]*npm test/);
});
