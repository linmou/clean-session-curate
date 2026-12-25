#!/usr/bin/env node
// Runs the real anonymize -> chunk -> scrub -> package path on a synthetic session, as the pre-export gate.
// Needs only a writable folder: no symlinks, copied scripts, or mocked commands.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptsDir = dirname(fileURLToPath(import.meta.url));

function check(condition, message) {
  if (!condition) throw new Error(message);
}

function run(name, args) {
  return spawnSync(process.execPath, [join(scriptsDir, name), ...args], { encoding: "utf8" });
}

function runOk(step, name, args) {
  const result = run(name, args);
  check(result.status === 0, `${step}: ${(result.stderr || result.error?.message || "no error output").trim()}`);
  return result.stdout;
}

function smoke(work) {
  const target = join(work, "smoketarget");
  const exportDir = join(target, "session-export");
  const shards = join(work, "shards");
  const archive = join(target, "session-export.zip");
  const [input, profile, terms, session] = [join(work, "in.jsonl"), join(work, "profile.json"), join(work, "terms.json"), join(exportDir, "claude_001.jsonl")];
  mkdirSync(exportDir, { recursive: true });

  const planted = ["Smoke Tester", "smoketarget", "C--Users-Smoke", "smoke.tester@mail.example", "smokesecret123456", "冒烟测试员"];
  const content = `keep-this-text ${target} C:\\Users\\Smoke Tester\\app\\a.js C--Users-Smoke-Tester-app smoke.tester@mail.example API_KEY=smokesecret123456 冒烟测试员`;
  writeFileSync(input, `${JSON.stringify({ type: "user", cwd: target, message: { role: "user", content } })}\r\n`);
  writeFileSync(profile, JSON.stringify({ home: "C:\\Users\\Smoke Tester", targetRoot: target }));
  writeFileSync(terms, JSON.stringify({ terms: [{ literal: "冒烟测试员", replacement: "[REDACTED_PERSON]" }] }));

  runOk("anonymize", "anonymize_session.mjs", ["--input", input, "--output", session, "--profile", profile, "--terms", terms]);
  const cleaned = readFileSync(session, "utf8");
  const survivors = planted.filter((value) => cleaned.toLowerCase().includes(value.toLowerCase())).length;
  check(survivors === 0, `anonymize: ${survivors} planted private value(s) survived`);
  check(cleaned.includes("keep-this-text"), "anonymize: ordinary text was lost");

  runOk("chunk", "chunk_for_hunter.mjs", ["--input-dir", exportDir, "--out-dir", shards]);
  const shard = join(shards, "shard_001.txt");
  check(existsSync(shard) && readFileSync(shard, "utf8").includes("keep-this-text"), "chunk: no shard was written");

  writeFileSync(join(exportDir, "manifest.json"), JSON.stringify({ format_version: 2, session_count: 1, agents: { claude: 1 }, ux_language: "en" }));
  const packageArgs = ["--root", target, "--export-dir", exportDir, "--output", archive];
  writeFileSync(session, `${JSON.stringify({ text: `keep-this-text ${target}` })}\n`);
  check(run("package_export.mjs", packageArgs).status !== 0 && !existsSync(archive), "packaging gate: an export containing the target path was accepted");
  runOk("scrub", "scrub_export_paths.mjs", ["--root", target, "--export-dir", exportDir]);
  check(!readFileSync(session, "utf8").includes("smoketarget"), "scrub: the target path survived");
  runOk("package", "package_export.mjs", packageArgs);
  check(existsSync(archive), "package: no archive was written");
}

let work;
try {
  const index = process.argv.indexOf("--work-dir");
  const parent = index === -1 ? tmpdir() : process.argv[index + 1];
  check(parent, "missing value for --work-dir");
  work = mkdtempSync(join(resolve(parent), "session-curate-smoke-"));
  smoke(work);
  console.log("smoke: ok");
} catch (error) {
  console.error(`smoke: failed (${error.message})`);
  process.exitCode = 1;
} finally {
  if (work) rmSync(work, { recursive: true, force: true, maxRetries: 3 });
}
