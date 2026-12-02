/**
 * Antigravity Presence — Daemon Health Monitor & Sanitized Crash Reporter
 *
 * - HealthMonitor: tracks daemon uptime, PID, port, Discord RPC socket state,
 *   hook forwarder latency, active IDE sync clients, storage health, and recent crashes.
 * - CrashReporter: writes strictly sanitized CrashReport JSONL entries to
 *   ~/.gemini/antigravity/crash-reports.jsonl with automatic 500-entry rotation.
 *   All home/workspace paths, tokens, secrets, prompts, and env vars are stripped.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getDefaultSpoolPath } from '../forwarder/transport.js';
import {
  DEFAULT_DAEMON_PORT,
  HOOK_EVENTS,
  type CrashReport,
  type HealthStatus,
  type HookEventType,
} from '../shared/types.js';

export const DEFAULT_CRASH_REPORT_PATH = path.join(
  os.homedir(),
  '.gemini',
  'antigravity',
  'crash-reports.jsonl'
);

export const DEFAULT_MAX_CRASH_ENTRIES = 500;
const DAEMON_VERSION = '2.3.1';

const VALID_CRASH_SOURCES: ReadonlySet<CrashReport['source']> = new Set([
  'hook-forwarder',
  'mcp-server',
  'daemon',
  'extension',
  'mcp-app',
]);

const VALID_HOOK_EVENTS: ReadonlySet<string> = new Set(HOOK_EVENTS);

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Strips filesystem paths (Windows, POSIX, UNC, file://, homedir, cwd),
 * tokens/API keys/JWTs, prompt/env payloads, and control characters/newlines.
 */
export function sanitizeCrashString(input: string, maxLen: number = 300): string {
  if (!input || typeof input !== 'string') {
    return '';
  }

  let out = input.replace(/[\r\n\t]+/g, ' ');

  // Explicitly strip current homedir and cwd (both slash styles)
  const home = os.homedir();
  const cwd = process.cwd();
  for (const base of [home, cwd]) {
    if (base && base.length > 2) {
      const variants = new Set([base, base.replace(/\\/g, '/'), base.replace(/\//g, '\\')]);
      for (const variant of variants) {
        out = out.replace(new RegExp(escapeRegExp(variant), 'gi'), '[REDACTED_PATH]');
      }
    }
  }

  // Strip file:// URIs
  out = out.replace(/file:\/\/\/?[^\s'",;)}\]]+/gi, 'file://[REDACTED_PATH]');

  // Strip Windows drive paths (e.g. C:\foo\bar or f:/foo/bar) and UNC paths (\\server\share, \\?\pipe\...)
  out = out.replace(/[a-zA-Z]:[\\/][^\s'",;)}\]]+/g, '[REDACTED_PATH]');
  out = out.replace(/\\\\[^\s'",;)}\]]+/g, '[REDACTED_PATH]');

  // Strip POSIX absolute paths in common roots or multi-segment unix paths
  out = out.replace(
    /\/(?:Users|home|tmp|var|etc|opt|usr|root|mnt|Volumes|private)\/[^\s'",;)}\]]+/g,
    '[REDACTED_PATH]'
  );
  out = out.replace(/(?:^|\s)(\/[A-Za-z0-9._-]+){2,}/g, ' [REDACTED_PATH]');

  // Strip Bearer tokens and JWTs
  out = out.replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED_TOKEN]');
  out = out.replace(/eyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}/g, '[REDACTED_TOKEN]');

  // Strip well-known API key / token prefixes
  out = out.replace(
    /\b(?:sk|pk|ghp|gho|ghu|ghs|ghr|xoxb|xoxp|AIza|AKIA)[A-Za-z0-9_-]{8,}\b/g,
    '[REDACTED_TOKEN]'
  );

  // Strip key=value secrets
  out = out.replace(
    /\b(token|secret|password|passwd|api[_-]?key|auth(?:orization)?|cookie|credential|discord_token|github_token|access_token|refresh_token)\s*[:=]\s*(['"]?)[^\s'",;)}\]]+\2/gi,
    '$1=[REDACTED_SECRET]'
  );

  // Strip prompt / user input / tool args / env dumps
  out = out.replace(
    /\b(lastUserInput|userPrompt|prompt|transcript|toolArgs|tool_args|env)\s*[:=]\s*[^,;}\]]+/gi,
    '$1=[REDACTED]'
  );
  out = out.replace(/process\.env\.[A-Z0-9_]+/g, '[REDACTED_ENV]');

  out = out.replace(/\s+/g, ' ').trim();
  if (out.length > maxLen) {
    out = out.slice(0, maxLen - 3) + '...';
  }
  return out;
}

export interface CrashReportInput {
  source?: CrashReport['source'];
  errorName?: string;
  errorCode?: string | null;
  message?: string;
  event?: HookEventType | null;
  timestamp?: string;
  platform?: string;
  nodeVersion?: string;
  error?: unknown;
}

/**
 * Normalizes and sanitizes any raw crash input or Error into a safe CrashReport.
 */
export function sanitizeCrashReport(input: CrashReportInput): CrashReport {
  const rawError = input.error;
  let derivedName = input.errorName ?? 'Error';
  let derivedCode = input.errorCode ?? null;
  let derivedMessage = input.message ?? '';

  if (rawError instanceof Error) {
    derivedName = input.errorName ?? (rawError.name || 'Error');
    const codeProp = (rawError as Error & { code?: unknown }).code;
    if (derivedCode === null && (typeof codeProp === 'string' || typeof codeProp === 'number')) {
      derivedCode = String(codeProp);
    }
    if (!derivedMessage) {
      derivedMessage = rawError.message || String(rawError);
    }
  } else if (rawError !== undefined && !derivedMessage) {
    derivedMessage = typeof rawError === 'string' ? rawError : 'Unknown error';
  }

  const source: CrashReport['source'] =
    input.source && VALID_CRASH_SOURCES.has(input.source) ? input.source : 'daemon';

  const event: HookEventType | null =
    input.event && VALID_HOOK_EVENTS.has(input.event) ? input.event : null;

  const cleanTimestamp =
    input.timestamp && !Number.isNaN(Date.parse(input.timestamp))
      ? new Date(input.timestamp).toISOString()
      : new Date().toISOString();

  return {
    source,
    errorName: sanitizeCrashString(derivedName, 64) || 'Error',
    errorCode: derivedCode ? sanitizeCrashString(String(derivedCode), 64) : null,
    message: sanitizeCrashString(derivedMessage, 300) || 'Unknown error',
    event,
    timestamp: cleanTimestamp,
    platform: process.platform,
    nodeVersion: process.version,
  };
}

export interface CrashReporterOptions {
  filePath?: string;
  maxEntries?: number;
}

export class CrashReporter {
  private readonly filePath: string;
  private readonly maxEntries: number;

  constructor(options: CrashReporterOptions = {}) {
    this.filePath = options.filePath ?? DEFAULT_CRASH_REPORT_PATH;
    this.maxEntries =
      typeof options.maxEntries === 'number' && options.maxEntries > 0
        ? Math.floor(options.maxEntries)
        : DEFAULT_MAX_CRASH_ENTRIES;
  }

  public getFilePath(): string {
    return this.filePath;
  }

  public report(input: CrashReportInput): CrashReport {
    const sanitized = sanitizeCrashReport(input);
    const serialized = JSON.stringify(sanitized);

    try {
      const dir = path.dirname(this.filePath);
      fs.mkdirSync(dir, { recursive: true });

      let existingLines: string[] = [];
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf8');
        existingLines = raw
          .split('\n')
          .map((line) => line.trim())
          .filter((line) => line.length > 0);
      }

      existingLines.push(serialized);
      if (existingLines.length > this.maxEntries) {
        existingLines = existingLines.slice(existingLines.length - this.maxEntries);
      }

      fs.writeFileSync(this.filePath, existingLines.join('\n') + '\n', 'utf8');
    } catch {
      // Crash reporting must never throw back into the daemon
    }

    return sanitized;
  }

  public getRecentReports(limit: number = 20): CrashReport[] {
    if (!fs.existsSync(this.filePath)) {
      return [];
    }

    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const lines = raw
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.length > 0);

      const slice = limit > 0 ? lines.slice(-limit) : [];
      const reports: CrashReport[] = [];
      for (const line of slice) {
        try {
          reports.push(JSON.parse(line) as CrashReport);
        } catch {
          // Skip malformed lines
        }
      }
      return reports;
    } catch {
      return [];
    }
  }

  public getRecentCount(withinMs: number = 24 * 60 * 60 * 1000): number {
    if (!fs.existsSync(this.filePath)) {
      return 0;
    }

    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const lines = raw
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.length > 0);

      if (!Number.isFinite(withinMs)) {
        return lines.length;
      }

      const cutoff = Date.now() - withinMs;
      let count = 0;
      for (const line of lines) {
        try {
          const parsed = JSON.parse(line) as Partial<CrashReport>;
          const ts = parsed.timestamp ? Date.parse(parsed.timestamp) : NaN;
          if (!Number.isNaN(ts) && ts >= cutoff) {
            count++;
          }
        } catch {
          // Skip malformed lines
        }
      }
      return count;
    } catch {
      return 0;
    }
  }
}

export interface HealthMonitorOptions {
  port?: number;
  version?: string;
  spoolPath?: string;
  crashReporter?: CrashReporter;
  discordClient?: {
    getState: () => string;
  };
  startedAtMs?: number;
}

export interface ExtendedHealthDiagnostics extends HealthStatus {
  hookForwarderLatencyMs: number | null;
  activeIdeClients: number;
}

export class HealthMonitor {
  private readonly startedAtMs: number;
  private readonly version: string;
  private readonly spoolPath: string;
  private readonly crashReporter: CrashReporter;
  private readonly discordClient?: { getState: () => string };

  private running = true;
  private port: number;
  private discordState = 'disconnected';
  private discordLastError: string | null = null;
  private sqliteOk = true;
  private tokenStoreOk = true;
  private spooledEventsOverride: number | null = null;
  private hookForwarderLatencyMs: number | null = null;
  private activeIdeClients = 0;

  constructor(options: HealthMonitorOptions = {}) {
    this.startedAtMs = options.startedAtMs ?? Date.now();
    this.port = options.port ?? DEFAULT_DAEMON_PORT;
    this.version = options.version ?? DAEMON_VERSION;
    this.spoolPath = options.spoolPath ?? getDefaultSpoolPath();
    this.crashReporter = options.crashReporter ?? new CrashReporter();
    this.discordClient = options.discordClient;
    if (this.discordClient) {
      this.discordState = this.discordClient.getState();
    }
  }

  public setRunning(running: boolean): void {
    this.running = running;
  }

  public setPort(port: number): void {
    this.port = port;
  }

  public setDiscordState(state: string, lastError: string | null = null): void {
    this.discordState = state;
    this.discordLastError = lastError ? sanitizeCrashString(lastError, 200) : null;
  }

  public recordForwarderLatency(latencyMs: number): void {
    if (typeof latencyMs === 'number' && Number.isFinite(latencyMs) && latencyMs >= 0) {
      this.hookForwarderLatencyMs = Math.round(latencyMs * 100) / 100;
    }
  }

  public getForwarderLatencyMs(): number | null {
    return this.hookForwarderLatencyMs;
  }

  public setActiveIdeClients(count: number): void {
    if (typeof count === 'number' && Number.isFinite(count) && count >= 0) {
      this.activeIdeClients = Math.floor(count);
    }
  }

  public getActiveIdeClients(): number {
    return this.activeIdeClients;
  }

  public setStorageStatus(status: {
    sqliteOk?: boolean;
    tokenStoreOk?: boolean;
    spooledEvents?: number | null;
  }): void {
    if (typeof status.sqliteOk === 'boolean') {
      this.sqliteOk = status.sqliteOk;
    }
    if (typeof status.tokenStoreOk === 'boolean') {
      this.tokenStoreOk = status.tokenStoreOk;
    }
    if (status.spooledEvents !== undefined) {
      this.spooledEventsOverride = status.spooledEvents;
    }
  }

  public getUptimeSeconds(): number {
    return Math.max(0, Math.floor((Date.now() - this.startedAtMs) / 1000));
  }

  private countSpooledEvents(): number {
    if (this.spooledEventsOverride !== null) {
      return this.spooledEventsOverride;
    }
    if (!fs.existsSync(this.spoolPath)) {
      return 0;
    }
    try {
      const content = fs.readFileSync(this.spoolPath, 'utf8');
      return content
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.length > 0).length;
    } catch {
      return 0;
    }
  }

  public getHealthStatus(): HealthStatus {
    const liveDiscordState = this.discordClient ? this.discordClient.getState() : this.discordState;
    const discordConnected = liveDiscordState === 'connected';
    const spooledEvents = this.countSpooledEvents();
    const recentCrashCount = this.crashReporter.getRecentCount();

    let status: HealthStatus['status'] = 'ok';
    if (!this.running) {
      status = 'down';
    } else if (
      !this.sqliteOk ||
      !this.tokenStoreOk ||
      this.discordLastError !== null ||
      !discordConnected ||
      spooledEvents > 0 ||
      recentCrashCount > 0
    ) {
      status = 'degraded';
    }

    return {
      status,
      daemon: {
        running: this.running,
        pid: process.pid,
        uptimeSeconds: this.getUptimeSeconds(),
        port: this.port,
        version: this.version,
      },
      discord: {
        connected: discordConnected,
        state: liveDiscordState,
        lastError: this.discordLastError,
      },
      storage: {
        sqliteOk: this.sqliteOk,
        tokenStoreOk: this.tokenStoreOk,
        spooledEvents,
      },
      recentCrashCount,
      checkedAt: new Date().toISOString(),
    };
  }

  public getDiagnostics(): ExtendedHealthDiagnostics {
    return {
      ...this.getHealthStatus(),
      hookForwarderLatencyMs: this.hookForwarderLatencyMs,
      activeIdeClients: this.activeIdeClients,
    };
  }
}
