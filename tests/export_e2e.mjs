#!/usr/bin/env node
// End-to-end export as the current OS user: discover -> anonymize -> chunk -> terms -> scrub -> package -> inspect the ZIP.
// All data is synthetic. Writes only below the user's home. Usage: node tests/export_e2e.mjs
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir, userInfo } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const scripts = join(dirname(dirname(fileURLToPath(import.meta.url))), "scripts");
const failures = [];
const expect = (ok, label) => { console.log(`${ok ? "ok" : "FAIL"} - ${label}`); if (!ok) failures.push(label); };
function run(name, ...args) {
  const result = spawnSync(process.execPath, [join(scripts, name), ...args], { encoding: "utf8" });
  expect(result.status === 0, `${name} exits 0${result.status === 0 ? "" : `: ${(result.stderr || "").trim()}`}`);
  return result.stdout;
}

const home = homedir();
const account = basename(home);
const projects = mkdtempSync(join(home, "e2e-"));
const sessions = join(home, ".codex", "sessions", basename(projects));
const temp = mkdtempSync(join(tmpdir(), "e2e-"));
try {
  const target = join(projects, "毕业 项目");
  const exportDir = join(target, "session-export");
  mkdirSync(exportDir, { recursive: true });
  mkdirSync(sessions, { recursive: true });
  const slashes = target.replaceAll("\\", "/");
  const secrets = ["欧阳测试", "e2e.owner@mail.example", "sk-e2eSECRET1234567890abcdef", "毕业 项目", basename(projects)];
  if (account.length >= 4) secrets.push(account);
  const text = `KEEP-ME ${join(target, "src", "a.js")} | ${slashes}/b.js | ${encodeURI(slashes)}/c.js | ${JSON.stringify(target)} | 欧阳测试 e2e.owner@mail.example API_KEY=sk-e2eSECRET1234567890abcdef`;
  const records = [
    { type: "session_meta", payload: { originator: "codex_cli", cwd: target } },
    { type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text }] } },
  ];
  const source = join(sessions, "rollout.jsonl");
  const raw = records.map((record) => JSON.stringify(record)).join("\r\n") + "\r\n";
  writeFileSync(source, raw);

  const found = JSON.parse(run("find_repo_sessions.mjs", "--target", target) || "{}");
  expect(found.sessions?.length === 1, "the session is discovered for a non-ASCII target with a space");

  const [profile, terms, exported] = [join(temp, "profile.json"), join(temp, "terms.json"), join(exportDir, "codex_001.jsonl")];
  writeFileSync(profile, `\uFEFF${JSON.stringify({ user: userInfo().username, home, targetRoot: target, gitUserEmail: "e2e.owner@mail.example" })}`);
  writeFileSync(terms, JSON.stringify({ terms: [{ literal: "欧阳测试", replacement: "[REDACTED_PERSON]" }] }));
  run("anonymize_session.mjs", "--input", source, "--output", exported, "--profile", profile);
  run("chunk_for_hunter.mjs", "--input-dir", exportDir, "--out-dir", join(temp, "shards"));
  let shards = [];
  try { shards = readdirSync(join(temp, "shards")).filter((name) => /^shard_\d+\.txt$/.test(name)); } catch { /* reported below */ }
  expect(shards.length > 0, "chunk_for_hunter.mjs writes shards");
  run("anonymize_session.mjs", "--input", exported, "--output", exported, "--terms", terms);
  run("scrub_export_paths.mjs", "--root", target, "--export-dir", exportDir);
  writeFileSync(join(exportDir, "manifest.json"), JSON.stringify({ format_version: 2, session_count: 1, agents: { claude: 0, codex: 1, copilot: 0, gemini: 0 }, ux_language: "zh", cleaning: "capsule-select-all", capsule_version: "1.0.0" }));
  const archive = join(target, "session-export.zip");
  run("package_export.mjs", "--root", target, "--export-dir", exportDir, "--output", archive);

  const unpacked = join(temp, "unpacked");
  mkdirSync(unpacked);
  if (process.platform === "win32") {
    execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::ExtractToDirectory($env:E2E_ZIP, $env:E2E_OUT)"], { env: { ...process.env, E2E_ZIP: archive, E2E_OUT: unpacked } });
  } else execFileSync("unzip", ["-q", archive, "-d", unpacked]);
  const delivered = readdirSync(unpacked).map((name) => readFileSync(join(unpacked, name), "utf8")).join("\n");
  expect(delivered.includes("KEEP-ME"), "ordinary text is kept in the ZIP");
  secrets.forEach((value, index) => expect(![value, encodeURIComponent(value)].some((form) => delivered.toLowerCase().includes(form.toLowerCase())), `planted private value ${index + 1}/${secrets.length} is absent from the ZIP`));
  expect(readFileSync(source, "utf8") === raw, "the raw session is unchanged");
} catch (error) {
  expect(false, `unexpected error: ${error.message}`);
} finally {
  for (const path of [projects, sessions, temp]) rmSync(path, { recursive: true, force: true, maxRetries: 3 });
}
console.log(failures.length ? `e2e: failed (${failures.length})` : "e2e: ok");
process.exitCode = failures.length ? 1 : 0;
