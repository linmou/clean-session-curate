// Shared test helpers for fixtures that must work on every platform and supported Node.js version.
import { copyFileSync, mkdirSync, readdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";

// Returns undefined on success, or a skip reason when link creation is denied.
// Hosted CI must never lose this coverage silently, so denial stays an error there.
export function linkDenial(target, path, kind) {
  const type = kind === "dir" && process.platform === "win32" ? "junction" : kind;
  try {
    symlinkSync(target, path, type);
    return undefined;
  } catch (error) {
    if (process.env.GITHUB_ACTIONS || !["EPERM", "EACCES"].includes(error.code)) throw error;
    return `${kind} links are not permitted here (${error.code})`;
  }
}

// Copy a folder file by file: recursive cpSync misplaces files below non-ASCII paths on Windows with Node.js 22.
export function copyFolder(from, to) {
  mkdirSync(to, { recursive: true });
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const [source, target] = [join(from, entry.name), join(to, entry.name)];
    if (entry.isDirectory()) copyFolder(source, target);
    else copyFileSync(source, target);
  }
}
