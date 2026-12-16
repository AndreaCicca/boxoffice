import { defineConfig } from 'vite';
import imdbSuggestHandler from './api/imdb-suggest.js';

function imdbSuggestProxyPlugin() {
  const middleware = (req, res, next) => {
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
  plugins: [imdbSuggestProxyPlugin()],
  server: {
    port: 5173
  }
});
