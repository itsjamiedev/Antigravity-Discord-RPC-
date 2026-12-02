/// <reference lib="dom" />
/**
 * Shared Sidebar UI Module for Antigravity Presence
 *
 * Provides the distilled dark-obsidian (#0F1211), creamy-stone (#E6E2D8),
 * and lime (#E0FF66) UI shared identically by the VS Code Activity Bar
 * Sidebar and the Antigravity 2.0 MCP App Sidebar.
 *
 * Browser-safe: zero Node built-in imports so esbuild can bundle it directly.
 */

import type {
  HealthStatus,
  SkillTokenShare,
  SkillUsageStat,
  TrackerSnapshot,
} from './types.js';

interface ExtendedSnapshot extends TrackerSnapshot {
  discord?: {
    connected?: boolean;
    user?: {
      avatarUrl?: string;
      globalName?: string;
      username?: string;
    };
  };
  workspaces?: {
    count?: number;
  };
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatNumber(n: number): string {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '0';
  return n.toLocaleString('en-US');
}

export function formatCompactNumber(n: number): string {
  if (typeof n !== 'number' || !Number.isFinite(n) || n === 0) return '0';
  if (n >= 1_000_000_000) {
    return (n / 1_000_000_000).toFixed(n >= 10_000_000_000 ? 1 : 2) + 'B';
  }
  if (n >= 1_000_000) {
    return (n / 1_000_000).toFixed(n >= 100_000_000 ? 0 : 1) + 'M';
  }
  if (n >= 1_000) {
    return (n / 1_000).toFixed(1) + 'K';
  }
  return String(Math.round(n));
}

export function formatDuration(elapsedSec: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(elapsedSec) ? elapsedSec : 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (v: number) => (v < 10 ? '0' + v : String(v));
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
}

export function formatLifetimeHours(seconds: number): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) {
    return '0m';
  }
  if (seconds < 3600) {
    return `${Math.max(1, Math.floor(seconds / 60))}m`;
  }
  return `${(seconds / 3600).toFixed(1).replace(/\.0$/, '')}h`;
}

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

export function getSidebarThemeCss(): string {
  return `
    :root {
      --canvas: #0F1211;
      --card: #E6E2D8;
      --card-border: #CFC9BC;
      --card-border-hover: #B8B1A2;
      --sub-surface: #D8D3C6;
      --ink: #0F1211;
      --muted: #4A504D;
      --hero-start: #0F1211;
      --hero-end: #171C1A;
      --accent-lime: #E0FF66;
      --accent-emerald: #137A50;
      --danger: #DC2626;
      --warn: #D97706;
      --frosted: rgba(255, 255, 255, 0.08);
      --frosted-hover: rgba(255, 255, 255, 0.16);
      --radius-card: 14px;
      --radius-sub: 10px;
      --ease: cubic-bezier(0.16, 1, 0.3, 1);
      --font-sans: "Geist", -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      --font-mono: 'Geist Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    }

    *, *::before, *::after {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }

    html, body {
      background: var(--canvas);
      color: var(--ink);
      font-family: var(--font-sans);
      font-size: 12px;
      line-height: 1.45;
      -webkit-font-smoothing: antialiased;
      overflow-x: hidden;
      user-select: none;
    }

    body {
      padding: 10px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .mono { font-family: var(--font-mono); font-variant-numeric: tabular-nums; }

    /* DARK OBSIDIAN HERO BANNER */
    .hero-banner {
      background: linear-gradient(145deg, var(--hero-start) 0%, var(--hero-end) 100%);
      border-radius: var(--radius-card);
      padding: 12px;
      color: #FFFFFF;
      display: flex;
      flex-direction: column;
      gap: 10px;
      border: 1px solid rgba(230, 226, 216, 0.12);
      box-shadow: 0 4px 14px rgba(0, 0, 0, 0.28);
    }

    .hero-top-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      min-width: 0;
    }

    .hero-brand {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
      flex: 1;
    }

    .hero-dots-btn {
      width: 26px;
      height: 26px;
      border-radius: 999px;
      border: 1px solid rgba(230, 226, 216, 0.16);
      background: var(--frosted);
      color: #E6E2D8;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      cursor: pointer;
    }

    .hero-title {
      font-size: 12px;
      font-weight: 700;
      letter-spacing: -0.01em;
      color: #E6E2D8;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .hero-status-group {
      display: flex;
      align-items: center;
      gap: 5px;
      flex-shrink: 0;
    }

    #sideDiscordAvatar {
      width: 20px;
      height: 20px;
      border-radius: 999px;
      object-fit: cover;
      border: 1.5px solid rgba(224, 255, 102, 0.45);
      display: none;
    }

    .live-pill, .health-pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 7px;
      border-radius: 999px;
      background: rgba(230, 226, 216, 0.1);
      border: 1px solid rgba(230, 226, 216, 0.16);
      color: #E6E2D8;
      font-size: 9.5px;
      font-weight: 600;
      white-space: nowrap;
    }

    .live-dot, .health-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: var(--accent-lime);
      flex-shrink: 0;
    }

    .health-pill[data-health="degraded"] .health-dot { background: var(--warn); }
    .health-pill[data-health="down"] .health-dot { background: var(--danger); }
    .health-pill[data-health="ok"] .health-dot { background: var(--accent-lime); }

    .hero-tabs {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 6px;
    }

    .hero-tab {
      appearance: none;
      border: 1px solid rgba(230, 226, 216, 0.1);
      background: var(--frosted);
      color: #E6E2D8;
      border-radius: 999px;
      padding: 6px 8px;
      font-family: var(--font-sans);
      font-size: 11px;
      font-weight: 600;
      text-align: center;
      cursor: pointer;
      transition: all 0.16s var(--ease);
    }

    .hero-tab:hover { background: var(--frosted-hover); }
    .hero-tab.active {
      background: var(--accent-lime);
      color: var(--ink);
      border-color: var(--accent-lime);
      font-weight: 700;
    }

    /* PANEL VIEWS */
    .side-panel-view {
      display: none;
      flex-direction: column;
      gap: 10px;
      width: 100%;
    }
    .side-panel-view.active { display: flex; }

    /* CREAMY STONE CARDS */
    .side-card {
      background: var(--card);
      border: 1px solid var(--card-border);
      border-radius: var(--radius-card);
      padding: 12px;
      color: var(--ink);
      box-shadow: 0 2px 8px -2px rgba(0, 0, 0, 0.18);
      transition: border-color 0.16s var(--ease);
    }
    .side-card:hover { border-color: var(--card-border-hover); }

    .eyebrow {
      font-size: 9.5px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--muted);
    }

    .chip {
      font-size: 9.5px;
      font-weight: 700;
      padding: 2px 7px;
      border-radius: 999px;
      background: var(--sub-surface);
      border: 1px solid var(--card-border);
      color: var(--ink);
    }

    .micro-btn {
      flex: 1;
      padding: 6px 8px;
      border-radius: 8px;
      border: 1px solid var(--card-border);
      background: var(--sub-surface);
      color: var(--ink);
      font-size: 10.5px;
      font-weight: 600;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      transition: all 0.15s var(--ease);
    }
    .micro-btn:hover { background: #CFC9BC; }
    .micro-btn.active {
      background: var(--accent-lime);
      border-color: rgba(15, 18, 17, 0.2);
      color: var(--ink);
      font-weight: 700;
    }

    .micro-stat-label {
      font-size: 9px;
      font-weight: 600;
      color: var(--muted);
      display: flex;
      align-items: center;
      gap: 4px;
    }
    .micro-stat-label i {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      display: inline-block;
    }
    .micro-stat-val {
      font-size: 11px;
      font-weight: 700;
      color: var(--ink);
    }

    .profile-action-circle {
      width: 30px;
      height: 30px;
      border-radius: 50%;
      border: none;
      background: var(--ink);
      color: #E6E2D8;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      flex-shrink: 0;
      transition: transform 0.15s var(--ease);
    }
    .profile-action-circle:hover { transform: scale(1.06); }

    .model-row { margin-top: 8px; }
    .model-meta { display: flex; justify-content: space-between; align-items: baseline; gap: 6px; font-size: 10.5px; margin-bottom: 3px; }
    .model-name { font-weight: 600; color: var(--ink); max-width: 135px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .model-stat-num { color: var(--muted); font-size: 10px; white-space: nowrap; }
    .model-bar-wrap { height: 5px; border-radius: 999px; background: var(--sub-surface); overflow: hidden; }
    .model-bar-fill { height: 100%; border-radius: 999px; background: var(--ink); transition: width 0.25s var(--ease); }

    .agent-active-badge {
      display: flex;
      align-items: center;
      gap: 6px;
      font-weight: 700;
      font-size: 11.5px;
      color: var(--ink);
    }
    .agent-tool-text {
      font-size: 10px;
      color: var(--muted);
    }
    .radar-sonar-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--accent-emerald);
      display: inline-block;
      flex-shrink: 0;
    }
    .radar-sonar-dot.idle { background: #8E9491; }

    .footer-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 6px 4px 2px;
      font-size: 10px;
      color: #9DA6A2;
    }
    .reconnect-btn {
      background: var(--card);
      border: 1px solid var(--card-border);
      border-radius: 999px;
      padding: 4px 10px;
      font-size: 10px;
      font-weight: 600;
      color: var(--ink);
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    .reconnect-btn:hover { background: var(--sub-surface); }
  `;
}

export function getSidebarHeroHtml(statusText: string, health?: HealthStatus | null): string {
  const safeStatus = escapeHtml(statusText && statusText.trim() ? statusText.trim() : 'Live Synced');
  const hStatus = health?.status ?? 'ok';
  const hLabel = hStatus === 'ok' ? 'SYS OK' : hStatus === 'degraded' ? 'DEGRADED' : 'OFFLINE';

  return `
    <header class="hero-banner" role="banner">
      <div class="hero-top-row">
        <div class="hero-brand">
          <button type="button" class="hero-dots-btn" title="Antigravity Presence" aria-label="Antigravity Presence">
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
              <circle cx="3" cy="3" r="1.35" fill="currentColor" />
              <circle cx="9" cy="3" r="1.35" fill="currentColor" />
              <circle cx="3" cy="9" r="1.35" fill="currentColor" />
              <circle cx="9" cy="9" r="1.35" fill="currentColor" />
            </svg>
          </button>
          <span class="hero-title">Antigravity Presence</span>
        </div>

        <div class="hero-status-group">
          <img id="sideDiscordAvatar" alt="Discord Avatar" />
          <div class="health-pill mono" id="sideHealthPill" data-health="${escapeHtml(hStatus)}" title="System Health">
            <span class="health-dot" aria-hidden="true"></span>
            <span id="sideHealthText">${hLabel}</span>
          </div>
          <div class="live-pill" id="sideStatusBadge">
            <span class="live-dot" aria-hidden="true"></span>
            <span id="sideStatusText">${safeStatus}</span>
          </div>
        </div>
      </div>

      <nav class="hero-tabs" role="tablist" aria-label="Sidebar Views">
        <button type="button" class="hero-tab active" role="tab" aria-selected="true" data-tab="overview" onclick="switchSideTab('overview', this)">Overview</button>
        <button type="button" class="hero-tab" role="tab" aria-selected="false" data-tab="agents" onclick="switchSideTab('agents', this)">Agents</button>
        <button type="button" class="hero-tab" role="tab" aria-selected="false" data-tab="models" onclick="switchSideTab('models', this)">Models</button>
      </nav>
    </header>
  `.trim();
}

export interface SidebarTimelineAndTokensParams {
  timeFormatted: string;
  lifetimeHoursFormatted: string;
  last24hHoursFormatted: string;
  totalTokensFormatted: string;
  sessionTokensCompact: string;
  cacheRatio: number;
  cacheBarRatio: number;
  inRatio: number;
  outRatio: number;
  cacheCompact: string;
  inCompact: string;
  outCompact: string;
}

export function getSidebarTimelineAndTokensHtml(params: SidebarTimelineAndTokensParams): string {
  const {
    timeFormatted,
    lifetimeHoursFormatted,
    last24hHoursFormatted,
    totalTokensFormatted,
    sessionTokensCompact,
    cacheRatio,
    cacheBarRatio,
    inRatio,
    outRatio,
    cacheCompact,
    inCompact,
    outCompact,
  } = params;

  const cacheW = clampPct(cacheBarRatio);
  const inW = clampPct(inRatio);
  const outW = clampPct(outRatio);

  const ribHeights = [28, 42, 34, 56, 48, 72, 62, 88, 76, 94, 68, 84];
  const ribbedBarsHtml = ribHeights
    .map((height, idx) => {
      const isAccent = idx >= ribHeights.length - 3;
      const bg = isAccent ? '#0F1211' : '#CFC9BC';
      return `<span class="rib-bar" style="flex:1; height:${height}%; background:${bg}; border-radius:2px;"></span>`;
    })
    .join('');

  return `
  <div class="side-card">
    <div class="card-head" style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:8px;">
      <span class="eyebrow">TIME &amp; ACTIVITY</span>
      <span class="mono" id="sideTimerDisplay" style="font-size:13px; font-weight:800; color:#0F1211;">${timeFormatted}</span>
    </div>

    <div class="clock-actions" style="display:flex; align-items:center; gap:6px; margin-bottom:12px;">
      <button class="micro-btn" id="btnPause" onclick="togglePause()" type="button">
        <span id="btnPauseIcon">
          <svg width="9" height="9" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <rect x="4" y="3" width="2.8" height="10" rx="1.2"/>
            <rect x="9.2" y="3" width="2.8" height="10" rx="1.2"/>
          </svg>
        </span>
        <span id="btnPauseLabel">Pause</span>
      </button>
      <button class="micro-btn" id="btnFresh" onclick="startFresh()" title="Start fresh session" type="button">
        <svg width="9" height="9" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M2.5 8a5.5 5.5 0 0 1 9.4-3.9L14 6m0-4v4h-4M13.5 8a5.5 5.5 0 0 1-9.4 3.9L2 10m0 4v-4h4"/>
        </svg>
        <span>Fresh</span>
      </button>
    </div>

    <div class="timeline-list" style="position:relative; padding-left:16px; display:flex; flex-direction:column; gap:9px;">
      <div style="position:absolute; left:4.25px; top:6px; bottom:6px; width:1.5px; background:#B8B1A2;"></div>

      <div class="timeline-item" style="position:relative; display:flex; align-items:center; justify-content:space-between; gap:8px;">
        <span style="position:absolute; left:-16px; top:50%; transform:translateY(-50%); width:9px; height:9px; border-radius:50%; background:#0F1211;"></span>
        <span class="eyebrow" style="font-size:9px;">Overall IDE Time</span>
        <b class="mono" id="sideOverallBadge" style="font-size:10.5px; font-weight:800; color:#0F1211;">ALL: ${lifetimeHoursFormatted}</b>
      </div>

      <div class="timeline-item" style="position:relative; display:flex; align-items:center; justify-content:space-between; gap:8px;">
        <span style="position:absolute; left:-16px; top:50%; transform:translateY(-50%); width:9px; height:9px; border-radius:50%; background:#0F1211;"></span>
        <span class="eyebrow" style="font-size:9px;">Last 24 Hours</span>
        <b class="mono" id="side24hHours" style="font-size:10.5px; font-weight:800; color:#0F1211;">24H: ${last24hHoursFormatted}</b>
      </div>

      <div class="timeline-item" style="position:relative; display:flex; align-items:center; justify-content:space-between; gap:8px;">
        <span style="position:absolute; left:-16px; top:50%; transform:translateY(-50%); width:9px; height:9px; border-radius:50%; background:#E0FF66; border:2px solid #0F1211;"></span>
        <span class="eyebrow" style="font-size:9px;">Daily Focus</span>
        <b class="mono" id="sideDailyFocus" style="font-size:10px; font-weight:800; color:#0F1211;">0m / 6h</b>
      </div>

      <div class="timeline-item" style="position:relative; display:flex; align-items:center; justify-content:space-between; gap:8px;">
        <span style="position:absolute; left:-16px; top:50%; transform:translateY(-50%); width:9px; height:9px; border-radius:50%; background:#E6E2D8; border:2px solid #0F1211;"></span>
        <span class="eyebrow" style="font-size:9px;">Session Status</span>
        <span class="mono" id="sideTimerStatus" style="font-size:10px; font-weight:800; letter-spacing:0.06em; color:#0F1211;">RUNNING</span>
      </div>
    </div>
  </div>

  <div class="side-card">
    <div class="card-head" style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:6px;">
      <span class="eyebrow">TOKEN VOLUME</span>
      <span class="chip mono" id="sideCacheRatio" style="background:#E0FF66; border-color:rgba(15,18,17,0.16);">${cacheRatio}% SAVED</span>
    </div>

    <div style="display:flex; align-items:baseline; justify-content:space-between; gap:8px; margin:2px 0 10px;">
      <span class="hero-tokens mono" id="sideTotalTokens" style="font-size:20px; font-weight:800; line-height:1;">${totalTokensFormatted}</span>
      <span class="mono" id="sideSessionTokens" style="font-size:10px; font-weight:700; color:#4A504D;">${sessionTokensCompact} session</span>
    </div>

    <div class="ribbed-chart" aria-hidden="true" style="display:flex; align-items:flex-end; gap:3px; height:26px; margin-bottom:8px;">
      ${ribbedBarsHtml}
    </div>

    <div class="ratio-bar" style="display:flex; height:5px; border-radius:3px; overflow:hidden; background:#CFC9BC; margin-bottom:8px;">
      <div class="ratio-fill-cache" id="barCache" style="width:${cacheW}%; background:#0F1211;"></div>
      <div class="ratio-fill-in" id="barIn" style="width:${inW}%; background:#5E6662;"></div>
      <div class="ratio-fill-out" id="barOut" style="width:${outW}%; background:#9DA6A2;"></div>
    </div>

    <div class="micro-stats-row mono" style="display:grid; grid-template-columns:repeat(3, 1fr); gap:6px; margin-bottom:10px;">
      <div class="micro-stat-col">
        <span class="micro-stat-label"><i style="background:#0F1211;"></i> Cache</span>
        <span class="micro-stat-val" id="sideCacheTokens">${cacheCompact}</span>
      </div>
      <div class="micro-stat-col">
        <span class="micro-stat-label"><i style="background:#5E6662;"></i> In</span>
        <span class="micro-stat-val" id="sideInTokens">${inCompact}</span>
      </div>
      <div class="micro-stat-col">
        <span class="micro-stat-label"><i style="background:#9DA6A2;"></i> Out</span>
        <span class="micro-stat-val" id="sideOutTokens">${outCompact}</span>
      </div>
    </div>

    <div style="background:#D8D3C6; border:1px solid #CFC9BC; border-radius:8px; padding:7px 9px;">
      <div style="display:flex; align-items:center; justify-content:space-between; gap:6px; margin-bottom:4px;">
        <span class="mono" id="sideCtxLabel" style="font-size:9px; font-weight:700; color:#0F1211;">CTX: 0 / 1M</span>
        <span class="chip mono" id="sideCtxPct" style="font-size:8.5px; background:#E0FF66; color:#0F1211;">0%</span>
      </div>
      <div style="height:4px; border-radius:999px; background:#B8B1A2; overflow:hidden;">
        <div id="sideCtxBar" style="height:100%; width:0%; background:#0F1211; border-radius:999px; transition:width 0.3s ease;"></div>
      </div>
    </div>
  </div>`;
}

export interface SidebarProfileAndTabsParams {
  sideMascotSvg: string;
  sideMascotState: string;
  isAgentActive: boolean;
  activeAgentModel: string;
  activeAgentTool: string;
  activeAgentsCount: number;
  modelsHtml: string;
  modelsCount: number;
  skillsHtml: string;
  skillsCount: number;
  isMcpApp?: boolean;
}

export function getSidebarProfileAndTabsHtml(params: SidebarProfileAndTabsParams): string {
  const {
    sideMascotSvg,
    sideMascotState,
    isAgentActive,
    activeAgentModel,
    activeAgentTool,
    activeAgentsCount,
    modelsHtml,
    modelsCount,
    skillsHtml,
    skillsCount,
    isMcpApp,
  } = params;

  const badgeLabel = sideMascotState.charAt(0).toUpperCase() + sideMascotState.slice(1);

  return `
  <div class="side-card" style="display:flex; flex-direction:column; gap:10px;">
    <div style="display:flex; align-items:center; justify-content:space-between; gap:10px;">
      <div style="display:flex; align-items:center; gap:9px; min-width:0; flex:1;">
        <div style="position:relative; width:32px; height:32px; border-radius:50%; background:#D8D3C6; border:1px solid #CFC9BC; display:flex; align-items:center; justify-content:center; flex-shrink:0; overflow:hidden;">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#4A504D" stroke-width="1.8"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
          <img id="sideProfileAvatar" alt="" style="position:absolute; inset:0; width:100%; height:100%; object-fit:cover; display:none;" onerror="this.style.display='none'" />
        </div>
        <div style="min-width:0;">
          <div id="sideProfileName" style="font-size:12px; font-weight:700; color:#0F1211; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">Antigravity User</div>
          <div id="sideProfileSub" style="font-size:10px; color:#4A504D; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">Discord Rich Presence</div>
        </div>
      </div>
      ${
        isMcpApp
          ? ''
          : `<button type="button" class="profile-action-circle" id="btnOpenFull" onclick="openFullDashboard()" title="Open Studio in IDE">
              <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12L12 4M12 4H6M12 4V10"/></svg>
            </button>`
      }
    </div>

    <div onclick="chirpSideMascot()" title="Click mascot" style="display:flex; align-items:center; gap:10px; background:#D8D3C6; border:1px solid #CFC9BC; border-radius:10px; padding:8px; cursor:pointer;">
      ${sideMascotSvg}
      <div style="flex:1; min-width:0; display:flex; flex-direction:column; gap:3px;">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <span class="eyebrow" id="sideMascotBadge" style="color:#0F1211;">${badgeLabel}</span>
          <span class="chip mono" id="sideCompModeChip" style="font-size:8.5px;">Mascot + Notch</span>
        </div>
        <div id="sideMascotSpeech" style="font-size:10.5px; font-weight:600; color:#4A504D; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
          ${isAgentActive ? `"${escapeHtml(activeAgentModel)} Active"` : '"Ready in Antigravity"'}
        </div>
      </div>
    </div>

    ${
      isMcpApp
        ? ''
        : `<div style="display:grid; grid-template-columns:1fr 1fr; gap:6px;">
            <button type="button" class="micro-btn" id="btnSideNotch" onclick="toggleSideNotch()">
              <span id="lblSideNotch">Toggle Notch</span>
            </button>
            <button type="button" class="micro-btn" id="btnSideBehavior" onclick="cycleSideBehavior()">
              <span id="lblSideBehavior">Mascot: Corner</span>
            </button>
          </div>
          <button type="button" class="micro-btn" id="btnOpenBrowser" onclick="openBrowserDashboard()" style="width:100%;">
            <span>Open Web Studio (127.0.0.1:41177)</span>
          </button>`
    }
  </div>
  </div> <!-- End #side-view-overview -->

  <div class="side-panel-view" id="side-view-agents">
    <div class="side-card">
      <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:10px;">
        <span class="eyebrow">ACTIVE AGENTS</span>
        <span class="chip mono" id="sideAgentCountChip" style="background:#E0FF66;">${activeAgentsCount} ACTIVE</span>
      </div>
      <div id="sideAgentContainer" style="display:flex; flex-direction:column; gap:6px;">
        ${
          isAgentActive
            ? `<div class="agent-active-badge">
                <span class="radar-sonar-dot"></span>
                <span>${escapeHtml(activeAgentModel)}</span>
              </div>
              <div class="agent-tool-text">${activeAgentTool ? 'Tool: ' + escapeHtml(activeAgentTool) : 'Planning & Acting...'}</div>`
            : `<div class="agent-active-badge">
                <span class="radar-sonar-dot idle"></span>
                <span style="color:#4A504D;">Standing By</span>
              </div>
              <div class="agent-tool-text">Telemetry Ready</div>`
        }
      </div>
    </div>
  </div>

  <div class="side-panel-view" id="side-view-models">
    <div class="side-card">
      <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:6px;">
        <span class="eyebrow">MODEL ALLOCATION</span>
        <span class="chip mono" id="sideModelCount">${modelsCount} MODELS</span>
      </div>
      <div id="sideModelList">${modelsHtml}</div>
    </div>
    <div class="side-card">
      <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:6px;">
        <span class="eyebrow">SKILL TOKENS</span>
        <span class="chip mono" id="sideSkillCount" style="background:#E0FF66;">${skillsCount} SKILLS</span>
      </div>
      <div id="sideSkillList">${skillsHtml}</div>
    </div>
  </div>

  <div class="footer-bar">
    <span id="footerWorkspaceText">1 Workspace active</span>
    <button type="button" class="reconnect-btn" id="btnReconnectRpc" onclick="reconnectDiscord()" title="Reconnect Discord RPC">
      <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M1 8a7 7 0 1 1 12 5M15 8A7 7 0 0 1 3 3"/><path d="M15 3v5h-5M1 13V8h5"/></svg>
      <span>Reconnect RPC</span>
    </button>
  </div>`;
}

export function renderSkillSharesHtml(
  shares: SkillTokenShare[] | undefined,
  fallbackStats: SkillUsageStat[] | undefined,
  totalTokens: number
): { html: string; count: number } {
  if (shares && shares.length > 0) {
    const html = shares
      .slice(0, 6)
      .map((s) => {
        const pct = clampPct(Math.round(s.percentageOfTotal));
        return `<div class="model-row">
          <div class="model-meta">
            <span class="model-name">${escapeHtml(s.skillName)}</span>
            <span class="model-stat-num mono">${formatCompactNumber(s.tokens.totalTokens)} (${pct}%)</span>
          </div>
          <div class="model-bar-wrap">
            <div class="model-bar-fill" style="width:${pct}%; background:#0F1211;"></div>
          </div>
        </div>`;
      })
      .join('');
    return { html, count: shares.length };
  }

  if (fallbackStats && fallbackStats.length > 0) {
    const denom = Math.max(
      1,
      totalTokens > 0 ? totalTokens : fallbackStats.reduce((sum, x) => sum + (x.tokens?.totalTokens || 0), 0)
    );
    const html = fallbackStats
      .slice(0, 6)
      .map((sk) => {
        const pct = clampPct(Math.round(((sk.tokens?.totalTokens || 0) / denom) * 100));
        return `<div class="model-row">
          <div class="model-meta">
            <span class="model-name">${escapeHtml(sk.skillName)}</span>
            <span class="model-stat-num mono">${formatCompactNumber(sk.tokens?.totalTokens || 0)} (${pct}%)</span>
          </div>
          <div class="model-bar-wrap">
            <div class="model-bar-fill" style="width:${pct}%; background:#0F1211;"></div>
          </div>
        </div>`;
      })
      .join('');
    return { html, count: fallbackStats.length };
  }

  return {
    html: '<div style="font-size:10px; color:#4A504D; padding:4px 0;">No skill token reads yet.</div>',
    count: 0,
  };
}

export function renderSidebarShellHtml(
  snapshot?: TrackerSnapshot | null,
  health?: HealthStatus | null,
  options?: { isMcpApp?: boolean; mascotSvg?: string }
): string {
  const tokens = snapshot?.session?.tokens;
  const totalTokens = tokens?.totalTokens ?? 0;
  const cacheTokens = tokens?.cacheReadTokens ?? 0;
  const inTokens = tokens?.inputTokens ?? 0;
  const outTokens = tokens?.outputTokens ?? 0;

  const sessionTokens = snapshot?.session?.sessionTokens?.totalTokens ?? snapshot?.sessionTokens?.totalTokens ?? 0;
  const cacheRatio =
    inTokens + cacheTokens > 0 ? Math.round((cacheTokens / (inTokens + cacheTokens)) * 100) : 0;
  const inRatio = totalTokens > 0 ? Math.max(1, Math.round((inTokens / totalTokens) * 100)) : 0;
  const outRatio = totalTokens > 0 ? Math.max(1, Math.round((outTokens / totalTokens) * 100)) : 0;
  const cacheBarRatio = totalTokens > 0 ? Math.max(0, 100 - inRatio - outRatio) : 0;

  const models = snapshot?.modelStats ?? [];
  const activeAgents = snapshot?.activeAgents ?? [];
  const isAgentActive = activeAgents.length > 0;
  const activeAgent = activeAgents[0];

  const startedAt = snapshot?.session?.startedAt ?? new Date().toISOString();
  const elapsedSec = Math.max(0, Math.floor((Date.now() - new Date(startedAt).getTime()) / 1000));
  const timeFormatted = formatDuration(elapsedSec);

  const tb = snapshot?.timeBreakdown ?? snapshot?.session?.timeBreakdown;
  const lifetimeActiveSecs = tb?.overall ?? snapshot?.session?.lifetimeActiveSeconds ?? 0;
  const last24hSecs = tb?.last24h ?? Math.min(elapsedSec, lifetimeActiveSecs || elapsedSec);

  const sideMascotState = isAgentActive
    ? activeAgent?.status === 'running_tool'
      ? 'working'
      : 'thinking'
    : 'idle';
  const sideMascotSvg =
    options?.mascotSvg ??
    `<div id="mascot-rig-side" data-state="${sideMascotState}" style="width:44px;height:44px;border-radius:10px;background:#0F1211;display:flex;align-items:center;justify-content:center;flex-shrink:0;border:1px solid rgba(224,255,102,0.35);">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="8" stroke="#E0FF66" stroke-width="2"/>
        <circle cx="9.5" cy="11" r="1.3" fill="#E0FF66"/>
        <circle cx="14.5" cy="11" r="1.3" fill="#E0FF66"/>
        <path d="M9.5 15c1.5 1.2 3.5 1.2 5 0" stroke="#E6E2D8" stroke-width="1.6" stroke-linecap="round"/>
      </svg>
    </div>`;

  const modelsHtml =
    models.length > 0
      ? models
          .slice(0, 4)
          .map((m, idx) => {
            const share = totalTokens > 0 ? Math.round((m.tokens.totalTokens / totalTokens) * 100) : 0;
            const color = idx === 0 ? '#0F1211' : idx === 1 ? '#137A50' : '#4A504D';
            return `<div class="model-row">
              <div class="model-meta">
                <span class="model-name">${escapeHtml(m.model)}</span>
                <span class="model-stat-num mono">${formatCompactNumber(m.tokens.totalTokens)} (${share}%)</span>
              </div>
              <div class="model-bar-wrap">
                <div class="model-bar-fill" style="width:${share}%; background:${color};"></div>
              </div>
            </div>`;
          })
          .join('')
      : '<div style="font-size:10px; color:#4A504D; padding:4px 0;">No model tokens logged yet.</div>';

  const skillRender = renderSkillSharesHtml(snapshot?.skillTokenShares, snapshot?.skillStats, totalTokens);

  return `
    ${getSidebarHeroHtml('Live Synced', health)}
    <div class="side-panel-view active" id="side-view-overview">
      ${getSidebarTimelineAndTokensHtml({
        timeFormatted,
        lifetimeHoursFormatted: formatLifetimeHours(lifetimeActiveSecs),
        last24hHoursFormatted: formatLifetimeHours(last24hSecs),
        totalTokensFormatted: formatNumber(totalTokens),
        sessionTokensCompact: formatCompactNumber(sessionTokens),
        cacheRatio,
        cacheBarRatio,
        inRatio,
        outRatio,
        cacheCompact: formatCompactNumber(cacheTokens),
        inCompact: formatCompactNumber(inTokens),
        outCompact: formatCompactNumber(outTokens),
      })}
      ${getSidebarProfileAndTabsHtml({
        sideMascotSvg,
        sideMascotState,
        isAgentActive,
        activeAgentModel: activeAgent?.model ?? 'AI Agent',
        activeAgentTool: activeAgent?.activeTool ?? '',
        activeAgentsCount: activeAgents.length,
        modelsHtml,
        modelsCount: models.length,
        skillsHtml: skillRender.html,
        skillsCount: skillRender.count,
        isMcpApp: options?.isMcpApp,
      })}
  `;
}

export function getSharedMascotCss(): string {
  return `
    #mascot-rig-side { transition: transform 0.2s var(--ease); }
    #mascot-rig-side[data-state="working"] { box-shadow: 0 0 0 2px rgba(224, 255, 102, 0.45); }
    #mascot-rig-side[data-state="surprised"] { transform: scale(1.06); }
  `;
}

/**
 * Browser-side DOM updater shared by the MCP App (and mirrors sidebar-provider's inline updater).
 */
export function updateSidebarDom(snap: TrackerSnapshot | null, health?: HealthStatus | null): void {
  if (typeof document === 'undefined') return;

  if (health) {
    const hPill = document.getElementById('sideHealthPill');
    const hText = document.getElementById('sideHealthText');
    if (hPill) hPill.setAttribute('data-health', health.status);
    if (hText) {
      hText.textContent =
        health.status === 'ok' ? 'SYS OK' : health.status === 'degraded' ? 'DEGRADED' : 'OFFLINE';
    }
  }

  if (!snap) return;

  const badge = document.getElementById('sideStatusText');
  if (badge && (badge.textContent === 'Connecting...' || badge.textContent === 'Initializing')) {
    badge.textContent = 'Live Synced';
  }

  const extSnap = snap as ExtendedSnapshot;

  if (extSnap.discord?.user?.avatarUrl) {
    const av = document.getElementById('sideDiscordAvatar') as HTMLImageElement | null;
    if (av) {
      av.src = extSnap.discord.user.avatarUrl;
      av.style.display = 'block';
    }
    const pav = document.getElementById('sideProfileAvatar') as HTMLImageElement | null;
    if (pav) {
      pav.src = extSnap.discord.user.avatarUrl;
      pav.style.display = 'block';
    }
    const pname = document.getElementById('sideProfileName');
    if (pname) pname.textContent = extSnap.discord.user.globalName || extSnap.discord.user.username || 'Discord User';
    const psub = document.getElementById('sideProfileSub');
    if (psub) psub.textContent = extSnap.discord.connected ? 'Discord Connected' : 'Standby';
  }

  const tokens =
    snap.session?.tokens && snap.session.tokens.totalTokens > 0
      ? snap.session.tokens
      : snap.lifetimeTokens && snap.lifetimeTokens.totalTokens > 0
        ? snap.lifetimeTokens
        : snap.session?.tokens;

  if (tokens) {
    const tot = tokens.totalTokens || 0;
    const cTok = tokens.cacheReadTokens || 0;
    const inTok = tokens.inputTokens || 0;
    const outTok = tokens.outputTokens || 0;
    const ratio = inTok + cTok > 0 ? Math.round((cTok / (inTok + cTok)) * 100) : 0;

    const totEl = document.getElementById('sideTotalTokens');
    if (totEl) totEl.textContent = formatNumber(tot);
    const cEl = document.getElementById('sideCacheTokens');
    if (cEl) cEl.textContent = formatCompactNumber(cTok);
    const inEl = document.getElementById('sideInTokens');
    if (inEl) inEl.textContent = formatCompactNumber(inTok);
    const outEl = document.getElementById('sideOutTokens');
    if (outEl) outEl.textContent = formatCompactNumber(outTok);
    const ratEl = document.getElementById('sideCacheRatio');
    if (ratEl) ratEl.textContent = `${ratio}% SAVED`;

    const sessionTok = snap.session?.sessionTokens?.totalTokens ?? snap.sessionTokens?.totalTokens ?? 0;
    const sEl = document.getElementById('sideSessionTokens');
    if (sEl) sEl.textContent = `${formatCompactNumber(sessionTok)} session`;

    const inR = tot > 0 ? Math.max(1, Math.round((inTok / tot) * 100)) : 0;
    const outR = tot > 0 ? Math.max(1, Math.round((outTok / tot) * 100)) : 0;
    const cR = tot > 0 ? Math.max(0, 100 - inR - outR) : 0;
    const bC = document.getElementById('barCache');
    const bI = document.getElementById('barIn');
    const bO = document.getElementById('barOut');
    if (bC) bC.style.width = `${cR}%`;
    if (bI) bI.style.width = `${inR}%`;
    if (bO) bO.style.width = `${outR}%`;
  }

  if (snap.session?.startedAt) {
    const startMs = Date.parse(snap.session.startedAt) || Date.now();
    const timerEl = document.getElementById('sideTimerDisplay');
    if (timerEl) {
      timerEl.textContent = formatDuration(Math.floor((Date.now() - startMs) / 1000));
    }
  }

  const tb = snap.timeBreakdown ?? snap.session?.timeBreakdown;
  const lifeSecs = tb?.overall ?? snap.session?.lifetimeActiveSeconds ?? 0;
  const last24Secs = tb?.last24h ?? lifeSecs;
  const b24El = document.getElementById('side24hHours');
  if (b24El) b24El.textContent = `24H: ${formatLifetimeHours(last24Secs)}`;
  const bAllEl = document.getElementById('sideOverallBadge');
  if (bAllEl) bAllEl.textContent = `ALL: ${formatLifetimeHours(lifeSecs)}`;

  if (snap.dailyFocus) {
    const dfEl = document.getElementById('sideDailyFocus');
    if (dfEl) {
      const goalH = Math.round((snap.dailyFocus.goalSeconds || 21600) / 3600);
      dfEl.textContent = `${formatLifetimeHours(snap.dailyFocus.todaySeconds)} / ${goalH}h • ${snap.dailyFocus.streakDays}d`;
    }
  }

  if (snap.contextWindow) {
    const cw = snap.contextWindow;
    const cLbl = document.getElementById('sideCtxLabel');
    const cPct = document.getElementById('sideCtxPct');
    const cBar = document.getElementById('sideCtxBar');
    if (cLbl) cLbl.textContent = `CTX: ${formatCompactNumber(cw.usedTokens)} / ${formatCompactNumber(cw.maxTokens)}`;
    if (cPct) {
      cPct.textContent = `${cw.percentFull}%${cw.isNearLimit ? ' !' : ''}`;
      cPct.style.background = cw.isNearLimit ? '#FDECE8' : '#E0FF66';
      cPct.style.color = cw.isNearLimit ? '#DC2626' : '#0F1211';
    }
    if (cBar) {
      cBar.style.width = `${clampPct(cw.percentFull)}%`;
      cBar.style.background = cw.isNearLimit ? '#DC2626' : '#0F1211';
    }
  }

  const skList = document.getElementById('sideSkillList');
  const skCount = document.getElementById('sideSkillCount');
  const skResult = renderSkillSharesHtml(snap.skillTokenShares, snap.skillStats, tokens?.totalTokens ?? 0);
  if (skCount) skCount.textContent = `${skResult.count} SKILLS`;
  if (skList) skList.innerHTML = skResult.html;

  const agents = snap.activeAgents ?? [];
  const rig = document.getElementById('mascot-rig-side');
  const mBadge = document.getElementById('sideMascotBadge');
  const mSpeech = document.getElementById('sideMascotSpeech');
  const mState =
    agents.length > 0
      ? agents[0]?.status === 'running_tool'
        ? 'working'
        : 'thinking'
      : 'idle';
  if (rig) rig.setAttribute('data-state', mState);
  if (mBadge) mBadge.textContent = mState.charAt(0).toUpperCase() + mState.slice(1);
  if (mSpeech) {
    mSpeech.textContent =
      agents.length > 0
        ? `"${agents[0]?.model || 'Agent'}${agents[0]?.activeTool ? ' • ' + agents[0].activeTool : ' Thinking...'}"`
        : '"Ready in Antigravity"';
  }

  const countEl = document.getElementById('sideAgentCountChip');
  if (countEl) countEl.textContent = `${agents.length} ACTIVE`;
  const agentBox = document.getElementById('sideAgentContainer');
  if (agentBox) {
    if (agents.length > 0) {
      const a = agents[0]!;
      agentBox.innerHTML = `<div class="agent-active-badge"><span class="radar-sonar-dot"></span><span>${escapeHtml(a.model || 'AI Agent')}</span></div><div class="agent-tool-text">${a.activeTool ? 'Tool: ' + escapeHtml(a.activeTool) : 'Thinking & Planning...'}</div>`;
    } else {
      agentBox.innerHTML = `<div class="agent-active-badge"><span class="radar-sonar-dot idle"></span><span style="color:#4A504D;">Standing By</span></div><div class="agent-tool-text">Telemetry Ready</div>`;
    }
  }

  const models = snap.modelStats ?? [];
  const mListEl = document.getElementById('sideModelList');
  const mCountEl = document.getElementById('sideModelCount');
  if (mCountEl) mCountEl.textContent = `${models.length} MODELS`;
  if (mListEl && models.length > 0) {
    const totTokens = tokens?.totalTokens || 1;
    mListEl.innerHTML = models
      .slice(0, 4)
      .map((m, i) => {
        const share = totTokens > 0 ? Math.round((m.tokens.totalTokens / totTokens) * 100) : 0;
        const color = i === 0 ? '#0F1211' : i === 1 ? '#137A50' : '#4A504D';
        return `<div class="model-row">
          <div class="model-meta">
            <span class="model-name">${escapeHtml(m.model)}</span>
            <span class="model-stat-num mono">${formatCompactNumber(m.tokens.totalTokens)} (${share}%)</span>
          </div>
          <div class="model-bar-wrap"><div class="model-bar-fill" style="width:${share}%; background:${color};"></div></div>
        </div>`;
      })
      .join('');
  }

  const wsEl = document.getElementById('footerWorkspaceText');
  if (wsEl) {
    const c = extSnap.workspaces?.count ?? 1;
    wsEl.textContent = c > 1 ? `${c} Workspaces active` : '1 Workspace active';
  }
}
