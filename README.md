# Layerloft

A local-first library for organizing your 3D printer models.

> Early development. The UI can browse your library (cards or list, with Present and Missing tabs) and start a scan. Watched folders are not editable from the UI yet, so add them through the API:
>
> ```sh
> curl -X POST http://127.0.0.1:3000/api/folders \
>   -H 'Content-Type: application/json' \
>   -d '{"path": "/absolute/path/to/your/models", "recursive": true}'
> ```
>
> Then press **Scan now** in the UI.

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

The server listens on `127.0.0.1` only by default. These environment variables change that:

| Variable             | Default     | Meaning                                               |
| -------------------- | ----------- | ----------------------------------------------------- |
| `LAYERLOFT_HOST`     | `127.0.0.1` | Address to listen on                                  |
| `LAYERLOFT_PORT`     | `3000`      | Port to listen on                                     |
| `LAYERLOFT_DATA_DIR` | `./data`    | Where Layerloft keeps its own data (library database) |

## How the library works

Layerloft keeps an index of your model files in a SQLite database inside its data folder. Your model files are only ever read, never changed, moved, or deleted.

- **Watched folders** are scanned for model files (`.stl`, `.3mf`, `.obj`, `.step`, `.stp` by default). Symbolic links are skipped.
- Each file is identified by a SHA-256 hash of its content. Files whose size and modification time did not change are not read again on later scans.
- **Moved files** are recognized by their hash, so a model keeps its identity (and later its tags and notes) when you reorganize your folders.
- **Missing files** are kept and marked `missing`, not deleted. If the same file shows up again, even at another path in a watched folder, the model is restored.

## API (early, will change)

| Endpoint                         | What it does                                                       |
| -------------------------------- | ------------------------------------------------------------------ |
| `GET /api/health`                | Is the server running                                              |
| `GET /api/folders`               | List the watched folders                                           |
| `POST /api/folders`              | Add a watched folder: `{ "path": "/abs/path", "recursive": true }` |
| `POST /api/scan`                 | Scan the watched folders and return a summary of what changed      |
| `GET /api/models?status=missing` | List models, optionally only `present` or `missing` ones           |

The API has no login yet. Keep the server on `127.0.0.1` (the default) until authentication is added.

## Project layout

- `shared/`: types and constants used by both the server and the web UI
- `server/`: the Fastify API server
- `web/`: the React UI, built with Vite

## License

Licensed under the [GNU Affero General Public License v3.0](LICENSE).
