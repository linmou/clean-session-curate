// Recognize the many spellings of a local path that appear in session text.
// Covers \ and /, JSON-escaped \\ and \/, URL-encoding, Git Bash and WSL drive prefixes, and the
// flattened directory keys that harnesses derive from a path (C:\Users\me\app -> C--Users-me-app).

const SEPARATOR = String.raw`(?:[\\/]|%5C|%2F)+`;
// The rest of a path after a masked prefix. Plain "/" tails are left for the generic path masking.
const TAIL = String.raw`(?:(?:\\|%5C|%2F)[^\s"'<>)\]&]*)?`;

function escapeRe(text) {
  return text.replace(/[.*+?^${}()|[\]\\\/]/g, "\\$&");
}

function drivePrefix(letter) {
  return String.raw`(?:(?:\/mnt|\/cygdrive)?\/${letter}(?=[\\/])|${letter}(?::|%3A))`;
}

function pathExpression(path) {
  const parts = path.split(/[\\/]+/).filter(Boolean);
  const drive = /^[A-Za-z]:$/.test(parts[0] ?? "") ? parts.shift()[0] : "";
  if (parts.length === 0) return undefined; // never mask a bare filesystem root
  const names = parts.map((part) => `(?:${[...new Set([part, encodeURIComponent(part), part.replaceAll(" ", "\\ ")])].map(escapeRe).join("|")})`);
  const start = drive ? drivePrefix(drive) + SEPARATOR : /^[\\/]/.test(path) ? SEPARATOR : "";
  return String.raw`${start}${names.join(SEPARATOR)}(?![\p{L}\p{N}_-])`;
}

function keyExpression(path) {
  const windows = /^[A-Za-z]:/.test(path);
  const tokens = path.split(/[^A-Za-z0-9]+/).filter(Boolean);
  if (tokens.length < (windows ? 3 : 2)) return undefined; // too short to be distinctive
  const joined = tokens.join(String.raw`(?:[-_. ]|[^\x00-\x7F])+`);
  return String.raw`(?<![A-Za-z0-9-])${windows ? "" : "-"}${joined}(?![A-Za-z0-9])[\p{L}\p{N}_-]*`;
}

// Expressions for one known folder; the caller chooses the replacement.
export function pathRules(path, flags) {
  if (!path) return [];
  const location = pathExpression(path);
  const key = keyExpression(path);
  return [
    ...(location ? [new RegExp(location + TAIL, flags)] : []),
    ...(key ? [new RegExp(key, flags)] : []),
  ];
}

// Expressions for any Windows home folder, without knowing the account name.
export function windowsHomeRules() {
  const word = String.raw`(?:[\p{L}\p{N}._~$-]|%(?!2F|5C)[0-9A-F]{2})+`;
  // Account names may contain spaces. Extra words count only when a path or quoting delimiter follows.
  const account = String.raw`(?:${word}(?:\\? (?=\p{L})${word}){1,2}(?=[\\/"'\x60<>|,;()\r\n，。；]|%5C|%2F|$)|${word})`;
  const share = String.raw`\\{2,}[\w.$-]+(?:\\+[A-Za-z]\$)?`;
  const tail = String.raw`(?:(?:[\\/]|%5C|%2F)[^\s"'<>)\]&]*)?`;
  return [
    [new RegExp(String.raw`(?:${drivePrefix("[A-Za-z]")}|${share})${SEPARATOR}(?:Users|用户)${SEPARATOR}${account}${tail}`, "giu"), "/home/user/file"],
    [/(?<![A-Za-z0-9-])[A-Za-z]--Users-[\p{L}\p{N}_-]+/giu, "C--Users-user-project"],
    [/(?<![A-Za-z0-9-])[A-Za-z]-Users-[\p{L}\p{N}_-]+/gu, "C--Users-user-project"],
  ];
}

export function literalVariants(paths) {
  return [...new Set(paths.flatMap((path) => [path, path.replaceAll("/", "\\"), path.replaceAll("\\", "/")]))].sort((a, b) => b.length - a.length);
}

// Build the target-folder matcher shared by the export scrub and the packaging gate, so both agree.
export function targetMatcher(paths, windows = process.platform === "win32") {
  const literals = literalVariants(paths).map((path) => new RegExp(escapeRe(path), windows ? "gi" : "g"));
  const spellings = paths.flatMap((path) => pathRules(path, windows ? "giu" : "gu"));
  const expressions = [...spellings, ...literals];
  return {
    replace: (text) => expressions.reduce((value, expression) => value.replace(expression, "/project"), text),
    found: (text) => expressions.some((expression) => text.search(expression) !== -1),
  };
}
