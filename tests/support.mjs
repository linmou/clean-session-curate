// Shared test helper: create links without failing on platforms or sandboxes that deny them.
import { symlinkSync } from "node:fs";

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
