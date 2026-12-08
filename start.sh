#!/usr/bin/env sh
# Starts Layerloft with one command: ./start.sh
# Installs what is missing, builds the app, and runs the server.
set -e
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "Layerloft needs Node.js 22.12 or newer. Install it from https://nodejs.org and try again." >&2
  exit 1
fi

if ! node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 12) ? 0 : 1)'; then
  echo "Layerloft needs Node.js 22.12 or newer. You have $(node --version)." >&2
  exit 1
fi

# Install on the first run, and again whenever the dependency list has changed
# since the last install (for example after switching to a newer version).
if [ ! -d node_modules ] || [ package-lock.json -nt node_modules/.package-lock.json ]; then
  echo "Installing dependencies..."
  npm ci
fi

echo "Building Layerloft..."
echo "Open http://127.0.0.1:${LAYERLOFT_PORT:-3000} once the server says it is listening. Press Ctrl+C to stop."
exec npm start
