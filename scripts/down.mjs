#!/usr/bin/env node
import { spawnSync } from 'node:child_process';

function run(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, { stdio: 'inherit', shell: false, ...opts });
  return res.status ?? 1;
}

console.log('[down] derrubando o ambiente (projeto: catraca)...');
const status = run('docker', ['compose', '-p', 'catraca', 'down', '--remove-orphans']);
if (status !== 0) {
  console.error('[down] falha ao derrubar compose.');
  process.exit(status);
}

await new Promise((r) => setTimeout(r, 1500));

const ps = spawnSync('docker', ['ps', '--filter', 'name=catraca', '--format', '{{.Names}}'], {
  encoding: 'utf8',
});
const remaining = (ps.stdout || '').trim().split('\n').filter(Boolean);
if (remaining.length > 0) {
  console.error('[down] containers ainda ativos:', remaining.join(', '));
  process.exit(1);
}

const probe = spawnSync('node', ['-e', `
  fetch('http://localhost:3000/api/health').then(() => process.exit(1)).catch(() => process.exit(0));
`], { encoding: 'utf8' });
if (probe.status !== 0) {
  console.error('[down] porta 3000 ainda responde.');
  process.exit(1);
}

console.log('[down] pronto. Nenhuma porta ou container do projeto permanece ativo.');
