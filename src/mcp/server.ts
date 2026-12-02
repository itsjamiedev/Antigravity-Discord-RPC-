/**
 * Antigravity Presence — Stdio MCP Server & MCP App Host
 *
 * Exposes:
 *   - Resource: `ui://antigravity-presence/sidebar.html` (text/html;profile=mcp-app)
 *   - Model + App Tools:
 *       open_presence_panel, get_telemetry, get_skill_tokens,
 *       get_context_fullness, get_health, report_crash
 *   - App-Only Tools (visibility: ["app"]):
 *       app_refresh_telemetry, app_trigger_action
 */

import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import {
  DEFAULT_DAEMON_HOST,
  DEFAULT_DAEMON_PORT,
  HOOK_EVENTS,
  type ContextWindowMetrics,
  type CrashReport,
  type HealthStatus,
  type McpAppAction,
  type SkillTokenShare,
  type TrackerSnapshot,
} from '../shared/types.js';
import { CrashReporter, sanitizeCrashReport, sanitizeCrashString } from '../daemon/health.js';
import { computeSkillTokenShares, TokenStore } from '../tracker/token-store.js';

export const SIDEBAR_RESOURCE_URI = 'ui://antigravity-presence/sidebar.html';
export const MCP_APP_MIME_TYPE = 'text/html;profile=mcp-app';

export interface PresenceMcpServerOptions {
  daemonPort?: number;
  sidebarHtmlPath?: string;
  tokenStorePath?: string;
  crashReportPath?: string;
}

const FALLBACK_SIDEBAR_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Antigravity Presence</title>
  <style>
    body {
      margin: 0;
      padding: 16px;
      background: #0F1211;
      color: #E6E2D8;
      font-family: system-ui, -apple-system, sans-serif;
    }
    .card {
      border: 1px solid rgba(230, 226, 216, 0.14);
      border-radius: 10px;
      padding: 14px;
    }
    .accent { color: #E0FF66; font-weight: 600; }
  </style>
</head>
<body>
  <div class="card">
    <div class="accent">Antigravity Presence</div>
    <p>Sidebar bundle not found. Run <code>npm run build</code> to generate <code>dist/mcp-app-sidebar.html</code>.</p>
  </div>
</body>
</html>`;

export function sanitizeCrashMessage(rawMessage: string): string {
  return sanitizeCrashString(rawMessage, 500);
}

function resolveSidebarHtml(customPath?: string): string {
  const candidates = [
    customPath,
    process.env['ANTIGRAVITY_PRESENCE_SIDEBAR_HTML'],
    path.resolve(__dirname, 'mcp-app-sidebar.html'),
    path.resolve(process.cwd(), 'dist', 'mcp-app-sidebar.html'),
  ].filter((p): p is string => typeof p === 'string' && p.trim().length > 0);

  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) {
        const content = fs.readFileSync(candidate, 'utf8');
        if (content.trim().length > 0) {
          return content;
        }
      }
    } catch {
      // Try next candidate
    }
  }

  return FALLBACK_SIDEBAR_HTML;
}

function requestDaemonJson<T>(
  port: number,
  method: 'GET' | 'POST',
  urlPath: string,
  body?: unknown,
  timeoutMs: number = 1500
): Promise<{ status: number; data: T | null }> {
  return new Promise((resolve) => {
    const payloadStr = body !== undefined ? JSON.stringify(body) : undefined;
    const req = http.request(
      {
        hostname: DEFAULT_DAEMON_HOST,
        port,
        path: urlPath,
        method,
        timeout: timeoutMs,
        headers:
          payloadStr !== undefined
            ? {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(payloadStr),
              }
            : undefined,
      },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          raw += chunk;
        });
        res.on('end', () => {
          try {
            const parsed = raw.trim().length > 0 ? (JSON.parse(raw) as T) : null;
            resolve({ status: res.statusCode ?? 0, data: parsed });
          } catch {
            resolve({ status: res.statusCode ?? 0, data: null });
          }
        });
      }
    );

    req.on('error', () => {
      resolve({ status: 0, data: null });
    });
    req.on('timeout', () => {
      req.destroy();
      resolve({ status: 0, data: null });
    });

    if (payloadStr !== undefined) {
      req.write(payloadStr);
    }
    req.end();
  });
}

function buildFallbackSnapshot(tokenStorePath?: string): TrackerSnapshot {
  const store = new TokenStore(tokenStorePath);
  try {
    const totalTokens = store.getTotalCumulativeTokens();
    const modelStats = store.getModelStats();
    const dailyUsage = store.getDailyUsage();
    const tokenBreakdown = store.getTokenBreakdown();
    const skillStats = store.getSkillStats();
    const skillTokenShares = computeSkillTokenShares(skillStats);
    const nowIso = new Date().toISOString();

    return {
      session: {
        sessionId: 'offline-local',
        startedAt: nowIso,
        lastActivityAt: nowIso,
        activeAgentCount: 0,
        totalConversations: 0,
        totalEventsProcessed: 0,
        tokens: totalTokens,
        lifetimeTokens: totalTokens,
        tokenBreakdown,
      },
      agents: [],
      activeAgents: [],
      conversations: [],
      modelStats,
      dailyUsage,
      lifetimeTokens: totalTokens,
      tokenBreakdown,
      skillStats,
      skillTokenShares,
      contextWindow: {
        usedTokens: 0,
        maxTokens: 1_000_000,
        percentFull: 0,
        model: modelStats[0]?.model ?? 'Gemini',
        isNearLimit: false,
      },
    };
  } finally {
    store.close();
  }
}

function buildOfflineHealth(port: number): HealthStatus {
  return {
    status: 'down',
    daemon: {
      running: false,
      pid: 0,
      uptimeSeconds: 0,
      port,
      version: '2.3.1',
    },
    discord: {
      connected: false,
      state: 'disconnected',
      lastError: 'Daemon not reachable on 127.0.0.1',
    },
    storage: {
      sqliteOk: true,
      tokenStoreOk: true,
      spooledEvents: 0,
    },
    recentCrashCount: 0,
    checkedAt: new Date().toISOString(),
  };
}

function normalizeSnapshotWithSkillShares(snapshot: TrackerSnapshot): TrackerSnapshot {
  const shares: SkillTokenShare[] =
    snapshot.skillTokenShares && snapshot.skillTokenShares.length > 0
      ? snapshot.skillTokenShares
      : computeSkillTokenShares(snapshot.skillStats ?? []);

  return {
    ...snapshot,
    skillTokenShares: shares,
  };
}

export function createPresenceMcpServer(options: PresenceMcpServerOptions = {}): McpServer {
  const daemonPort = options.daemonPort ?? DEFAULT_DAEMON_PORT;
  const crashReportPath =
    options.crashReportPath ??
    path.join(os.homedir(), '.gemini', 'antigravity', 'crash-reports.jsonl');

  const server = new McpServer(
    {
      name: 'antigravity-presence',
      version: '2.3.1',
    },
    {
      capabilities: {
        resources: {},
        tools: {},
      },
    }
  );

  // 1. UI Resource: ui://antigravity-presence/sidebar.html
  server.registerResource(
    'Antigravity Presence Sidebar',
    SIDEBAR_RESOURCE_URI,
    {
      description: 'Interactive Antigravity Presence telemetry and health sidebar',
      mimeType: MCP_APP_MIME_TYPE,
      _meta: {
        ui: {
          prefersBorder: false,
        },
      },
    },
    async () => ({
      contents: [
        {
          uri: SIDEBAR_RESOURCE_URI,
          mimeType: MCP_APP_MIME_TYPE,
          text: resolveSidebarHtml(options.sidebarHtmlPath),
        },
      ],
    })
  );

  async function fetchTelemetrySnapshot(): Promise<{ snapshot: TrackerSnapshot; daemonOnline: boolean }> {
    const res = await requestDaemonJson<TrackerSnapshot>(daemonPort, 'GET', '/api/overview');
    if (res.status === 200 && res.data && res.data.session) {
      return {
        snapshot: normalizeSnapshotWithSkillShares(res.data),
        daemonOnline: true,
      };
    }
    return {
      snapshot: buildFallbackSnapshot(options.tokenStorePath),
      daemonOnline: false,
    };
  }

  async function fetchHealthStatus(): Promise<HealthStatus> {
    const res = await requestDaemonJson<Partial<HealthStatus>>(daemonPort, 'GET', '/api/health');
    if (res.status === 200 && res.data) {
      if (res.data.daemon && res.data.discord && res.data.storage) {
        return res.data as HealthStatus;
      }
      return {
        status: res.data.status ?? 'ok',
        daemon: {
          running: true,
          pid: 0,
          uptimeSeconds: 0,
          port: daemonPort,
          version: '2.3.1',
        },
        discord: {
          connected: false,
          state: 'unknown',
          lastError: null,
        },
        storage: {
          sqliteOk: true,
          tokenStoreOk: true,
          spooledEvents: 0,
        },
        recentCrashCount: 0,
        checkedAt: new Date().toISOString(),
      };
    }
    return buildOfflineHealth(daemonPort);
  }

  // 2. open_presence_panel({}) with global + aux_pane entrypoints
  server.registerTool(
    'open_presence_panel',
    {
      title: 'Antigravity Presence',
      description: 'Open the Antigravity Presence interactive telemetry, skill token, and health panel.',
      inputSchema: z.object({}).strict(),
      _meta: {
        ui: { resourceUri: SIDEBAR_RESOURCE_URI },
        'com.google.antigravity/ui': {
          entrypoints: [
            { type: 'aux_pane', title: 'Antigravity Presence' },
            { type: 'global', title: 'Antigravity Presence' },
          ],
        },
      },
    },
    async () => {
      const [{ snapshot, daemonOnline }, health] = await Promise.all([
        fetchTelemetrySnapshot(),
        fetchHealthStatus(),
      ]);
      const structured = {
        ...snapshot,
        health,
        daemonOnline,
      };
      return {
        content: [
          {
            type: 'text',
            text: `Antigravity Presence panel ready (daemon: ${daemonOnline ? 'online' : 'offline'}, active agents: ${snapshot.activeAgents.length}).`,
          },
        ],
        structuredContent: structured,
      };
    }
  );

  // 3. get_telemetry
  server.registerTool(
    'get_telemetry',
    {
      title: 'Get Telemetry',
      description: 'Fetch live Antigravity Presence telemetry snapshot (agents, tokens, models, skills, context).',
      inputSchema: z
        .object({
          includeConversations: z.boolean().optional(),
        })
        .strict(),
    },
    async ({ includeConversations }) => {
      const { snapshot, daemonOnline } = await fetchTelemetrySnapshot();
      const resultSnapshot =
        includeConversations === false
          ? { ...snapshot, conversations: [] }
          : snapshot;

      return {
        content: [
          {
            type: 'text',
            text: `Telemetry (${daemonOnline ? 'live' : 'offline cache'}): ${snapshot.activeAgents.length} active agents, ${snapshot.session.tokens.totalTokens} total tokens.`,
          },
        ],
        structuredContent: { ...resultSnapshot, daemonOnline },
      };
    }
  );

  // 4. get_skill_tokens
  server.registerTool(
    'get_skill_tokens',
    {
      title: 'Get Skill Tokens',
      description: 'Get per-skill token consumption, percentageOfTotal, invocations, avgTokensPerRun, and lastUsedAt sorted descending.',
      inputSchema: z
        .object({
          limit: z.number().int().positive().max(100).optional(),
        })
        .strict(),
    },
    async ({ limit }) => {
      const { snapshot } = await fetchTelemetrySnapshot();
      const allShares = snapshot.skillTokenShares ?? [];
      const skillTokenShares =
        typeof limit === 'number' ? allShares.slice(0, limit) : allShares;
      const totalSkillTokens = allShares.reduce((sum, s) => sum + s.tokens.totalTokens, 0);

      const topSkill = skillTokenShares[0];
      return {
        content: [
          {
            type: 'text',
            text: topSkill
              ? `Top skill: ${topSkill.skillName} (${topSkill.tokens.totalTokens} tokens, ${topSkill.percentageOfTotal}%).`
              : 'No skill token usage recorded yet.',
          },
        ],
        structuredContent: {
          skillTokenShares,
          totalSkillTokens,
          totalSkills: allShares.length,
        },
      };
    }
  );

  // 5. get_context_fullness
  server.registerTool(
    'get_context_fullness',
    {
      title: 'Get Context Fullness',
      description: 'Get current context window token usage, limit, percentFull, and near-limit status.',
      inputSchema: z.object({}).strict(),
    },
    async () => {
      const { snapshot } = await fetchTelemetrySnapshot();
      const contextWindow: ContextWindowMetrics = snapshot.contextWindow ?? {
        usedTokens: 0,
        maxTokens: 1_000_000,
        percentFull: 0,
        model: 'Gemini',
        isNearLimit: false,
      };

      return {
        content: [
          {
            type: 'text',
            text: `Context window (${contextWindow.model}): ${contextWindow.percentFull}% (${contextWindow.usedTokens}/${contextWindow.maxTokens} tokens).`,
          },
        ],
        structuredContent: { contextWindow },
      };
    }
  );

  // 6. get_health
  server.registerTool(
    'get_health',
    {
      title: 'Get System Health',
      description: 'Check Antigravity Presence daemon, Discord RPC, SQLite/token storage, and recent crash count.',
      inputSchema: z.object({}).strict(),
    },
    async () => {
      const health = await fetchHealthStatus();
      return {
        content: [
          {
            type: 'text',
            text: `System health: ${health.status} (daemon running: ${health.daemon.running}, discord: ${health.discord.state}).`,
          },
        ],
        structuredContent: { ...health },
      };
    }
  );

  // 7. report_crash
  server.registerTool(
    'report_crash',
    {
      title: 'Report Crash',
      description: 'Submit a sanitized crash report to the Antigravity Presence daemon or local crash log.',
      inputSchema: z
        .object({
          source: z
            .enum(['hook-forwarder', 'mcp-server', 'daemon', 'extension', 'mcp-app'])
            .default('mcp-app'),
          errorName: z.string().min(1).max(128),
          errorCode: z.string().max(64).nullable().optional(),
          message: z.string().min(1).max(2000),
          event: z.enum(HOOK_EVENTS).nullable().optional(),
          timestamp: z.string().min(1).max(64).optional(),
        })
        .strict(),
    },
    async (args) => {
      const report: CrashReport = sanitizeCrashReport({
        source: args.source,
        errorName: args.errorName,
        errorCode: args.errorCode ?? null,
        message: args.message,
        event: args.event ?? null,
        timestamp: args.timestamp,
      });

      const res = await requestDaemonJson<{ accepted?: boolean }>(
        daemonPort,
        'POST',
        '/api/crash',
        report
      );

      let persistedLocally = false;
      if (res.status !== 200) {
        try {
          new CrashReporter({ filePath: crashReportPath }).report(report);
          persistedLocally = true;
        } catch {
          // Best-effort local fallback
        }
      }

      return {
        content: [
          {
            type: 'text',
            text:
              res.status === 200
                ? `Crash report accepted by daemon (${report.source}: ${report.errorName}).`
                : `Crash report recorded locally (${report.source}: ${report.errorName}).`,
          },
        ],
        structuredContent: {
          accepted: res.status === 200 || persistedLocally,
          deliveredToDaemon: res.status === 200,
          report,
        },
      };
    }
  );

  // 8. App-Only: app_refresh_telemetry
  server.registerTool(
    'app_refresh_telemetry',
    {
      title: 'Refresh Telemetry',
      description: 'App-only tool to refresh live telemetry and health for the MCP App sidebar.',
      inputSchema: z.object({}).strict(),
      _meta: {
        ui: {
          visibility: ['app'],
        },
      },
    },
    async () => {
      const [{ snapshot, daemonOnline }, health] = await Promise.all([
        fetchTelemetrySnapshot(),
        fetchHealthStatus(),
      ]);
      return {
        content: [
          {
            type: 'text',
            text: `Refreshed telemetry (daemon: ${daemonOnline ? 'online' : 'offline'}).`,
          },
        ],
        structuredContent: {
          ...snapshot,
          health,
          daemonOnline,
        },
      };
    }
  );

  // 9. App-Only: app_trigger_action
  server.registerTool(
    'app_trigger_action',
    {
      title: 'Trigger Presence Action',
      description: 'App-only tool to trigger pause_session, resume_session, or reconnect_rpc on the daemon.',
      inputSchema: z
        .object({
          action: z.enum(['pause_session', 'resume_session', 'reconnect_rpc']),
          requestedAt: z.string().max(64).optional(),
        })
        .strict(),
      _meta: {
        ui: {
          visibility: ['app'],
        },
      },
    },
    async ({ action, requestedAt }) => {
      const payload: McpAppAction = {
        action,
        requestedAt: requestedAt ?? new Date().toISOString(),
      };

      let res = await requestDaemonJson<{ ok?: boolean; message?: string }>(
        daemonPort,
        'POST',
        '/api/action',
        payload
      );

      // Fallback for DashboardServer routes if /api/action is not mounted
      if (res.status === 404) {
        if (action === 'pause_session') {
          res = await requestDaemonJson(daemonPort, 'POST', '/api/session/pause', {});
        } else if (action === 'resume_session') {
          res = await requestDaemonJson(daemonPort, 'POST', '/api/session/resume', {});
        }
      }

      const ok = res.status === 200 && (res.data?.ok ?? true);
      return {
        content: [
          {
            type: 'text',
            text: ok
              ? `Action '${action}' executed successfully.`
              : `Action '${action}' failed (daemon status: ${res.status}).`,
          },
        ],
        structuredContent: {
          ok,
          action,
          message: res.data?.message ?? (ok ? 'Executed' : 'Daemon unavailable'),
        },
      };
    }
  );

  return server;
}

export async function startStdioMcpServer(options: PresenceMcpServerOptions = {}): Promise<McpServer> {
  const server = createPresenceMcpServer(options);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  return server;
}

const isMainModule =
  typeof require !== 'undefined' &&
  typeof module !== 'undefined' &&
  require.main === module &&
  !process.env['VITEST'];

if (isMainModule) {
  void startStdioMcpServer().catch((err) => {
    process.stderr.write(`[antigravity-presence-mcp] Fatal error: ${String(err)}\n`);
    process.exit(1);
  });
}
