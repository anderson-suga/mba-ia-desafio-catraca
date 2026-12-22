#!/usr/bin/env node
import { spawnSync } from 'node:child_process';

const HEALTH_URL = 'http://localhost:3000/api/health';
const TIMEOUT_MS = 180_000;

function run(cmd, args) {
  const res = spawnSync(cmd, args, { stdio: 'inherit', shell: false });
  if (res.status !== 0) {
    console.error(`\n[up] comando falhou: ${cmd} ${args.join(' ')}`);
    process.exit(res.status ?? 1);
  }
}

async function waitForHealth() {
  const start = Date.now();
  while (Date.now() - start < TIMEOUT_MS) {
    try {
      const res = await fetch(HEALTH_URL);
      if (res.ok) {
        const body = await res.json();
        if (body && body.status === 'ok') return true;
      }
    } catch {
      // ainda subindo
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}

console.log('[up] build e subida do ambiente (projeto: catraca)...');
run('docker', ['compose', '-p', 'catraca', 'up', '--build', '-d', '--wait']);

console.log('[up] aguardando /api/health...');
const ok = await waitForHealth();
if (!ok) {
  console.error('[up] API não respondeu saudável dentro do tempo limite.');
  process.exit(1);
}

console.log('');
console.log('[up] pronto!');
console.log('  WEB: http://localhost:3000');
console.log('  API: http://localhost:3000');
console.log('');
