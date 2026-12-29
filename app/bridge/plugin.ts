import type { Plugin } from 'vite';
import { createService } from './service.ts';

/** The local service inside the dev server. The installed app runs main.ts instead. */
export function bridge(): Plugin {
  return {
    name: 'local-service',
    apply: 'serve',
    configureServer(server) {
      const service = createService({ window: true });
      server.httpServer?.once('close', () => service.close());
      // The dev server has a connection of its own for changes to the code.
      server.httpServer?.on('upgrade', (request, socket, head) => {
        if (!request.url?.startsWith('/app/')) return;
        request.url = request.url.slice('/app'.length);
        service.upgrade(request, socket, head);
      });
      server.middlewares.use('/app', (request, response) => void service.handle(request, response));
    },
  };
}
