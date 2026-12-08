import { APP_NAME, type HealthResponse } from '@layerloft/shared';
import Fastify, { type FastifyInstance } from 'fastify';

export function buildServer(options: { logger?: boolean } = {}): FastifyInstance {
  const app = Fastify({ logger: options.logger ?? false });

  app.get('/api/health', async (): Promise<HealthResponse> => {
    return { status: 'ok', name: APP_NAME };
  });

  return app;
}
