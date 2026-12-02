/// <reference lib="dom" />
/**
 * Antigravity Presence — MCP App Sidebar Client
 *
 * Bundled into single-file dist/mcp-app-sidebar.html and served at
 * ui://antigravity-presence/sidebar.html via @modelcontextprotocol/ext-apps.
 */

import {
  App,
  applyDocumentTheme,
  applyHostFonts,
  applyHostStyleVariables,
  type McpUiHostContextChangedNotification,
  type McpUiToolResultNotification,
} from '@modelcontextprotocol/ext-apps/app-with-deps';
import type { HealthStatus, McpAppActionType, TrackerSnapshot } from '../shared/types.js';
import {
  formatDuration,
  getSharedMascotCss,
  getSidebarThemeCss,
  renderSidebarShellHtml,
  updateSidebarDom,
} from '../shared/sidebar-ui.js';

interface TelemetryPayload {
  snapshot?: TrackerSnapshot | null;
  health?: HealthStatus | null;
}

let isPaused = false;
let startedAtIso = new Date().toISOString();

function extractPayloadFromToolResult(
  params: McpUiToolResultNotification['params'] | { structuredContent?: unknown; content?: Array<{ type?: string; text?: string }> }
): TelemetryPayload {
  const sc = params.structuredContent as Record<string, unknown> | undefined;
  if (sc && typeof sc === 'object') {
    if ('snapshot' in sc || 'health' in sc) {
      return {
        snapshot: (sc['snapshot'] as TrackerSnapshot | null | undefined) ?? null,
        health: (sc['health'] as HealthStatus | null | undefined) ?? null,
      };
    }
    if ('session' in sc && 'modelStats' in sc) {
      return { snapshot: sc as unknown as TrackerSnapshot, health: null };
    }
    if ('daemon' in sc && 'status' in sc) {
      return { snapshot: null, health: sc as unknown as HealthStatus };
    }
  }

  const textBlock = params.content?.find(
    (c: { type?: string; text?: string }) => c.type === 'text' && typeof c.text === 'string'
  );
  if (textBlock?.text) {
    try {
      const parsed = JSON.parse(textBlock.text) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object') {
        if ('snapshot' in parsed || 'health' in parsed) {
          return {
            snapshot: (parsed['snapshot'] as TrackerSnapshot | null | undefined) ?? null,
            health: (parsed['health'] as HealthStatus | null | undefined) ?? null,
          };
        }
        if ('session' in parsed && 'modelStats' in parsed) {
          return { snapshot: parsed as unknown as TrackerSnapshot, health: null };
        }
        if ('daemon' in parsed && 'status' in parsed) {
          return { snapshot: null, health: parsed as unknown as HealthStatus };
        }
      }
    } catch {
      // Ignore non-JSON tool result text
    }
  }

  return {};
}

function applyToolResultPayload(payload: TelemetryPayload): void {
  if (payload.snapshot?.session?.startedAt) {
    startedAtIso = payload.snapshot.session.startedAt;
  }
  updateSidebarDom(payload.snapshot ?? null, payload.health ?? null);
}

function mountShell(): void {
  const style = document.createElement('style');
  style.textContent = `${getSidebarThemeCss()}\n${getSharedMascotCss()}`;
  document.head.appendChild(style);

  const root = document.getElementById('app') ?? document.body;
  root.innerHTML = renderSidebarShellHtml(null, null, { isMcpApp: true });
}

function installGlobalHandlers(app: App): void {
  const win = window as unknown as Record<string, unknown>;

  win['switchSideTab'] = (tabName: string, btn?: HTMLElement) => {
    document.querySelectorAll('.hero-tab').forEach((b: Element) => {
      b.classList.remove('active');
      b.setAttribute('aria-selected', 'false');
    });
    if (btn) {
      btn.classList.add('active');
      btn.setAttribute('aria-selected', 'true');
    }
    document.querySelectorAll('.side-panel-view').forEach((v: Element) => {
      v.classList.remove('active');
    });
    const target = document.getElementById(`side-view-${tabName}`);
    if (target) target.classList.add('active');
  };

  win['chirpSideMascot'] = () => {
    const agAudio = win['agMascotAudio'] as { playWake?: () => void } | undefined;
    if (agAudio?.playWake) agAudio.playWake();
    const rig = document.getElementById('mascot-rig-side');
    const badge = document.getElementById('sideMascotBadge');
    const speech = document.getElementById('sideMascotSpeech');
    const prev = rig?.getAttribute('data-state') || 'idle';
    if (rig) rig.setAttribute('data-state', 'surprised');
    if (badge) badge.textContent = 'Surprised';
    if (speech) speech.textContent = '"Antigravity Rig Ready"';
    setTimeout(() => {
      if (rig) rig.setAttribute('data-state', prev);
      if (badge) badge.textContent = prev.charAt(0).toUpperCase() + prev.slice(1);
      if (speech) {
        speech.textContent =
          prev === 'working' || prev === 'thinking' ? '"Agent Working..."' : '"Ready in Antigravity"';
      }
    }, 950);
  };

  async function triggerAction(action: McpAppActionType): Promise<void> {
    try {
      const res = await app.callServerTool({
        name: 'app_trigger_action',
        arguments: { action },
      });
      applyToolResultPayload(extractPayloadFromToolResult(res));
    } catch {
      // Ignore host/server errors gracefully
    }
  }

  async function refreshTelemetry(): Promise<void> {
    try {
      const res = await app.callServerTool({
        name: 'app_refresh_telemetry',
        arguments: {},
      });
      applyToolResultPayload(extractPayloadFromToolResult(res));
    } catch {
      // Ignore transient refresh errors
    }
  }

  win['togglePause'] = () => {
    isPaused = !isPaused;
    const label = document.getElementById('btnPauseLabel');
    const status = document.getElementById('sideTimerStatus');
    if (label) label.textContent = isPaused ? 'Resume' : 'Pause';
    if (status) status.textContent = isPaused ? 'PAUSED' : 'RUNNING';
    void triggerAction(isPaused ? 'pause_session' : 'resume_session');
  };

  win['startFresh'] = () => {
    void refreshTelemetry();
  };

  win['reconnectDiscord'] = () => {
    void triggerAction('reconnect_rpc');
  };
}

async function bootstrap(): Promise<void> {
  mountShell();

  const app = new App(
    { name: 'antigravity-presence-sidebar', version: '2.3.1' },
    {},
    { autoResize: true }
  );

  installGlobalHandlers(app);

  app.ontoolresult = (params: McpUiToolResultNotification['params']) => {
    applyToolResultPayload(extractPayloadFromToolResult(params));
  };

  app.onhostcontextchanged = (ctx: McpUiHostContextChangedNotification['params']) => {
    if (ctx.theme) {
      applyDocumentTheme(ctx.theme);
    }
    if (ctx.styles?.variables) {
      applyHostStyleVariables(ctx.styles.variables);
    }
    if (ctx.styles?.css?.fonts) {
      applyHostFonts(ctx.styles.css.fonts);
    }
  };

  try {
    await app.connect();
    const initial = await app.callServerTool({
      name: 'app_refresh_telemetry',
      arguments: {},
    });
    applyToolResultPayload(extractPayloadFromToolResult(initial));
  } catch {
    const badge = document.getElementById('sideStatusText');
    if (badge) badge.textContent = 'Offline';
  }

  setInterval(() => {
    if (!isPaused) {
      const startMs = Date.parse(startedAtIso) || Date.now();
      const timerEl = document.getElementById('sideTimerDisplay');
      if (timerEl) {
        timerEl.textContent = formatDuration(Math.floor((Date.now() - startMs) / 1000));
      }
    }
  }, 1000);

  setInterval(() => {
    void app
      .callServerTool({ name: 'app_refresh_telemetry', arguments: {} })
      .then((res) => applyToolResultPayload(extractPayloadFromToolResult(res)))
      .catch(() => {});
  }, 3000);
}

void bootstrap();
