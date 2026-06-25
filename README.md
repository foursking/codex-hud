# Codex CLI HUD

A lightweight terminal HUD for Codex CLI, inspired by `claude-hud` but intentionally simpler and safer.

It does not patch Codex, replace your `codex` binary, or read authentication tokens. The HUD reads derived local session logs from `~/.codex/sessions`, git metadata from the current repository, and your public Codex config model setting when present.

## Preview

Compact:

```text
[g5.3c] my-project git:(main*) tool:exec_command
Context ███░░░░░░░ 32% │ Usage ░░░░░░░░░░ 3% (4h 12m / 5h) | ░░░░░░░░░░ 1% (7d / 7d)
```

Expanded:

```text
[g5.3c] my-project git:(main*) | 019efcab-5141-7e50
◷ 49m
Context █████░░░░░ 49%
1 AGENTS.md | 32 skills | 3 MCPs
✓ Edit ×7 | ✓ Bash ×34 | ✓ Read ×1
✓ Agents: idle
✓ Todos unavailable
▸▸ auto mode on (shift+tab to cycle)
```

## Use With Codex CLI

From this folder:

```bash
./bin/codex-hud
```

The wrapper starts a tmux session named `codex-hud`, runs `codex` in the main pane, and renders the HUD in tmux's status line.

For a Claude HUD-like multi-line pane below Codex:

```bash
./bin/codex-hud --expanded
```

## Plugin Install

This repo also exposes a Codex plugin marketplace. For local development from the repo root:

```bash
codex plugin marketplace add .
codex plugin add codex-hud@codex-hud
```

After publishing to GitHub, users can install from your repo slug:

```bash
codex plugin marketplace add foursking/codex-cli-hud
codex plugin add codex-hud@codex-hud
```

After installing, start a new Codex thread so the `codex-hud` skill is loaded. The plugin includes the same local HUD scripts under `plugins/codex-hud/scripts/`.

To install a global launcher from the installed plugin directory:

```bash
./scripts/install-bin.sh
codex-hud --expanded
```

From this source repo, you can also run:

```bash
./scripts/install-bin.sh
codex-hud --expanded
```

You can preview the HUD without starting Codex:

```bash
./bin/codex-hud --preview
./bin/codex-hud --preview --expanded
```

## Configuration

Environment variables:

```bash
CODEX_HUD_SESSION=my-codex ./bin/codex-hud-tmux
CODEX_HUD_CODEX_CMD="codex --model gpt-5.3-codex" ./bin/codex-hud-tmux
CODEX_HUD_LAYOUT=expanded CODEX_HUD_HEIGHT=8 ./bin/codex-hud-tmux
CODEX_HUD_WIDTH=100 node bin/codex-hud.js --plain
NO_COLOR=1 node bin/codex-hud.js --preview
```

You can also put HUD defaults in Codex config:

```toml
[codex_hud]
layout = "expanded"
height = "8"
session = "codex-hud"
codex_cmd = "codex"
interval_ms = "2000"
# Optional override. Leave unset to read the model from Codex session logs.
# model_label = "gpt-5.5 default"
```

`~/.codex/config.toml` applies globally. A project-local `.codex/config.toml` can override it. Environment variables still win.

This config controls the HUD launcher. Codex itself does not currently auto-run plugin UI scripts from `config.toml`, so `codex` is still routed through the shell wrapper installed by `scripts/install-bin.sh` / the `codex()` shell function.

## Supported HUD Fields

- Model badge, project name, git branch, and dirty marker.
- Session slug and elapsed session time.
- Context bar from Codex rollout token-count events.
- 5-hour and 7-day usage bars in compact mode.
- Local config counts: `AGENTS.md`, skills, and MCP servers.
- Tool activity counts grouped as Edit, Bash, Read, Write, Search, and MCP.
- Best-effort agent and todo lines when matching events appear in the rollout log.
- Auto-mode hint line for visual parity with Claude HUD-style layouts.

## Design Notes

`anhannin/codex-hud` patches Codex to add a custom `status_line_command`, then compiles and installs a patched Codex binary. That is powerful, but it is also heavier and easier to break when Codex updates.

This project uses tmux as the integration layer instead:

- Codex stays official and unmodified.
- HUD updates every 2 seconds through tmux `status-right`.
- No network requests.
- No credential scraping.
- No npm dependencies.

## Current Limits

- Context and usage are best-effort values parsed from Codex rollout JSONL.
- Tool activity is inferred from recent function-call records.
- If Codex changes the session log schema, the HUD may hide affected fields instead of failing.
