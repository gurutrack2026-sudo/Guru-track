import { env, validateRequiredEnv } from './config/env.js';
import { connectDB } from './config/db.js';
import { createApp } from './app.js';
import { bootstrapSuperAdmin } from './utils/bootstrap.js';

async function start() {
  validateRequiredEnv();
  await connectDB();
  await bootstrapSuperAdmin();

  const app = createApp();
  app.listen(env.port, '0.0.0.0', () => {
    console.log(
      `Identicard API listening on http://0.0.0.0:${env.port} (env: ${env.nodeEnv})`
    );
  });
}

start().catch((err) => {
  console.error('Failed to start Identicard API:', err);
  process.exit(1);
});
