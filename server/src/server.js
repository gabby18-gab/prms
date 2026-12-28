import { createApp } from './app.js';
import { env } from './config/env.js';
import { prisma } from './lib/prisma.js';

const app = createApp();

async function start() {
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch (error) {
    console.error('Could not connect to PostgreSQL. Check DATABASE_URL and that the database server is running.');
    console.error(error.message);
    process.exit(1);
  }

  const server = app.listen(env.port, () => {
    console.log(`PRMS API listening on http://localhost:${env.port} (${env.nodeEnv})`);
    console.log(`Default provider mode for new devices: ${env.defaultDeviceProvider}`);
  });

  const shutdown = async (signal) => {
    console.log(`\n${signal} received — shutting down gracefully...`);
    server.close(async () => {
      await prisma.$disconnect().catch(() => {});
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

start();
