// Стенд для сканера: платний сайт у локальному середовищі Cloudflare і вигаданий банк. node stand.mjs <site dir> <wrangler bin> <port> <seconds>
import path from 'node:path';
import { spawn } from 'node:child_process';
import { startBank } from './bank.mjs';
const [siteArg, wranglerArg, port, seconds] = process.argv.slice(2);
const siteDir = path.resolve(siteArg);
const wranglerBin = path.resolve(wranglerArg);
const bank = await startBank();
const args = ['pages', 'dev', siteDir, '--port', port, '--ip', '127.0.0.1', '--inspector-port', String(Number(port) + 1000), '--persist-to', path.join(path.dirname(siteDir), `state-${port}`), '--compatibility-date', '2026-11-01', '--show-interactive-dev-session', 'false', '--binding', 'MONO_TOKEN=test-token', '--binding', `MONO_API=${bank.base}`, '--binding', 'MONO_REHEARSAL=1'];
const child = spawn(wranglerBin, args, { cwd: path.dirname(siteDir), env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1', NO_COLOR: '1' }, stdio: 'ignore', detached: true });
setTimeout(async () => {
  try { process.kill(-child.pid, 'SIGTERM'); } catch { /* уже зупинено */ }
  console.log(JSON.stringify({ bankRequests: bank.log.length, invoices: bank.invoices.size, methods: [...new Set(bank.log.map((entry) => `${entry.method} ${entry.path.split('?')[0]}`))] }));
  await bank.close();
  process.exit(0);
}, Number(seconds) * 1000);
