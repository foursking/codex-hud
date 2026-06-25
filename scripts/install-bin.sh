#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET_DIR="${CODEX_HUD_BIN_DIR:-$HOME/.local/bin}"
TARGET="$TARGET_DIR/codex-hud"

mkdir -p "$TARGET_DIR"

cat > "$TARGET" <<EOF
#!/usr/bin/env bash
set -euo pipefail
exec "$ROOT_DIR/bin/codex-hud" "\$@"
EOF

chmod +x "$TARGET"

echo "Installed codex-hud -> $TARGET"
echo "Run: codex-hud --expanded"
