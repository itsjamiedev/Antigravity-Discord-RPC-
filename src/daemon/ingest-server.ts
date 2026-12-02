/**
 * Antigravity Presence — Daemon Ingest Server & Spool Drainer
 *
 * Accepts:
 *   - Whitelisted hook payloads over 127.0.0.1 (`POST /api/ingest`)
 *   - Manual editor state over 127.0.0.1 (`POST /api/editor`)
 *   - Drains offline-spooled events from `spool.jsonl`.
 */

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { z } from 'zod';
import { getDefaultSpoolPath } from '../forwarder/transport.js';
import { assertStrictlyWhitelisted } from '../forwarder/whitelist.js';
import { sanitizeCrashReport } from './health.js';
import {
  DEFAULT_DAEMON_HOST,
  DEFAULT_DAEMON_PORT,
  HOOK_EVENTS,
  type CrashReport,
  type HealthStatus,
  type ManualEditorState,
  type McpAppAction,
  type WhitelistedHookPayload,
} from '../shared/types.js';

const noPathRegex = /^[^\\/]+$/;

export const WhitelistedPayloadSchema = z
  .object({
    event: z.enum(HOOK_EVENTS),
    conversationId: z.string().min(1).max(128).regex(noPathRegex),
    modelName: z.string().min(1).max(128).regex(noPathRegex),
    toolName: z.string().min(1).max(128).regex(noPathRegex).nullable(),
    stepIdx: z.number().int().nonnegative().nullable(),
    invocationNum: z.number().int().nonnegative().nullable(),
    terminationReason: z.string().min(1).max(128).regex(noPathRegex).nullable(),
    fullyIdle: z.boolean().nullable(),
    hasError: z.boolean(),
    timestamp: z.string().min(1).max(64),
  })
  .strict();

export const ManualEditorPayloadSchema = z
  .object({
    fileName: z.string().min(1).max(256),
    language: z.string().min(1).max(64),
    currentLine: z.number().int().positive(),
    totalLines: z.number().int().positive(),
    workspaceName: z.string().max(256).nullable().optional(),
    updatedAt: z.string().optional(),
  })
  .strict();

export const CrashReportSchema = z
  .object({
    source: z.enum(['hook-forwarder', 'mcp-server', 'daemon', 'extension', 'mcp-app']),
    errorName: z.string().min(1).max(128),
    errorCode: z.string().max(64).nullable().optional(),
    message: z.string().min(1).max(2000),
    event: z.enum(HOOK_EVENTS).nullable().optional(),
    timestamp: z.string().min(1).max(64),
    platform: z.string().max(64).optional(),
    nodeVersion: z.string().max(64).optional(),
  })
  .strict();

export const McpAppActionSchema = z
  .object({
    action: z.enum(['pause_session', 'resume_session', 'reconnect_rpc']),
    requestedAt: z.string().max(64).optional(),
  })
  .strict();

export type IngestHandler = (payload: WhitelistedHookPayload) => void | Promise<void>;
export type EditorHandler = (state: ManualEditorState) => void | Promise<void>;
export type HealthHandler = () => HealthStatus | Promise<HealthStatus>;
export type CrashHandler = (report: CrashReport) => void | Promise<void>;
export type ActionResult = { ok: boolean; message?: string };
export type ActionHandler = (
  action: McpAppAction
) => void | ActionResult | Promise<void | ActionResult>;

export interface IngestServerOptions {
  host?: string;
  port?: number;
  spoolPath?: string;
  onEvent: IngestHandler;
  onEditorState?: EditorHandler;
  onHealth?: HealthHandler;
  onCrash?: CrashHandler;
  onAction?: ActionHandler;
}

/**
 * Drains offline-spooled events from `spool.jsonl` into the ingest handler
 * and truncates/removes the spool file atomically.
 */
export async function drainSpoolFile(
  onEvent: IngestHandler,
  spoolPath: string = getDefaultSpoolPath()
): Promise<number> {
  if (!fs.existsSync(spoolPath)) {
    return 0;
  }

  const processingPath = `${spoolPath}.draining.${process.pid}.${Date.now()}`;
  try {
    fs.renameSync(spoolPath, processingPath);
  } catch {
    return 0;
  }

  let count = 0;
  try {
    const content = fs.readFileSync(processingPath, 'utf8');
    const lines = content.split('\n');
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const raw: unknown = JSON.parse(trimmed);
        if (!assertStrictlyWhitelisted(raw)) continue;
        const parsed = WhitelistedPayloadSchema.safeParse(raw);
        if (parsed.success) {
          await onEvent(parsed.data);
          count++;
        }
      } catch {
        // Skip malformed spool lines
      }
    }
  } finally {
    try {
      fs.unlinkSync(processingPath);
    } catch {
      // Ignore cleanup error
    }
  }

  return count;
}

function sendJson(res: http.ServerResponse, statusCode: number, body: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

function readJsonBody(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  maxBytes: number,
  onParsed: (raw: unknown) => void | Promise<void>
): void {
  let body = '';
  let aborted = false;

  req.setEncoding('utf8');
  req.on('data', (chunk: string) => {
    body += chunk;
    if (body.length > maxBytes) {
      aborted = true;
      sendJson(res, 413, { error: 'Payload too large' });
      req.destroy();
    }
  });

  req.on('end', () => {
    if (aborted) return;
    void (async () => {
      try {
        const raw: unknown = JSON.parse(body);
        await onParsed(raw);
      } catch {
        sendJson(res, 400, { error: 'Invalid JSON' });
      }
    })();
  });
}

export class IngestServer {
  private server: http.Server | null = null;
  private readonly host: string;
  private readonly port: number;
  private readonly spoolPath: string;
  private readonly onEvent: IngestHandler;
  private readonly onEditorState?: EditorHandler;
  private readonly onHealth?: HealthHandler;
  private readonly onCrash?: CrashHandler;
  private readonly onAction?: ActionHandler;

  constructor(options: IngestServerOptions) {
    const requestedHost = options.host ?? DEFAULT_DAEMON_HOST;
    if (requestedHost !== '127.0.0.1' && requestedHost !== 'localhost' && requestedHost !== '::1') {
      throw new Error(`IngestServer only permits loopback binding, got: ${requestedHost}`);
    }
    this.host = requestedHost;
    this.port = options.port ?? DEFAULT_DAEMON_PORT;
    this.spoolPath = options.spoolPath ?? getDefaultSpoolPath();
    this.onEvent = options.onEvent;
    this.onEditorState = options.onEditorState;
    this.onHealth = options.onHealth;
    this.onCrash = options.onCrash;
    this.onAction = options.onAction;
  }

  public async start(): Promise<number> {
    await drainSpoolFile(this.onEvent, this.spoolPath);

    return new Promise<number>((resolve, reject) => {
      const srv = http.createServer((req, res) => {
        if (req.method === 'GET' && req.url === '/api/health') {
          void (async () => {
            try {
              if (this.onHealth) {
                const health = await this.onHealth();
                sendJson(res, 200, health);
                return;
              }
              const defaultHealth: HealthStatus = {
                status: 'ok',
                daemon: {
                  running: true,
                  pid: process.pid,
                  uptimeSeconds: Math.floor(process.uptime()),
                  port: this.port,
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
              sendJson(res, 200, defaultHealth);
            } catch {
              sendJson(res, 500, { status: 'down', error: 'Health check failed' });
            }
          })();
          return;
        }

        if (req.method === 'POST' && req.url === '/api/ingest') {
          readJsonBody(req, res, 16384, async (raw) => {
            if (!assertStrictlyWhitelisted(raw)) {
              sendJson(res, 400, { error: 'Non-whitelisted fields rejected' });
              return;
            }
            const parsed = WhitelistedPayloadSchema.safeParse(raw);
            if (!parsed.success) {
              sendJson(res, 400, { error: 'Schema validation failed' });
              return;
            }

            await this.onEvent(parsed.data);
            sendJson(res, 200, { accepted: true });
          });
          return;
        }

        if (req.method === 'POST' && req.url === '/api/editor') {
          readJsonBody(req, res, 8192, async (raw) => {
            const parsed = ManualEditorPayloadSchema.safeParse(raw);
            if (!parsed.success) {
              sendJson(res, 400, { error: 'Invalid editor payload' });
              return;
            }

            // Strip any directory paths, strictly allow basename only
            const cleanFileName = path.basename(parsed.data.fileName);
            const state: ManualEditorState = {
              fileName: cleanFileName,
              language: parsed.data.language,
              currentLine: parsed.data.currentLine,
              totalLines: parsed.data.totalLines,
              workspaceName: parsed.data.workspaceName ?? null,
              updatedAt: parsed.data.updatedAt ?? new Date().toISOString(),
            };

            if (this.onEditorState) {
              await this.onEditorState(state);
            }

            sendJson(res, 200, { accepted: true });
          });
          return;
        }

        if (req.method === 'POST' && req.url === '/api/crash') {
          readJsonBody(req, res, 16384, async (raw) => {
            const parsed = CrashReportSchema.safeParse(raw);
            if (!parsed.success) {
              sendJson(res, 400, { error: 'Invalid crash report payload' });
              return;
            }

            if (this.onCrash) {
              await this.onCrash(sanitizeCrashReport(parsed.data));
            }

            sendJson(res, 200, { accepted: true });
          });
          return;
        }

        if (req.method === 'POST' && req.url === '/api/action') {
          readJsonBody(req, res, 4096, async (raw) => {
            const parsed = McpAppActionSchema.safeParse(raw);
            if (!parsed.success) {
              sendJson(res, 400, { error: 'Invalid action payload' });
              return;
            }

            let actionResult: ActionResult = { ok: true };
            if (this.onAction) {
              const maybeResult = await this.onAction(parsed.data);
              if (maybeResult && typeof maybeResult === 'object') {
                actionResult = maybeResult;
              }
            }

            sendJson(res, 200, {
              ...actionResult,
              action: parsed.data.action,
            });
          });
          return;
        }

        sendJson(res, 404, { error: 'Not found' });
      });

      srv.on('error', (err) => {
        reject(err);
      });

      srv.listen(this.port, this.host, () => {
        this.server = srv;
        const address = srv.address();
        const boundPort = typeof address === 'object' && address !== null ? address.port : this.port;
        resolve(boundPort);
      });
    });
  }

  public async stop(): Promise<void> {
    if (!this.server) return;
    const srv = this.server;
    this.server = null;
    await new Promise<void>((resolve) => {
      srv.close(() => resolve());
    });
  }
}
