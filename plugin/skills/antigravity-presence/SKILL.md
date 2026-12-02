---
name: antigravity-presence
description: >-
  Monitor Antigravity IDE live telemetry, per-skill token usage and percentage
  breakdowns, context window fullness, daemon health, and sanitized crash
  reports, or open the interactive Antigravity Presence sidebar panel.
---

# Antigravity Presence

Use the `antigravity-presence` MCP tools to inspect local IDE/agent observability, track per-skill token consumption, check context window pressure, monitor daemon/RPC health, and record sanitized crash diagnostics. All data stays strictly local on `127.0.0.1:41177`.

## Available MCP Tools

### 1. `open_presence_panel`
Opens the interactive **Antigravity Presence** MCP App panel (`ui://antigravity-presence/sidebar.html`) in the auxiliary pane or global view, displaying live agent status, per-skill token bars, and system health.
- **When to use**: The user asks to open, show, or view the Antigravity Presence sidebar, dashboard, or live status panel.
- **Arguments**: `{}` (no required arguments).

### 2. `get_telemetry`
Returns the current `TrackerSnapshot` from the local daemon, including active agents, session duration, total session/lifetime tokens, per-model token stats, recent conversations, and daily usage.
- **When to use**: The user asks for overall session stats, active agents, current model usage, or total token consumption.
- **Arguments**: `{}` (no required arguments).

### 3. `get_skill_tokens`
Returns the per-skill token and percentage breakdown (`SkillTokenShare[]`), sorted descending by total tokens. Each entry includes:
- `skillName`: Name of the invoked skill.
- `tokens`: Token usage record (`inputTokens`, `cacheReadTokens`, `outputTokens`, `totalTokens`).
- `percentageOfTotal`: Share of total skill token consumption (`0–100`).
- `invocations`: Number of skill runs.
- `avgTokensPerRun`: Average tokens consumed per invocation.
- `lastUsedAt`: ISO timestamp of the most recent run.
- **When to use**: The user asks which skills use the most tokens, wants a per-skill cost/token breakdown, or asks for skill usage percentages.
- **Arguments**: `{}` (no required arguments; optional filtering if supported by the server).

### 4. `get_context_fullness`
Returns `ContextWindowMetrics` for the active conversation/model:
- `usedTokens`, `maxTokens`, `percentFull`, `model`, and `isNearLimit`.
- **When to use**: The user asks how full the context window is, whether compaction is needed, or why context is near its limit.
- **Arguments**: `{}` (no required arguments).

### 5. `get_health`
Returns `HealthStatus` from the local daemon (`GET /api/health`), including daemon uptime, PID, port (`41177`), Discord RPC socket state, hook forwarder latency, and active IDE sync clients.
- **When to use**: The user asks if Discord RPC or the Presence daemon is running, healthy, or connected, or is troubleshooting missing presence updates.
- **Arguments**: `{}` (no required arguments).

### 6. `report_crash`
Submits a sanitized `CrashReport` to the local daemon (`POST /api/crash`), which strips filesystem paths, secrets, tokens, and prompt text before appending to `~/.gemini/antigravity/crash-reports.jsonl` (rotated at 500 entries).
- **When to use**: A component (`hook-forwarder`, `mcp-server`, `daemon`, or `extension`) encounters an unexpected error that should be logged locally for diagnostics.
- **Privacy rule**: Never include raw user prompts, source code, environment variables, or full home/workspace paths in crash report fields.

## Workflow Guidance
- Prefer `get_skill_tokens` over `get_telemetry` when the user only needs per-skill token & percentage breakdowns.
- Recommend `open_presence_panel` when the user wants a visual, auto-refreshing view or wants to trigger actions (`pause_session`, `resume_session`, `reconnect_rpc`).
- If `get_health` reports a disconnected Discord RPC socket or unreachable daemon, inform the user and offer to open the panel or check local daemon status.
