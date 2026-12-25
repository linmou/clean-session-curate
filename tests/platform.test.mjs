// Tests scripts/platform.mjs for entry-point detection, and that chunk_for_hunter.mjs runs from any install path.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, win32 } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { linkDenial } from "./support.mjs";

const scripts = dirname(fileURLToPath(new URL("../scripts/chunk_for_hunter.mjs", import.meta.url)));

test("chunk CLI writes shards from paths with spaces and CJK characters, and through a linked skill directory", async (t) => {
  const work = realpathSync.native(mkdtempSync(join(tmpdir(), "curate-entry-")));
  try {
    const skill = join(work, "技能 folder #1");
    const alias = join(work, "alias");
    const input = join(work, "in");
    cpSync(scripts, join(skill, "scripts"), { recursive: true });
    mkdirSync(input);
    writeFileSync(join(input, "claude_001.jsonl"), `${JSON.stringify({ msg: "hello" })}\r\n`);
    const denied = linkDenial(skill, alias, "dir");
    const run = (root, out) => {
      const result = spawnSync(process.execPath, [join(root, "scripts", "chunk_for_hunter.mjs"), "--input-dir", input, "--out-dir", out], { encoding: "utf8" });
      assert.equal(result.status, 0, result.stderr);
      assert.equal(JSON.parse(result.stdout || "null")?.shard_count, 1);
      assert.equal(existsSync(join(out, "shard_001.txt")), true);
    };
    await t.test("spaces, # and CJK", () => run(skill, join(work, "out1")));
    await t.test("linked skill directory", { skip: denied }, () => run(alias, join(work, "out2")));
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("recognizes a Windows entry point regardless of drive-letter case and separators (simulated)", async (t) => {
  const url = "file:///C:/Users/Jane%20Doe/%E6%8A%80%E8%83%BD/scripts/x.mjs";
  if (fileURLToPath("file:///C:/a", { windows: true }) !== "C:\\a") return t.skip("this Node.js cannot simulate Windows URLs");
  const { isMainModule } = await import("../scripts/platform.mjs");
  const simulated = { platform: "win32", toPath: (value) => fileURLToPath(value, { windows: true }), realpath: win32.resolve };
  assert.equal(isMainModule(url, "C:\\Users\\Jane Doe\\技能\\scripts\\x.mjs", simulated), true);
  assert.equal(isMainModule(url, "c:/users/Jane Doe/技能/scripts/x.mjs", simulated), true);
  assert.equal(isMainModule(url, "C:\\Users\\Jane Doe\\技能\\scripts\\y.mjs", simulated), false);
  assert.equal(isMainModule(url, undefined, simulated), false);
});
