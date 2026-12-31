import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { createServer } from 'vite';

const require = createRequire(import.meta.url);
const root = process.cwd();
const run = (file, args) => {
  const result = spawnSync(process.execPath, [path.join(root, file), ...args], {
    stdio: 'inherit',
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
};

run('node_modules/typescript/bin/tsc', ['-p', 'tsconfig.node.json']);
run('node_modules/vite/bin/vite.js', ['build', '--config', 'vite.preload.config.mts']);
const server = await createServer({ configFile: path.join(root, 'vite.config.mts') });
await server.listen();
const url = server.resolvedUrls?.local[0];
if (!url) {
  await server.close();
  throw new Error('Vite did not provide a local URL.');
}
const electron = spawn(require('electron'), ['.'], {
  stdio: 'inherit',
  env: { ...process.env, ELECTRON_RENDERER_URL: url },
});
electron.on('exit', async (code) => {
  await server.close();
  process.exit(code ?? 0);
});
electron.on('error', async (error) => {
  console.error(error);
  await server.close();
  process.exit(1);
});
