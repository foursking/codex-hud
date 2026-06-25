---
name: codex-hud
description: Use when the user wants a Claude HUD-style terminal dashboard for Codex CLI, asks to start or configure Codex HUD, or wants compact/expanded tmux status around Codex CLI.
---

# Codex HUD

Codex HUD is a local terminal dashboard for Codex CLI. It does not patch Codex, replace the `codex` binary, make network requests, or read authentication tokens.

## What It Shows

- Model badge, project name, git branch, and dirty marker.
- Session slug and elapsed session time.
- Context bar from Codex rollout token-count events.
- 5-hour and 7-day usage bars in compact mode.
- Local config counts: `AGENTS.md`, skills, and MCP servers.
- Tool activity grouped as Edit, Bash, Read, Write, Search, and MCP.
- Best-effort agent and todo lines when matching events appear in rollout logs.

## Commands

From the plugin root:

```bash
./scripts/bin/codex-hud --expanded
```

Install a `codex-hud` launcher:

```bash
./scripts/install-bin.sh
codex-hud --expanded
```

Preview only:

```bash
./scripts/bin/codex-hud --preview --expanded --plain
```

## Notes

- Compact mode uses tmux `status-right`.
- Expanded mode opens a small read-only tmux pane below Codex.
- `CODEX_HUD_CODEX_CMD` can override the command used to launch Codex.
- `CODEX_HUD_HEIGHT` controls the expanded pane height.
- HUD defaults can be stored in `~/.codex/config.toml` or project `.codex/config.toml`:

```toml
[codex_hud]
layout = "expanded"
height = "8"
session = "codex-hud"
codex_cmd = "codex"
interval_ms = "2000"
```

Environment variables override TOML values. Codex itself does not auto-run plugin UI scripts from `config.toml`; the shell launcher still starts the HUD.
