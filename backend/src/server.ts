import { createApp } from './app';
import { env, validateProductionEnv } from './config/env';
import { closePool, query } from './db/pool';
import { startPolicyScheduler, stopPolicyScheduler } from './services/scheduler.service';

async function bootstrap() {
  validateProductionEnv();

  // Verify database connectivity on startup
  await query('SELECT 1');

  const app = createApp();
  const server = app.listen(env.port, () => {
    console.log(`Dapitan Dine API listening on port ${env.port} (${env.nodeEnv})`);
    startPolicyScheduler();
  });

  const shutdown = async (signal: string) => {
    console.log(`Received ${signal}. Shutting down gracefully...`);
    stopPolicyScheduler();
    server.close(async () => {
      await closePool();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
