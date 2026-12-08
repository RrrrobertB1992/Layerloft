# Layerloft

A local-first library for organizing your 3D printer models.

> Early development. The app does not manage models yet.

## Goals

- Keep all models on your own machine. Nothing is uploaded anywhere.
- Browse, tag, search, and preview your model collection.
- Never modify or delete your original model files.
- Run as a small self-hosted server with a web UI, reachable from other devices on your network.

## Development

Requires Node.js 22.12 or newer.

```sh
npm ci
```

Run the server and the web UI in two terminals:

```sh
npm run dev:server   # API on http://127.0.0.1:3000
npm run dev:web      # UI on http://localhost:5173, forwards /api to the server
```

Checks (the same ones CI runs):

```sh
npm run format:check
npm run lint
npm run typecheck
npm test
npm run build
```

The server listens on `127.0.0.1` only by default. Set `LAYERLOFT_HOST` and `LAYERLOFT_PORT` to change that.

## Project layout

- `shared/`: types and constants used by both the server and the web UI
- `server/`: the Fastify API server
- `web/`: the React UI, built with Vite

## License

Licensed under the [GNU Affero General Public License v3.0](LICENSE).
