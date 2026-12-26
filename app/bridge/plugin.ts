import type { Plugin } from 'vite';
import { createService } from './service.ts';

/** The local service inside the dev server. The installed app runs main.ts instead. */
export function bridge(): Plugin {
  return {
    name: 'local-service',
    apply: 'serve',
    configureServer(server) {
      const service = createService();
      server.httpServer?.once('close', () => service.close());
      server.middlewares.use('/app', (request, response) => void service.handle(request, response));
    },
  };
}
