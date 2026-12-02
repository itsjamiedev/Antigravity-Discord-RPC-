import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createPresenceMcpServer,
  MCP_APP_MIME_TYPE,
  SIDEBAR_RESOURCE_URI,
} from '../mcp/server.js';
import type { HealthStatus } from '../shared/types.js';

describe('Presence MCP Server', () => {
  const tempDirs: string[] = [];
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    for (const fn of cleanups.splice(0)) {
      await fn();
    }
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function makeTempDir(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-mcp-test-'));
    tempDirs.push(dir);
    return dir;
  }

  async function setupClient(options: {
    daemonPort?: number;
    sidebarHtmlPath?: string;
    tokenStorePath?: string;
    crashReportPath?: string;
  }) {
    const server = createPresenceMcpServer(options);
    const client = new Client({ name: 'qa-test-client', version: '1.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

    await server.connect(serverTransport);
    await client.connect(clientTransport);

    cleanups.push(async () => {
      await client.close();
      await server.close();
    });

    return { client, server };
  }

  it('lists all expected tools including open_presence_panel metadata and app-only visibility', async () => {
    const dir = makeTempDir();
    const { client } = await setupClient({
      daemonPort: 59999,
      tokenStorePath: path.join(dir, 'tokens.json'),
      crashReportPath: path.join(dir, 'crashes.jsonl'),
    });

    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    expect(names).toEqual(
      expect.arrayContaining([
        'open_presence_panel',
        'get_telemetry',
        'get_skill_tokens',
        'get_context_fullness',
        'get_health',
        'report_crash',
        'app_refresh_telemetry',
        'app_trigger_action',
      ])
    );

    const openPanel = tools.find((t) => t.name === 'open_presence_panel');
    expect(openPanel?._meta?.ui).toMatchObject({ resourceUri: SIDEBAR_RESOURCE_URI });
    const agUi = openPanel?._meta?.['com.google.antigravity/ui'] as {
      entrypoints?: Array<{ type: string; title: string }>;
    };
    expect(agUi?.entrypoints).toEqual(
      expect.arrayContaining([
        { type: 'aux_pane', title: 'Antigravity Presence' },
        { type: 'global', title: 'Antigravity Presence' },
      ])
    );

    const appRefresh = tools.find((t) => t.name === 'app_refresh_telemetry');
    const appAction = tools.find((t) => t.name === 'app_trigger_action');
    expect(appRefresh?._meta?.ui).toMatchObject({ visibility: ['app'] });
    expect(appAction?._meta?.ui).toMatchObject({ visibility: ['app'] });
  });

  it('serves ui://antigravity-presence/sidebar.html with text/html;profile=mcp-app', async () => {
    const dir = makeTempDir();
    const htmlPath = path.join(dir, 'sidebar.html');
    fs.writeFileSync(htmlPath, '<!DOCTYPE html><html><body>MCP Sidebar Test</body></html>', 'utf8');

    const { client } = await setupClient({
      daemonPort: 59999,
      sidebarHtmlPath: htmlPath,
      tokenStorePath: path.join(dir, 'tokens.json'),
      crashReportPath: path.join(dir, 'crashes.jsonl'),
    });

    const resources = await client.listResources();
    expect(resources.resources.some((r) => r.uri === SIDEBAR_RESOURCE_URI)).toBe(true);

    const read = await client.readResource({ uri: SIDEBAR_RESOURCE_URI });
    expect(read.contents).toHaveLength(1);
    expect(read.contents[0]?.mimeType).toBe(MCP_APP_MIME_TYPE);
    expect((read.contents[0] as { text?: string }).text).toContain('MCP Sidebar Test');
  });

  it('executes open_presence_panel({}), get_skill_tokens({}), get_health({}), and report_crash(...) in offline fallback mode', async () => {
    const dir = makeTempDir();
    const crashReportPath = path.join(dir, 'crashes.jsonl');
    const { client } = await setupClient({
      daemonPort: 59999,
      tokenStorePath: path.join(dir, 'tokens.json'),
      crashReportPath,
    });

    const panelRes = await client.callTool({ name: 'open_presence_panel', arguments: {} });
    const panelStructured = panelRes.structuredContent as { daemonOnline: boolean; health: HealthStatus };
    expect(panelStructured.daemonOnline).toBe(false);
    expect(panelStructured.health.status).toBe('down');

    const skillRes = await client.callTool({ name: 'get_skill_tokens', arguments: {} });
    const skillStructured = skillRes.structuredContent as {
      skillTokenShares: unknown[];
      totalSkillTokens: number;
      totalSkills: number;
    };
    expect(Array.isArray(skillStructured.skillTokenShares)).toBe(true);
    expect(skillStructured.totalSkillTokens).toBe(0);

    const healthRes = await client.callTool({ name: 'get_health', arguments: {} });
    const healthStructured = healthRes.structuredContent as HealthStatus;
    expect(healthStructured.status).toBe('down');
    expect(healthStructured.daemon.running).toBe(false);

    const crashRes = await client.callTool({
      name: 'report_crash',
      arguments: {
        source: 'mcp-app',
        errorName: 'TypeError',
        message: 'Failed at C:\\Users\\dev\\secret.ts with token Bearer sk-secret1234567890',
      },
    });
    const crashStructured = crashRes.structuredContent as {
      accepted: boolean;
      deliveredToDaemon: boolean;
      report: { message: string };
    };
    expect(crashStructured.accepted).toBe(true);
    expect(crashStructured.deliveredToDaemon).toBe(false);
    expect(crashStructured.report.message).not.toContain('C:\\Users\\dev');
    expect(crashStructured.report.message).not.toContain('sk-secret1234567890');
    expect(fs.existsSync(crashReportPath)).toBe(true);
  });

  it('forwards get_health and report_crash to a live daemon over 127.0.0.1', async () => {
    const dir = makeTempDir();
    const receivedCrashes: unknown[] = [];

    const mockDaemon = http.createServer((req, res) => {
      if (req.method === 'GET' && req.url === '/api/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            status: 'ok',
            daemon: { running: true, pid: 1234, uptimeSeconds: 42, port: 41177, version: '2.3.1' },
            discord: { connected: true, state: 'connected', lastError: null },
            storage: { sqliteOk: true, tokenStoreOk: true, spooledEvents: 0 },
            recentCrashCount: 0,
            checkedAt: new Date().toISOString(),
          })
        );
        return;
      }

      if (req.method === 'POST' && req.url === '/api/crash') {
        let body = '';
        req.on('data', (c) => (body += c));
        req.on('end', () => {
          receivedCrashes.push(JSON.parse(body));
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ accepted: true }));
        });
        return;
      }

      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => mockDaemon.listen(0, '127.0.0.1', resolve));
    const addr = mockDaemon.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;

    cleanups.push(
      () =>
        new Promise<void>((resolve) => {
          mockDaemon.close(() => resolve());
        })
    );

    const { client } = await setupClient({
      daemonPort: port,
      tokenStorePath: path.join(dir, 'tokens.json'),
      crashReportPath: path.join(dir, 'crashes.jsonl'),
    });

    const healthRes = await client.callTool({ name: 'get_health', arguments: {} });
    const health = healthRes.structuredContent as HealthStatus;
    expect(health.status).toBe('ok');
    expect(health.daemon.running).toBe(true);
    expect(health.discord.connected).toBe(true);

    const crashRes = await client.callTool({
      name: 'report_crash',
      arguments: {
        source: 'mcp-server',
        errorName: 'Error',
        message: 'Live daemon test crash',
      },
    });
    const crashStructured = crashRes.structuredContent as { accepted: boolean; deliveredToDaemon: boolean };
    expect(crashStructured.accepted).toBe(true);
    expect(crashStructured.deliveredToDaemon).toBe(true);
    expect(receivedCrashes).toHaveLength(1);
  });
});
