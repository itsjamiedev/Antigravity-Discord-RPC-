# Antigravity Presence — Privacy & Isolation Rules

These rules apply whenever the `antigravity-presence` plugin is enabled.

## 1. Strict 10-Field Whitelist (Hook Forwarder & Ingest)
- **Allowed keys only**: Telemetry payloads leaving `hook-forwarder` or entering `POST /api/ingest` must contain **only** the 10 whitelisted fields:
  `event`, `conversationId`, `modelName`, `toolName`, `stepIdx`, `invocationNum`, `terminationReason`, `fullyIdle`, `hasError`, `timestamp`.
- **Unconditionally stripped at the edge**: Never log, store, forward, or pass through user prompts (`lastUserInput`), source code, file diffs, tool arguments (`toolCall.args`), raw error strings, environment variables, or filesystem paths (`workspacePaths`, `transcriptPath`, `artifactDirectoryPath`).
- **Path-rejection**: Identifier fields (`conversationId`, `modelName`, `toolName`, `terminationReason`) must reject path separators (`/` or `\`) and drive prefixes. Manual editor state may include only the file basename (`fileName`), never full directory paths.

## 2. Sanitized Crash Reports
- Crash reports submitted via `report_crash` or `POST /api/crash` and written to `~/.gemini/antigravity/crash-reports.jsonl` must be strictly sanitized before persistence:
  - Strip all home/workspace directory paths, tokens, API keys, secrets, environment variables, and prompt/code snippets.
  - Record only high-level component, error code/name, sanitized summary, and timestamp.
- Local crash log files rotate at 500 entries and never leave the machine.

## 3. Local-Only `127.0.0.1` Execution
- All local HTTP/SSE/API traffic (daemon ingest, health, crash, and dashboard endpoints) must bind exclusively to `127.0.0.1` (default port `41177`). Never bind to `0.0.0.0` or external interfaces.
- The MCP server runs over local `stdio` and communicates solely with the local `127.0.0.1` daemon.
- Never transmit telemetry, crash reports, token counts, or conversation metadata to external or remote servers.
