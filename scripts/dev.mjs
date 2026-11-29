// Starts the API (backend, :4000) and the web app (frontend, :5173) together,
// with prefixed output, and shuts both down on Ctrl+C. Zero dependencies —
// just node's child_process — so `npm run dev` at the repo root works after
// `npm run install:all` with nothing else to set up.
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const isWin = process.platform === 'win32';

const procs = [
  { name: 'api', color: '\x1b[36m', cwd: path.join(root, 'backend') },
  { name: 'web', color: '\x1b[35m', cwd: path.join(root, 'frontend') },
].map(({ name, color, cwd }) => {
  const child = spawn('npm run dev', { cwd, shell: true, env: process.env });
  const tag = `${color}[${name}]\x1b[0m `;
  const pipe = (stream, out) =>
    stream.on('data', (chunk) => {
      for (const line of String(chunk).split(/\r?\n/)) if (line.trim()) out.write(tag + line + '\n');
    });
  pipe(child.stdout, process.stdout);
  pipe(child.stderr, process.stderr);
  child.on('exit', (code) => {
    if (!shuttingDown) {
      console.log(`${tag}exited (${code}) — stopping the other process too`);
      shutdown(code ?? 1);
    }
  });
  return child;
});

let shuttingDown = false;
function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of procs) {
    if (!child.pid) continue;
    // `shell: true` means child.kill() only reaches the shell, not the node
    // process beneath it — kill the whole tree instead.
    if (isWin) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    else child.kill('SIGTERM');
  }
  process.exit(code);
}
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

console.log('\nStarting GroundView — API on http://localhost:4000, app on http://localhost:5173\n');
