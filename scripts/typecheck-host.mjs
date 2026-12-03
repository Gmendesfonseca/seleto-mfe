// The host consumes the remotes' types from their manifest URLs while it builds,
// so each remote's build output has to be served for the duration of that build.
import { createServer } from 'node:http';
import { createReadStream, existsSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const remotes = [
  { dist: join(root, 'apps/ranking/dist'), port: 3001 },
  { dist: join(root, 'apps/marketplace/dist'), port: 3002 },
];
const types = { '.json': 'application/json', '.js': 'text/javascript', '.zip': 'application/zip' };

const servers = remotes.map(({ dist }) =>
  createServer((req, res) => {
    const file = normalize(join(dist, new URL(req.url, 'http://x').pathname));
    if (!file.startsWith(dist) || !existsSync(file)) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
    createReadStream(file).pipe(res);
  }),
);

await Promise.all(
  servers.map(
    (server, i) => new Promise((resolve) => server.listen(remotes[i].port, '127.0.0.1', resolve)),
  ),
);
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
  servers.forEach((server) => server.close());
}
process.exit(status ?? 1);
