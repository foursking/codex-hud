#!/usr/bin/env node
import { renderHud } from "../src/render.js";

const intervalMs = Number(process.env.CODEX_HUD_INTERVAL_MS || 2000);

function draw() {
  const lines = renderHud({
    cwd: process.cwd(),
    home: process.env.HOME,
    mode: process.env.NO_COLOR === "1" ? "plain" : "ansi",
    layout: "expanded",
    maxWidth: Number(process.env.CODEX_HUD_WIDTH || process.stdout.columns || 120),
  });
  process.stdout.write("\x1b[2J\x1b[H");
  process.stdout.write(lines.join("\n"));
}

draw();
setInterval(draw, intervalMs);
