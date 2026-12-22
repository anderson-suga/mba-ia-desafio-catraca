import { buildApp } from './app.js';
import { pool } from './db/pool.js';
import { runMigrations } from './db/migrate.js';
import { seedUsers } from './scripts/seed.js';
import { startPaymentWorker } from './modules/gateway/worker.js';
import { config } from './config.js';

async function main(): Promise<void> {
  await runMigrations(pool);
  await seedUsers(pool);

  const app = await buildApp();
  const workerStop = startPaymentWorker();

  const shutdown = async (signal: string) => {
    app.log?.info?.(`received ${signal}, shutting down`);
    workerStop();
    const timer = setTimeout(() => {
      process.exit(1);
    }, 1500);
    timer.unref();
    try {
      await app.close();
      await pool.end();
    } catch {
      // ignore
    }
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  await app.listen({ port: config.PORT, host: '0.0.0.0' });
  // eslint-disable-next-line no-console
  console.log(`catraca api listening on :${config.PORT}`);
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err);
  process.exit(1);
});
