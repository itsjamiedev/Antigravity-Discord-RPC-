import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { build as esbuild } from 'esbuild';
import { defineConfig } from 'tsup';

const nodeEntries: Record<string, string> = {
  extension: 'src/extension/index.ts',
  'hook-forwarder': 'src/forwarder/hook-forwarder.ts',
  daemon: 'src/daemon/index.ts',
};

if (existsSync(resolve('src/mcp/server.ts'))) {
  nodeEntries['mcp-server'] = 'src/mcp/server.ts';
}

async function bundleMcpAppSidebar(): Promise<void> {
  const entry = resolve('src/mcp/app-sidebar.ts');
  if (!existsSync(entry)) return;

  const result = await esbuild({
    entryPoints: [entry],
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    target: ['es2022'],
    minify: true,
    legalComments: 'none',
  });

  const jsCode = result.outputFiles?.[0]?.text ?? '';
  const safeJsCode = jsCode.replace(/<\/script>/gi, '<\\/script>');
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Antigravity Presence</title>
</head>
<body>
  <div id="app"></div>
  <script>${safeJsCode}</script>
</body>
</html>
`;

  const outPath = resolve('dist/mcp-app-sidebar.html');
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, html, 'utf8');
}

export default defineConfig([
  {
    entry: nodeEntries,
    format: ['cjs'],
    target: 'node20',
    platform: 'node',
    outDir: 'dist',
    clean: true,
    minify: false,
    sourcemap: false,
    bundle: true,
    splitting: false,
    noExternal: ['zod', '@modelcontextprotocol/sdk'],
    outExtension() {
      return {
        js: '.cjs',
      };
    },
    external: ['vscode', 'better-sqlite3'],
    async onSuccess() {
      await bundleMcpAppSidebar();
    },
  },
]);
