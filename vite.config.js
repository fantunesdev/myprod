import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const projectRoot = fileURLToPath(new URL('.', import.meta.url));

function allowLocalNetworkAccess() {
    return {
        name: 'allow-local-network-access',
        configureServer(server) {
            server.middlewares.use((_request, response, next) => {
                if (_request.method === 'OPTIONS') {
                    if (_request.headers['access-control-request-private-network'] === 'true') {
                        response.setHeader('Access-Control-Allow-Private-Network', 'true');
                    }
                    response.statusCode = 204;
                    response.end();
                    return;
                }
                next();
            });
        },
    };
}

export default defineConfig({
    base: '/static/myprod_timetrack_app/',
    plugins: [react(), allowLocalNetworkAccess()],
    server: {
        host: '127.0.0.1',
        port: 5173,
        strictPort: true,
        cors: {
            origin: /^https?:\/\/(localhost|127\.0\.0\.1):(8000|8001)$/,
            preflightContinue: true,
        },
    },
    build: {
        outDir: resolve(projectRoot, 'timetrack/static/myprod_timetrack_app'),
        emptyOutDir: true,
        rollupOptions: {
            input: resolve(projectRoot, 'timetrack/frontend/src/entry.jsx'),
            output: {
                entryFileNames: 'assets/timetrack.js',
                chunkFileNames: 'assets/[name].js',
                assetFileNames: 'assets/[name][extname]',
            },
        },
    },
});
