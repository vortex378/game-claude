import { buildApp } from './app';

const port = Number(process.env.PORT ?? 8787);
const host = process.env.HOST ?? '0.0.0.0';
const origins = process.env.CORS_ORIGINS;

const { app } = await buildApp({
  dbPath: process.env.DB_PATH ?? 'data/getaway.db',
  corsOrigins: !origins || origins === '*' ? '*' : origins.split(',').map((s) => s.trim()),
  logger: true,
});

for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => void app.close().then(() => process.exit(0)));
await app.listen({ port, host });
