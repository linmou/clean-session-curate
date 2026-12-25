// Tests that Windows account names and project folders never survive anonymization, scrubbing, or the packaging gate.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const script = (name) => fileURLToPath(new URL(`../scripts/${name}`, import.meta.url));

function withWork(body) {
  const work = realpathSync.native(mkdtempSync(join(tmpdir(), "curate-winpath-")));
  try { return body(work); } finally { rmSync(work, { recursive: true, force: true }); }
}

function anonymize(contents, profile, eol = "\n") {
  return withWork((work) => {
    const args = ["--input", join(work, "in.jsonl"), "--output", join(work, "out.jsonl")];
    writeFileSync(args[1], contents.map((content) => JSON.stringify({ type: "user", message: { role: "user", content } })).join(eol));
    if (profile) {
      writeFileSync(join(work, "profile.json"), JSON.stringify(profile));
      args.push("--profile", join(work, "profile.json"));
    }
    const result = spawnSync(process.execPath, [script("anonymize_session.mjs"), ...args], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    return readFileSync(args[3], "utf8").trim().split("\n").map((line) => JSON.parse(line).message.content);
  });
}

// `key` is the account name as harnesses flatten it into project directory keys.
function windowsForms(user, key, project) {
  const encoded = encodeURIComponent(user);
  return [
    `see C:\\Users\\${user}\\${project}\\a.js`,
    `see C:\\\\Users\\\\${user}\\\\${project}\\\\a.js`,
    `see C:/Users/${user}/${project}/a.js`,
    `see c:/users/${user}/${project}/a.js`,
    `see c:\\/Users\\/${user}\\/${project}\\/a.js`,
    `see file:///c%3A/Users/${encoded}/${project}/a.js`,
    `q=C%3A%5CUsers%5C${encoded}%5C${project}`,
    `q=C%3A%2FUsers%2F${encoded}%2F${project}`,
    `ls /c/Users/${user}/${project}`,
    `ls /mnt/c/Users/${user}/${project}`,
    `PS C:\\Users\\${user}> ls`,
    `"C:\\Users\\${user}"`,
    `C:\\Users\\${user}`,
    `\\\\fileserver\\Users\\${user}\\${project}`,
    `key c--Users-${key}-${project}`,
    `key C--Users-${key}-${project} done`,
    `key c-Users-${key}-${project}`,
    { [`C:\\Users\\${user}\\${project}`]: { command: `python -c "open('C:\\\\Users\\\\${user}\\\\x')"` } },
  ];
}

for (const [user, key, needles] of [
  ["zoequill", "zoequill", ["zoequill"]],
  ["Zoe Quill", "Zoe-Quill", ["zoe", "quill"]],
  ["zoe.quill", "zoe-quill", ["zoe", "quill"]],
  ["测试用户", "----", ["测试用户", encodeURIComponent("测试用户").toLowerCase()]],
]) {
  for (const withProfile of [false, true]) {
    test(`removes Windows account "${user}" from every path form ${withProfile ? "with" : "without"} a profile`, () => {
      const project = "budgetapp";
      const forms = windowsForms(user, key, project);
      const profile = withProfile ? { home: `C:\\Users\\${user}`, targetRoot: `C:\\Users\\${user}\\${project}` } : undefined;
      anonymize(forms, profile, "\r\n").forEach((content, index) => {
        const text = JSON.stringify(content).toLowerCase();
        for (const needle of [...needles, ...(withProfile ? [project] : [])]) {
          assert.equal(text.includes(needle), false, `${JSON.stringify(forms[index])} -> ${text}`);
        }
      });
    });
  }
}

test("removes WSL shares, non-C: targets, and project keys of the profiled folders", () => {
  const profile = { home: "D:\\Homes\\Zoe Quill", targetRoot: "E:\\Client Work\\budgetapp" };
  const forms = [
    "\\\\wsl$\\Ubuntu\\home\\zoequill\\x",
    "D:\\Homes\\Zoe Quill\\notes\\a.md",
    "open E:\\Client Work\\budgetapp\\src\\a.js",
    "open e:/client work/budgetapp/src/a.js",
    "E--Client-Work-budgetapp",
  ];
  const text = JSON.stringify(anonymize(forms, profile)).toLowerCase();
  for (const needle of ["zoe", "quill", "client", "budgetapp"]) assert.equal(text.includes(needle), false, text);
});

test("removes macOS and Linux project keys of the profiled home folder", () => {
  const text = JSON.stringify(anonymize(["key -Users-zoequill-Documents-app", "~/.claude/projects/-Users-zoequill/x"], { home: "/Users/zoequill" }));
  assert.equal(text.includes("zoequill"), false, text);
});

test("uses the profile home folder name when no user name is available (USER is unset on Windows)", () => {
  const [text] = anonymize(["whoami prints desktop-1\\zoequill"], { home: "C:\\Users\\zoequill" });
  assert.equal(text.includes("zoequill"), false, text);
});

test("removes a two-character Chinese git user name", () => {
  const [text] = anonymize(["作者是测甲。"], { gitUserName: "测甲" });
  assert.equal(text, "作者是[REDACTED_NAME]。");
});

test("keeps ordinary text that only resembles a Windows path or project key", () => {
  const plain = [
    "Users can read a-users-guide-to-git and pass --home-dir.",
    "ratio C: 5/6 and either/or",
    "the user's c--users flag",
  ];
  assert.deepEqual(anonymize(plain, { home: "C:\\Users\\zoequill", targetRoot: "C:\\Users\\zoequill\\budgetapp" }), plain);
  const [text] = anonymize(["copy C:\\Users\\zoequill\\a.txt D:\\out then review the summary"]);
  assert.match(text, /then review the summary$/);
});

test("export scrub and packaging gate cover escaped, URL-encoded, and flattened target paths", () => withWork((work) => {
  const root = join(work, "quillzoe budget");
  const exportDir = join(root, "session-export");
  mkdirSync(exportDir, { recursive: true });
  const backslash = root.replaceAll("/", "\\");
  const forms = [
    backslash.replaceAll("\\", "\\\\"),
    root.split(/[\\/]/).map((part) => part.endsWith(":") ? part : encodeURIComponent(part)).join("/"),
    encodeURIComponent(root),
    root.replace(/[^A-Za-z0-9]/g, "-"),
  ];
  writeFileSync(join(exportDir, "manifest.json"), JSON.stringify({ format_version: 2, session_count: 1, agents: { codex: 1 }, ux_language: "en" }));
  const pack = () => spawnSync(process.execPath, [script("package_export.mjs"), "--root", root, "--export-dir", exportDir, "--output", join(root, "session-export.zip")], { encoding: "utf8" });
  for (const form of forms) {
    writeFileSync(join(exportDir, "codex_001.jsonl"), `${JSON.stringify({ text: `at ${form} end` })}\n`);
    const refused = pack();
    assert.notEqual(refused.status, 0, `the gate accepted ${form}`);
    assert.match(refused.stderr, /repository path/i);
  }
  writeFileSync(join(exportDir, "codex_001.jsonl"), `${JSON.stringify({ forms })}\n`);
  const scrubbed = spawnSync(process.execPath, [script("scrub_export_paths.mjs"), "--root", root, "--export-dir", exportDir], { encoding: "utf8" });
  assert.equal(scrubbed.status, 0, scrubbed.stderr);
  assert.equal(readFileSync(join(exportDir, "codex_001.jsonl"), "utf8").includes("quillzoe"), false);
  const packed = pack();
  assert.equal(packed.status, 0, packed.stderr);
}));

test("accepts profile, terms, sessions, and manifest saved with a byte order mark by Windows PowerShell", () => withWork((work) => {
  const exportDir = join(work, "session-export");
  mkdirSync(exportDir);
  const bom = "\uFEFF";
  const session = join(exportDir, "codex_001.jsonl");
  writeFileSync(join(work, "in.jsonl"), `${bom}${JSON.stringify({ type: "user", message: { content: "ask Zoe Quill" } })}\r\n`);
  writeFileSync(join(work, "profile.json"), `${bom}${JSON.stringify({ home: "C:\\Users\\zoequill" })}`);
  writeFileSync(join(work, "terms.json"), `${bom}${JSON.stringify({ terms: [{ literal: "Zoe Quill", replacement: "[REDACTED_PERSON]" }] })}`);
  const run = (name, ...args) => {
    const result = spawnSync(process.execPath, [script(name), ...args], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
  };
  run("anonymize_session.mjs", "--input", join(work, "in.jsonl"), "--output", session, "--profile", join(work, "profile.json"), "--terms", join(work, "terms.json"));
  assert.match(readFileSync(session, "utf8"), /ask \[REDACTED_PERSON\]/);
  writeFileSync(join(exportDir, "manifest.json"), `${bom}${JSON.stringify({ format_version: 2, session_count: 1, agents: { codex: 1 }, ux_language: "en" })}`);
  run("scrub_export_paths.mjs", "--root", work, "--export-dir", exportDir);
  run("package_export.mjs", "--root", work, "--export-dir", exportDir, "--output", join(work, "session-export.zip"));
}));
