---
name: clean-session-curate
description: Create a local, anonymized, zipped export of current-project coding-agent sessions while preserving raw sources and choosing an evidence-based UX language.
---

# Session Curate

Create `session-export/` from sessions that can be proven to belong to a user-confirmed target folder. The folder may be outside Git. Raw source sessions are never changed.

## Discover

1. Select `TARGET_FOLDER` before environment preparation or discovery:
   - If the invocation names a folder, normalize it to an absolute path and treat that explicit folder as confirmed.
   - Otherwise, when Git is available and the current directory belongs to a repository, resolve its root and ask exactly: `Use the current Git repository at <path> as the target folder?`
   - If the user declines, Git is unavailable, or the current directory is outside Git, ask the user to specify a target folder.
   - Continue only after the selected path exists and is a directory.
2. Resolve this skill directory. Before invoking its Node preparation script, check that Node.js 20+ and npm are available. If either is missing or Node is too old, inspect the OS and available package manager, show the user the exact version-satisfying installation command, and obtain approval before running it. Never install system software, request elevation, or run a system package-manager command without that approval.
3. Run `npm run build` in this skill directory. This checks the platform archive tools (PowerShell `Compress-Archive` on Windows, or `zip` and `unzip` on Unix), automatically installs the locked repository-local Capsule dependency when needed, runs a smoke check of the real anonymize, chunk, scrub, and package scripts on a synthetic session, and runs the privacy test suites. Git is not a prerequisite. Repository-local npm preparation needs no additional approval. If a system tool is missing, inspect the OS and package manager, show the exact installation command, ask once before running it, then rerun `npm run build`. Continue only after the build reports `environment: ready` and `smoke: ok` and every privacy test passes. This is a hard gate: on any failure do not export. If the temporary folder itself is not writable, set `TEMP`/`TMP` (Windows) or `TMPDIR` (Unix) to a writable folder outside `TARGET_FOLDER` and rerun. `npm test` runs the full development suite, whose fixtures also need links, copied scripts, and mocked commands; it is for contributors and CI, not a condition for exporting.
   - Windows: if PowerShell blocks `npm` because running scripts is disabled, use `npm.cmd run build`.
4. Determine the active harness and installed version from the current runtime, executable metadata, environment, configuration, or installed package information. Do not infer it from arbitrary home-directory files.
5. Compare the stored format with Capsule `1.0.0` support. A nominally supported harness with a newer incompatible format uses the conversion procedure below.
6. Run `node "<skill>/scripts/find_repo_sessions.mjs" --target "$TARGET_FOLDER"` from any working directory. It recursively discovers compatible Claude Code, Codex, Copilot, and Gemini candidates under the current user's known roots. When OpenCode is installed, it also uses OpenCode's read-only `db path` command and a fixed `SELECT id, directory FROM session` query against its user store (normally `~/.local/share/opencode/opencode.db`). Each proven OpenCode result contains `agent: "opencode"`, the authoritative database `path`, and its `sessionId`. Missing or unreadable OpenCode data does not block native discovery. The command returns absolute `target`, sorted `sessions`, and aggregate `skipped`.
7. Symlink semantics are explicit: `target` in the JSON output is the lexical absolute path selected by the user, while existing recorded directories are canonicalized and checked with segment-safe physical containment. A missing recorded directory falls back to segment-safe lexical containment against both the selected alias and its canonical target. Claude Code, Codex, Copilot, and OpenCode records can therefore match either alias form without admitting a symlink escape. Gemini's Capsule format has `projectHash`, not a recoverable `cwd`; accept only the exact SHA-256 hash of the selected alias or its canonical target, and exclude descendant Gemini launches.
8. Discovery is read-only. State the selected count, nonzero aggregate skipped count, Capsule's `Select all` cleaning, raw-source preservation, and whether conversion copies are needed. Then ask exactly once for export approval: `Found N target-folder sessions. Create cleaned upload copies?`

## Unsupported Formats

Before approval, inspect the installed harness package/source. Then use official documentation, the official repository, and the release/tag matching the installed version to identify its authoritative session root, boundary, source format, and target-location mapping. Never infer ownership from conversation text, tool data, or arbitrary nested `cwd` fields. Exclude any candidate whose target-folder ownership is not provable.

For discovered OpenCode records, treat the database path and `sessionId` as one logical source. After approval, run `opencode export <sessionId>` into the isolated temporary directory; never copy, edit, or package the database, WAL, or shared-memory files. Validate and convert that exported JSON through the same unsupported-format rules below.

After approval only, create one isolated temporary directory and record only files created there. Convert copies, never sources. Prefer the matching native Capsule format for a newer known harness; otherwise use the closest public event model, defaulting to Claude JSONL. Preserve event order, roles, timestamps, tool calls/results, text, and authoritative project location when representable; omit unmappable metadata. Use anonymous sequential IDs and a lowercase ASCII source-harness slug (`[a-z0-9-]`, reserved native names gain `-external`). Validate each conversion as accepted Capsule JSON/JSONL, export it with `Select all`, then delete only the authorized temporary files. Rehash raw sources before and after conversion; cleanup failure means the export is not ready.

## Export (Zero-Leak 4-Pass Hybrid Pipeline)

1. Require `TARGET_FOLDER/session-export/` to be absent or empty. Build a temporary in-memory/temp-file local workspace profile (read-only: `TARGET_FOLDER`, `$HOME`, `$USER`, `git -C "$TARGET_FOLDER" config user.name/user.email`, and `git -C "$TARGET_FOLDER" remote -v` org + repo slug). Never save this profile into `session-export/` or the ZIP.
   - Write it as UTF-8 JSON with these keys, omitting unknown ones: `{"user","home","targetRoot","gitUserName","gitUserEmail","gitRemoteOrg","gitRemoteRepo"}`. Other keys are ignored.
   - Windows: use `$env:USERNAME` for `user` and `$env:USERPROFILE` for `home` (PowerShell has no `$USER`), and `$env:TEMP` for temporary files. Escape backslashes in JSON or generate it with `ConvertTo-Json`. `$TARGET_FOLDER` and `<...>` in the commands below are placeholders: substitute the absolute paths.
2. **Pass 1 — Deterministic Non-Interactive Structural Scrub**: Process selected sources in sorted harness/path order using `node "<skill-dir>/scripts/anonymize_session.mjs" --input "<source>" --output "$TARGET_FOLDER/session-export/<source-harness>_NNN.jsonl" --profile "<tmp-profile.json>"`. This strips `thinking`, `system`, `progress`, `session-owner`, `tool_result`, `toolUseResult`, `accountUuid`/`organizationUuid`/`creator_user_id`/`creator_account_id`/`model_provider`, and deterministically scrubs paths (including nested arrays and CJK paths), secrets, emails, IPs, cloud/OAuth/ICP/WeChat IDs, `@handles`, `Git user:`, and commit SHAs while preserving public OSS URLs and standard POSIX binaries. Delete `<tmp-profile.json>` immediately after Pass 1.
3. **Pass 2 — Sharded Multi-Agent Privacy Hunter + Merger (Semantic PII & Prose Discovery)**: Because deterministic regex cannot catch natural-language PII — and a single agent can be overwhelmed by large session corpora — run a sharded multi-agent review:
   - First run `node "<skill-dir>/scripts/chunk_for_hunter.mjs" --input-dir "$TARGET_FOLDER/session-export" --out-dir "<tmp-shards-dir>"` (outside `session-export/`). This partitions the Pass-1 corpus into overlapping shards of size **`max(20% of corpus, 20 KB)`** with **10% boundary overlap** (splitting oversized JSONL lines cleanly so no agent is overwhelmed and no entity is lost across boundaries).
   - Spawn **one read-only Privacy Hunter subagent per shard in parallel**. Each Hunter inspects only its assigned `shard_NNN.txt` for residual PII: person/advisor/participant names (including single-surname CJK shorthand references), universities, companies, departments, labs, IRB numbers, unpublished paper/study titles, org rosters, physical street addresses/local landmarks, internal project/server codenames (including unprefixed distinctive repo suffixes), cross-session personal memory/compensation notes, identifying hardware specs, and residual OTP/JWT/tokens.
   - Spawn **one Merger subagent** to combine all shard Hunter outputs: deduplicate overlapping terms, resolve conflicting tags, propagate cross-shard shorthand variants (e.g., full name in shard 1 → standalone surname/handle in shard 4), drop false positives (existing `[REDACTED...]` placeholders or generic public OSS tools), and emit a single clean temporary JSON file `<tmp-redaction-terms.json>` outside `session-export/`:
   ```json
   {
     "terms": [
       { "literal": "Exact Sensitive Name or Org", "replacement": "[REDACTED_PERSON]" },
       { "literal": "Exact University or Project Title", "replacement": "[REDACTED_ORG]" }
     ]
   }
   ```
   - Single-character literals (such as a bare Chinese surname) are not applied by default, because replacing one character everywhere corrupts ordinary words. Prefer the longer forms that actually occur (surname plus title, `老`/`小` plus surname). Only when every occurrence of that character may be replaced, add `"allowSingleCharacter": true` to its term.
   - Delete `<tmp-shards-dir>` immediately after the Merger finishes.
4. **Pass 3 — Deterministic AST Application of Discovered Terms**: Run `node "<skill-dir>/scripts/anonymize_session.mjs" --input "<file>" --output "<file>" --terms "<tmp-redaction-terms.json>"` on every file in `TARGET_FOLDER/session-export/` (applies longest-first across the parsed JSONL AST with zero JSON corruption). If it warns that terms were not applied, fix those terms and rerun before continuing. Then run `node "<skill-dir>/scripts/scrub_export_paths.mjs" --root "$TARGET_FOLDER" --export-dir "$TARGET_FOLDER/session-export"`. Delete `<tmp-redaction-terms.json>` immediately after Pass 3.
5. **Pass 4 — Blind Zero-Leak Verification Gate (Up to 3 Loops)**: Spawn a **fresh, blind read-only privacy verifier subagent** with access ONLY to `TARGET_FOLDER/session-export/` (`*.jsonl` + `manifest.json`) to attempt owner/entity re-identification.
   - If **any** Critical or High leak (direct PII, person/org/institution name, secret, account UUID, repo/branch/commit identifier, address, or identifying hardware/prose table) survives, feed those literals back into Pass 2 → Pass 3 and re-verify.
   - Do **not** package `session-export.zip` until the Blind Verifier reports **0 Critical/High leaks** (or, after 3 loops, explicitly present any remaining quasi-identifiers to the user for approval before packaging).
6. Determine the UX language from the cleaned selected sessions, not from filenames, account settings, or repository metadata. Use the dominant natural language as a BCP-47 tag; use `und` when no language is clearly dominant.
7. Revalidate exports and raw hashes (for live SQLite databases, verify read-only URI `mode=ro&immutable=1` access). Write `manifest.json` only after success:

```json
{"format_version":2,"session_count":0,"agents":{"claude":0,"codex":0,"copilot":0,"gemini":0},"ux_language":"und","cleaning":"capsule-select-all","capsule_version":"1.0.0"}
```

Replace counts and `ux_language` only. Add sanitized dynamic source-harness counters only for converted sessions; `session_count` equals every counter's sum. Never include paths, IDs, users, repository details, conversion paths, target formats, or URLs.
8. Run `node "<skill-dir>/scripts/package_export.mjs" --root "$TARGET_FOLDER" --export-dir "$TARGET_FOLDER/session-export" --output "$TARGET_FOLDER/session-export.zip"`. On Windows it uses PowerShell `Compress-Archive` and .NET ZIP validation; on Unix it uses `zip` and `unzip`. The archive sits next to, not inside, `session-export/`, and contains exactly contiguous numbered JSON/JSONL exports plus `manifest.json`. Never include raw sessions, conversion files, `<tmp-redaction-terms.json>`, or the zip itself. Report readiness only after this command succeeds.
