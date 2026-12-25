// Shared cross-platform helpers for this skill's command-line scripts.
import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

// True when the module at metaUrl is the script Node was started with. Compares physical paths, so it
// holds for linked skill directories, spaces, non-ASCII names, and Windows separators or drive-letter case.
export function isMainModule(metaUrl, entry = process.argv[1], { platform = process.platform, toPath = fileURLToPath, realpath = realpathSync.native } = {}) {
  if (!entry) return false;
  const physical = (path) => {
    let resolved = path;
    try { resolved = realpath(path); } catch { /* keep the given path when it cannot be resolved */ }
    return platform === "win32" ? resolved.replaceAll("/", "\\").toLowerCase() : resolved;
  };
  return physical(toPath(metaUrl)) === physical(entry);
}

// Windows PowerShell 5.1 writes a byte order mark with `-Encoding utf8`, which JSON.parse rejects.
export function readText(path) {
  return readFileSync(path, "utf8").replace(/^\uFEFF/, "");
}
