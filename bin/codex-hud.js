#!/usr/bin/env node
import { renderHud } from "../src/render.js";

const args = new Set(process.argv.slice(2));
const mode = args.has("--tmux") ? "tmux" : args.has("--plain") ? "plain" : "ansi";
const preview = args.has("--preview");
const layout = args.has("--expanded") || process.env.CODEX_HUD_LAYOUT === "expanded" ? "expanded" : "compact";
const noColor = mode !== "tmux" && (args.has("--no-color") || process.env.NO_COLOR === "1");

try {
  const lines = renderHud({
    cwd: process.cwd(),
    home: process.env.HOME,
    mode: noColor ? "plain" : mode,
    maxWidth: Number(process.env.CODEX_HUD_WIDTH || 120),
    layout,
    preview,
  });

  process.stdout.write(lines.join(preview || layout === "expanded" ? "\n" : "  "));
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  process.stdout.write(mode === "tmux" ? `#[fg=red]Codex HUD: ${message}` : `Codex HUD: ${message}`);
}
