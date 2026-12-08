import { buildServer } from './app.js';
import { loadConfig } from './config.js';

const config = loadConfig();
const app = buildServer({ logger: true });

try {
  await app.listen({ host: config.host, port: config.port });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
