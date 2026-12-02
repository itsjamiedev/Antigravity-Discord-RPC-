/**
 * Antigravity Presence — Production Hook Forwarder CLI Entrypoint
 *
 * Registered for all 6 Antigravity lifecycle events:
 *   SessionStart, PreToolUse, PostToolUse, PreInvocation, PostInvocation, Stop
 *
 * Guarantees:
 *   1. Executes in <100ms (enforced by 85ms hard fail-safe timer).
 *   2. Strips all paths, prompts, tool args, and raw errors via whitelist.ts.
 *   3. Detects stale daemon locks, spools on ECONNREFUSED, and triggers clean daemon respawn.
 *   4. Emits sanitized CrashReport entries on uncaught errors.
 *   5. Always prints the valid JSON allow output to stdout and exits 0.
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CrashReporter, sanitizeCrashString } from '../daemon/health.js';
import type { CrashReport } from '../shared/types.js';
import { forwardPayloadToDaemon } from './transport.js';
import { getSafeHookOutput, isValidHookEvent, sanitizeHookPayload } from './whitelist.js';

export function getDaemonLockPath(): string {
  const envLock = process.env['AGY_PRESENCE_LOCK_PATH'];
  if (envLock && envLock.trim().length > 0) {
    return envLock.trim();
  }
  return path.join(os.homedir(), '.gemini', 'antigravity-presence', 'daemon.lock');
}

export function getCrashReportPath(): string {
  const envCrash = process.env['AGY_PRESENCE_CRASH_PATH'];
  if (envCrash && envCrash.trim().length > 0) {
    return envCrash.trim();
  }
  return path.join(os.homedir(), '.gemini', 'antigravity', 'crash-reports.jsonl');
}

export function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    return code === 'EPERM';
  }
}

/**
 * Checks the daemon lock file and removes it if the recorded PID is no longer alive.
 * Returns true if a stale lock was detected and cleaned up.
 */
export function cleanStaleDaemonLock(lockPath = getDaemonLockPath()): boolean {
  try {
    if (!fs.existsSync(lockPath)) {
      return false;
    }
    const raw = fs.readFileSync(lockPath, 'utf8').trim();
    let pid = Number.NaN;
    if (raw.startsWith('{')) {
      try {
        const parsed = JSON.parse(raw) as { pid?: unknown };
        if (typeof parsed.pid === 'number') {
          pid = parsed.pid;
        }
      } catch {
        pid = Number.NaN;
      }
    } else {
      pid = Number.parseInt(raw, 10);
    }

    if (!isPidAlive(pid)) {
      fs.unlinkSync(lockPath);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Strips filesystem paths, tokens, and secret-like values from error messages.
 */
export function sanitizeCrashMessage(raw: unknown): string {
  const rawMsg =
    raw instanceof Error
      ? raw.message
      : typeof raw === 'string'
        ? raw
        : 'Unknown hook-forwarder error';

  return sanitizeCrashString(rawMsg, 200) || 'Unknown error';
}

export function emitSanitizedCrashReport(
  err: unknown,
  eventName: string,
  crashPath = getCrashReportPath()
): CrashReport {
  return new CrashReporter({ filePath: crashPath }).report({
    source: 'hook-forwarder',
    error: err,
    event: isValidHookEvent(eventName) ? eventName : null,
  });
}

/**
 * Triggers a detached daemon respawn when ECONNREFUSED/offline is detected,
 * guarded by a short cooldown file to prevent concurrent fork storms.
 */
export function triggerDaemonRespawn(): boolean {
  try {
    if (process.env['AGY_PRESENCE_DISABLE_RESPAWN'] === '1') {
      return false;
    }

    const customPort = process.env['AGY_PRESENCE_PORT'];
    const hasExplicitDaemon = Boolean(process.env['AGY_PRESENCE_DAEMON_PATH']?.trim());
    if (customPort && customPort !== '41177' && !hasExplicitDaemon) {
      return false;
    }

    const lockPath = getDaemonLockPath();
    if (fs.existsSync(lockPath)) {
      // Lock still belongs to a live process; do not spawn a duplicate
      const staleRemoved = cleanStaleDaemonLock(lockPath);
      if (!staleRemoved && fs.existsSync(lockPath)) {
        return false;
      }
    }

    const cooldownPath = path.join(path.dirname(lockPath), 'daemon-respawn.stamp');
    if (fs.existsSync(cooldownPath)) {
      const stat = fs.statSync(cooldownPath);
      if (Date.now() - stat.mtimeMs < 5_000) {
        return false;
      }
    }

    const daemonPath =
      process.env['AGY_PRESENCE_DAEMON_PATH']?.trim() ||
      path.resolve(__dirname, 'daemon.cjs');

    if (!fs.existsSync(daemonPath)) {
      return false;
    }

    const dir = path.dirname(cooldownPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(cooldownPath, String(Date.now()), 'utf8');

    const child = spawn(process.execPath, [daemonPath], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();
    return true;
  } catch {
    return false;
  }
}

const isMain = typeof require !== 'undefined' && require.main === module;

if (isMain) {
  let eventName = process.argv[2] ?? 'Unknown';
  let hasExited = false;

  const safeExit = (): never => {
    if (!hasExited) {
      hasExited = true;
      try {
        process.stdout.write(getSafeHookOutput(eventName) + '\n');
      } catch {
        // Ignore stdout write errors
      }
    }
    process.exit(0);
  };

  // 1. Hard 85ms watchdog timer so the hook can NEVER exceed the 100ms budget
  const watchdog = setTimeout(() => {
    safeExit();
  }, 85);
  watchdog.unref();

  // 2. Global fail-open error handlers with sanitized crash reporting
  process.on('uncaughtException', (err) => {
    emitSanitizedCrashReport(err, eventName);
    safeExit();
  });
  process.on('unhandledRejection', (reason) => {
    emitSanitizedCrashReport(reason, eventName);
    safeExit();
  });

  const run = async (): Promise<void> => {
    let rawInput = '';

    try {
      cleanStaleDaemonLock();

      process.stdin.setEncoding('utf8');

      await new Promise<void>((resolve) => {
        process.stdin.on('data', (chunk: string) => {
          rawInput += chunk;
        });
        process.stdin.on('end', () => {
          resolve();
        });
        process.stdin.on('error', () => {
          resolve();
        });
      });

      if (!isValidHookEvent(eventName) && rawInput.trim().length > 0) {
        try {
          const parsedEvent = JSON.parse(rawInput) as { hook_event_name?: unknown; event?: unknown };
          const candidate = parsedEvent.hook_event_name ?? parsedEvent.event;
          if (isValidHookEvent(candidate)) {
            eventName = candidate;
          }
        } catch {
          // Ignore malformed stdin JSON
        }
      }

      const sanitized = sanitizeHookPayload(eventName, rawInput);
      if (sanitized !== null) {
        const delivered = await forwardPayloadToDaemon(sanitized);
        if (!delivered) {
          cleanStaleDaemonLock();
          triggerDaemonRespawn();
        }
      }
    } catch (err) {
      emitSanitizedCrashReport(err, eventName);
    } finally {
      clearTimeout(watchdog);
      safeExit();
    }
  };

  void run();
}
