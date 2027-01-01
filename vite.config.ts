import { fileURLToPath, URL } from 'node:url';
import { defineConfig, type Connect, type Plugin } from 'vite';
import imdbSuggestHandler from './api/imdb-suggest.ts';

function imdbSuggestProxyPlugin(): Plugin {
  const middleware: Connect.NextHandleFunction = (req, res, next) => {
    if (req.url && (req.url === '/api/imdb-suggest' || req.url.startsWith('/api/imdb-suggest?'))) {
      Promise.resolve(imdbSuggestHandler(req, res)).catch(next);
      return;
    }
    next();
  };

  return {
    name: 'imdb-suggest-proxy',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    }
  };
}

export default defineConfig({
  base: './',
  resolve: {
    alias: {
      '@carta': fileURLToPath(new URL('./packages/carta/src', import.meta.url))
    }
  },
  plugins: [imdbSuggestProxyPlugin()],
  server: {
    port: 5173
  }
});
