import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CrashReporter,
  DEFAULT_MAX_CRASH_ENTRIES,
  HealthMonitor,
  sanitizeCrashReport,
  sanitizeCrashString,
} from '../daemon/health.js';

describe('HealthMonitor & CrashReporter', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function makeTempDir(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-health-crash-'));
    tempDirs.push(dir);
    return dir;
  }

  describe('HealthMonitor', () => {
    it('reports ok when daemon is running, discord is connected, storage is ok, and no recent crashes exist', () => {
      const dir = makeTempDir();
      const crashReporter = new CrashReporter({ filePath: path.join(dir, 'crashes.jsonl') });
      const monitor = new HealthMonitor({
        port: 41177,
        version: '2.3.1',
        spoolPath: path.join(dir, 'spool.jsonl'),
        crashReporter,
        discordClient: { getState: () => 'connected' },
        startedAtMs: Date.now() - 5000,
      });

      const status = monitor.getHealthStatus();
      expect(status.status).toBe('ok');
      expect(status.daemon.running).toBe(true);
      expect(status.daemon.port).toBe(41177);
      expect(status.daemon.pid).toBe(process.pid);
      expect(status.daemon.uptimeSeconds).toBeGreaterThanOrEqual(4);
      expect(status.discord.connected).toBe(true);
      expect(status.discord.state).toBe('connected');
      expect(status.storage.sqliteOk).toBe(true);
      expect(status.storage.tokenStoreOk).toBe(true);
      expect(status.storage.spooledEvents).toBe(0);
      expect(status.recentCrashCount).toBe(0);
    });

    it('reports degraded on disconnected discord, storage errors, spooled events, or recent crashes, and down when stopped', () => {
      const dir = makeTempDir();
      const crashFile = path.join(dir, 'crashes.jsonl');
      const crashReporter = new CrashReporter({ filePath: crashFile });
      let discordState = 'disconnected';

      const monitor = new HealthMonitor({
        port: 41177,
        spoolPath: path.join(dir, 'spool.jsonl'),
        crashReporter,
        discordClient: { getState: () => discordState },
      });

      expect(monitor.getHealthStatus().status).toBe('degraded');

      discordState = 'connected';
      expect(monitor.getHealthStatus().status).toBe('ok');

      monitor.setStorageStatus({ sqliteOk: false });
      expect(monitor.getHealthStatus().status).toBe('degraded');
      monitor.setStorageStatus({ sqliteOk: true, spooledEvents: 3 });
      expect(monitor.getHealthStatus().status).toBe('degraded');
      monitor.setStorageStatus({ spooledEvents: 0 });
      expect(monitor.getHealthStatus().status).toBe('ok');

      crashReporter.report({ source: 'daemon', errorName: 'Error', message: 'boom' });
      expect(monitor.getHealthStatus().status).toBe('degraded');
      expect(monitor.getHealthStatus().recentCrashCount).toBe(1);

      monitor.setRunning(false);
      expect(monitor.getHealthStatus().status).toBe('down');
    });

    it('tracks forwarder latency, active IDE clients, and sanitizes discord lastError', () => {
      const dir = makeTempDir();
      const monitor = new HealthMonitor({
        spoolPath: path.join(dir, 'spool.jsonl'),
        crashReporter: new CrashReporter({ filePath: path.join(dir, 'crashes.jsonl') }),
      });

      monitor.recordForwarderLatency(12.3456);
      monitor.setActiveIdeClients(2);
      monitor.setDiscordState('error', 'Failed at C:\\Users\\dev\\secret\\pipe with Bearer eyJhbGciOiJIUzI1NiJ9.abcdef123.xyz7890');

      const diag = monitor.getDiagnostics();
      expect(diag.hookForwarderLatencyMs).toBe(12.35);
      expect(diag.activeIdeClients).toBe(2);
      expect(diag.discord.lastError).not.toContain('C:\\Users');
      expect(diag.discord.lastError).not.toContain('eyJhbGci');
      expect(diag.discord.lastError).toContain('[REDACTED_PATH]');
      expect(diag.discord.lastError).toContain('[REDACTED_TOKEN]');
    });
  });

  describe('CrashReporter & sanitization', () => {
    it('strips Windows/POSIX/UNC/file paths, homedir, cwd, tokens, secrets, and prompt/env payloads', () => {
      const home = os.homedir();
      const cwd = process.cwd();
      const raw = [
        `Crash in ${home}\\secret\\file.ts`,
        `and ${cwd}/src/index.ts`,
        'win C:\\Users\\alice\\project\\app.ts',
        'posix /home/alice/.ssh/id_rsa',
        'uri file:///C:/Users/alice/test.js',
        'unc \\\\fileserver\\private\\dump.log',
        'auth Bearer mySuperSecretBearer123',
        'jwt eyJhbGciOiJIUzI1NiJ9.payload12345.sig67890',
        'keys sk-proj1234567890 ghp_abcdef1234567890',
        'kv api_key=supersecret123 password="mypassword"',
        'prompt userPrompt=secretPromptText;',
        'env process.env.DISCORD_TOKEN',
      ].join(' | ');

      const cleaned = sanitizeCrashString(raw, 1000);
      expect(cleaned).not.toContain(home);
      expect(cleaned).not.toContain(cwd);
      expect(cleaned).not.toContain('alice');
      expect(cleaned).not.toContain('fileserver');
      expect(cleaned).not.toContain('mySuperSecretBearer123');
      expect(cleaned).not.toContain('eyJhbGciOiJIUzI1NiJ9');
      expect(cleaned).not.toContain('sk-proj1234567890');
      expect(cleaned).not.toContain('ghp_abcdef1234567890');
      expect(cleaned).not.toContain('supersecret123');
      expect(cleaned).not.toContain('mypassword');
      expect(cleaned).not.toContain('secretPromptText');
      expect(cleaned).not.toContain('DISCORD_TOKEN');
      expect(cleaned).toContain('[REDACTED_PATH]');
      expect(cleaned).toContain('[REDACTED_TOKEN]');
      expect(cleaned).toContain('[REDACTED_SECRET]');
      expect(cleaned).toContain('[REDACTED_ENV]');
    });

    it('normalizes Error instances in sanitizeCrashReport', () => {
      const err = Object.assign(new TypeError('Bad token sk-abcdef123456 at /Users/bob/app.ts'), {
        code: 'ERR_BAD',
      });
      const report = sanitizeCrashReport({ source: 'hook-forwarder', error: err, event: 'PreToolUse' });

      expect(report.source).toBe('hook-forwarder');
      expect(report.errorName).toBe('TypeError');
      expect(report.errorCode).toBe('ERR_BAD');
      expect(report.event).toBe('PreToolUse');
      expect(report.message).not.toContain('sk-abcdef123456');
      expect(report.message).not.toContain('/Users/bob');
    });

    it('rotates JSONL log at 500 entries by default', () => {
      expect(DEFAULT_MAX_CRASH_ENTRIES).toBe(500);
      const dir = makeTempDir();
      const filePath = path.join(dir, 'crash-reports.jsonl');
      const reporter = new CrashReporter({ filePath });

      const total = 505;
      for (let i = 1; i <= total; i++) {
        reporter.report({
          source: 'daemon',
          errorName: 'TestError',
          message: `Crash entry #${i}`,
        });
      }

      const lines = fs
        .readFileSync(filePath, 'utf8')
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.length > 0);

      expect(lines).toHaveLength(500);
      const first = JSON.parse(lines[0]!) as { message: string };
      const last = JSON.parse(lines[lines.length - 1]!) as { message: string };
      expect(first.message).toBe('Crash entry #6');
      expect(last.message).toBe('Crash entry #505');

      const recent = reporter.getRecentReports(5);
      expect(recent).toHaveLength(5);
      expect(recent[4]?.message).toBe('Crash entry #505');
    });
  });
});
