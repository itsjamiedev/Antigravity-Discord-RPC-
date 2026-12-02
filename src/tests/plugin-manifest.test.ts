import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT_DIR = path.resolve(__dirname, '..', '..');
const PLUGIN_DIR = path.join(ROOT_DIR, 'plugin');

const ALLOWED_PLUGIN_JSON_KEYS = new Set([
  'name',
  'displayName',
  'version',
  'description',
  'logo',
  'suggestedPrompts',
  'author',
  'repository',
  'homepage',
]);

describe('Plugin Manifests', () => {
  it('validates plugin/plugin.json against the strict schema', () => {
    const manifestPath = path.join(PLUGIN_DIR, 'plugin.json');
    expect(fs.existsSync(manifestPath)).toBe(true);

    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Record<string, unknown>;
    const keys = Object.keys(manifest);

    for (const key of keys) {
      expect(ALLOWED_PLUGIN_JSON_KEYS.has(key)).toBe(true);
    }

    expect(manifest['name']).toBe('antigravity-presence');
    expect(manifest['displayName']).toBe('Antigravity Presence');
    expect(typeof manifest['version']).toBe('string');
    expect(String(manifest['version'])).toMatch(/^\d+\.\d+\.\d+/);
    expect(typeof manifest['description']).toBe('string');
    expect(String(manifest['description']).length).toBeGreaterThan(0);

    expect(manifest['logo']).toBe('assets/logo.png');
    expect(fs.existsSync(path.join(PLUGIN_DIR, String(manifest['logo'])))).toBe(true);

    expect(Array.isArray(manifest['suggestedPrompts'])).toBe(true);
    const prompts = manifest['suggestedPrompts'] as unknown[];
    expect(prompts.length).toBeGreaterThan(0);
    expect(prompts.length).toBeLessThanOrEqual(3);
  });

  it('validates plugin/hooks.json event wiring and hook-forwarder command', () => {
    const hooksPath = path.join(PLUGIN_DIR, 'hooks.json');
    expect(fs.existsSync(hooksPath)).toBe(true);

    const hooksConfig = JSON.parse(fs.readFileSync(hooksPath, 'utf8')) as Record<string, unknown>;
    const pluginHooks = hooksConfig['antigravity-presence'] as Record<string, unknown>;
    expect(pluginHooks).toBeDefined();

    const simpleEvents = ['SessionStart', 'PreInvocation', 'PostInvocation', 'Stop'];
    for (const eventName of simpleEvents) {
      const entries = pluginHooks[eventName] as Array<{ type: string; command: string }>;
      expect(Array.isArray(entries)).toBe(true);
      expect(entries.length).toBeGreaterThan(0);
      expect(entries[0]).toMatchObject({
        type: 'command',
        command: `node dist/hook-forwarder.cjs ${eventName}`,
      });
    }

    const toolEvents = ['PreToolUse', 'PostToolUse'];
    for (const eventName of toolEvents) {
      const entries = pluginHooks[eventName] as Array<{
        matcher: string;
        hooks: Array<{ type: string; command: string }>;
      }>;
      expect(Array.isArray(entries)).toBe(true);
      expect(entries.length).toBeGreaterThan(0);
      expect(entries[0]?.matcher).toBe('*');
      expect(entries[0]?.hooks?.[0]).toMatchObject({
        type: 'command',
        command: `node dist/hook-forwarder.cjs ${eventName}`,
      });
    }
  });

  it('validates plugin/mcp_config.json stdio server entry', () => {
    const mcpConfigPath = path.join(PLUGIN_DIR, 'mcp_config.json');
    expect(fs.existsSync(mcpConfigPath)).toBe(true);

    const config = JSON.parse(fs.readFileSync(mcpConfigPath, 'utf8')) as {
      mcpServers?: Record<string, { command: string; args: string[] }>;
    };

    expect(config.mcpServers).toBeDefined();
    expect(config.mcpServers?.['antigravity-presence']).toEqual({
      command: 'node',
      args: ['${PLUGIN_ROOT}/dist/mcp-server.cjs'],
    });
  });
});
