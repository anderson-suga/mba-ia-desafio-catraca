#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { writeFileSync, mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomInt } from 'node:crypto';

// Unique per run so concurrent gate executions do not collide.
const TEST_PROJECT = `catraca-test-${process.pid}-${randomInt(1000, 9999)}`;
const TEST_PORT = 55000 + randomInt(0, 999);
const TEST_DB_URL = `postgres://catraca:catraca@127.0.0.1:${TEST_PORT}/catraca_test`;

function run(cmd, args, opts = {}) {
  console.log(`\n[gates] ${cmd} ${args.join(' ')}`);
  const res = spawnSync(cmd, args, { stdio: 'inherit', shell: false, ...opts });
  if (res.status !== 0) {
    console.error(`[gates] falhou: ${cmd} ${args.join(' ')}`);
    cleanup();
    process.exit(res.status ?? 1);
  }
}

function runCapture(cmd, args, opts = {}) {
  return spawnSync(cmd, args, { encoding: 'utf8', shell: false, ...opts });
}

function cleanup() {
  spawnSync('docker', ['compose', '-p', TEST_PROJECT, 'down', '-v', '--remove-orphans'], {
    stdio: 'ignore',
  });
}

function waitForPostgres() {
  for (let i = 0; i < 60; i += 1) {
    const res = runCapture('docker', [
      'compose', '-p', TEST_PROJECT, 'exec', '-T', 'postgres',
      'pg_isready', '-U', 'catraca', '-d', 'catraca_test', '-h', '127.0.0.1',
    ]);
    if (res.status === 0) return true;
    spawnSync('node', ['-e', 'setTimeout(()=>{},1000)'], { stdio: 'ignore' });
  }
  return false;
}

console.log('[gates] 0/4 preparando dependências');
if (!existsSync(path.resolve(process.cwd(), 'node_modules'))) {
  run('npm', ['install']);
}
run('npm', ['run', 'build', '-w', '@catraca/shared']);

console.log('[gates] 1/4 typecheck');
run('npm', ['run', 'typecheck']);

console.log('[gates] 2/4 build');
run('npm', ['run', 'build']);

console.log('[gates] 3/4 subindo Postgres de teste');
cleanup();
const compose = `
name: ${TEST_PROJECT}
services:
  postgres:
    image: postgres:17-alpine
    environment:
      POSTGRES_USER: catraca
      POSTGRES_PASSWORD: catraca
      POSTGRES_DB: catraca_test
    ports:
      - "127.0.0.1:${TEST_PORT}:5432"
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U catraca -d catraca_test -h 127.0.0.1"]
      interval: 1s
      timeout: 3s
      retries: 30
`;

const tmp = mkdtempSync(path.join(tmpdir(), 'catraca-gates-'));
const composePath = path.join(tmp, 'docker-compose.test.yml');
writeFileSync(composePath, compose);

run('docker', ['compose', '-p', TEST_PROJECT, '-f', composePath, 'up', '-d', '--wait']);
if (!waitForPostgres()) {
  console.error('[gates] Postgres de teste não ficou pronto.');
  cleanup();
  process.exit(1);
}

console.log('[gates] 4/4 testes');
run('npm', ['test'], {
  env: {
    ...process.env,
    NODE_ENV: 'test',
    DATABASE_URL: TEST_DB_URL,
    COOKIE_SECURE: 'false',
    PARTNER_API_KEY: 'catraca-partner-dev-key-2026',
    GATEWAY_FAST_MIN_MS: '50',
    GATEWAY_FAST_MAX_MS: '100',
    GATEWAY_SLOW_MIN_MS: '300',
    GATEWAY_SLOW_MAX_MS: '400',
    SESSION_TTL_HOURS: '1',
  },
});

cleanup();
console.log('\n[gates] todos os gates passaram.');
