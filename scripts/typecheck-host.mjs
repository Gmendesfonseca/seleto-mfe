// The host consumes the remote's types from its manifest URL while it builds,
// so the remote build output has to be served for the duration of that build.
import { createServer } from 'node:http';
import { createReadStream, existsSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const remoteDist = join(root, 'apps/ranking/dist');
const types = { '.json': 'application/json', '.js': 'text/javascript', '.zip': 'application/zip' };

const server = createServer((req, res) => {
  const file = normalize(join(remoteDist, new URL(req.url, 'http://x').pathname));
  if (!file.startsWith(remoteDist) || !existsSync(file)) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(res);
});

await new Promise((resolve) => server.listen(3001, '127.0.0.1', resolve));
let status = 1;
try {
  // Async spawn: a synchronous one would block the event loop that serves the remote.
  const run = (...args) =>
    new Promise((resolve) => {
      spawn('pnpm', args, { cwd: root, stdio: 'inherit' }).on('close', (code) =>
        resolve(code ?? 1),
      );
    });
  status = (await run('--filter', 'host', 'build')) || (await run('--filter', 'host', 'typecheck'));
} finally {
  server.close();
}
process.exit(status ?? 1);
