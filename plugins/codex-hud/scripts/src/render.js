import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const COLORS = {
  ansi: {
    reset: "\x1b[0m",
    dim: "\x1b[2m",
    red: "\x1b[31m",
    green: "\x1b[32m",
    yellow: "\x1b[33m",
    blue: "\x1b[34m",
    magenta: "\x1b[35m",
    cyan: "\x1b[36m",
  },
  tmux: {
    reset: "#[default]",
    dim: "#[fg=colour245]",
    red: "#[fg=red]",
    green: "#[fg=green]",
    yellow: "#[fg=yellow]",
    blue: "#[fg=brightblue]",
    magenta: "#[fg=magenta]",
    cyan: "#[fg=cyan]",
  },
};

export function renderHud(options = {}) {
  const cwd = options.cwd || process.cwd();
  const home = options.home || os.homedir();
  const mode = options.mode || "ansi";
  const color = colorizer(mode);
  const session = readLatestCodexSession(home);
  const git = readGit(cwd);
  const config = readConfigCounts(cwd, home);
  const project = path.basename(cwd);
  const model = process.env.CODEX_HUD_MODEL_LABEL || modelLabel(session.model || readConfiguredModel(home) || "codex");
  const context = session.contextPercent == null ? null : Math.round(session.contextPercent);
  const primary = session.rateLimits?.primary;
  const secondary = session.rateLimits?.secondary;
  const activity = session.lastTool ? `tool:${session.lastTool}` : session.lastAssistantAgo ? `last:${session.lastAssistantAgo}` : "ready";
  const duration = session.firstTimestamp ? elapsedSince(session.firstTimestamp) : "--";
  const sessionName = session.sessionName || "session";

  const branch = git.branch ? ` git:(${git.branch}${git.dirty ? "*" : ""})` : "";
  const line1 = [
    color("cyan", `[${model}]`),
    color("yellow", project),
    branch ? color("magenta", branch.trim()) : "",
    color("dim", `| ${sessionName}`),
  ]
    .filter(Boolean)
    .join(" ");

  const contextPart =
    context == null
      ? color("dim", "Context --")
      : `${color("dim", "Context ")}${bar(context, mode)} ${levelColor(context, color)}${context}%${color("reset", "")}`;

  const usagePart = primary
    ? `${color("dim", "Usage ")}${bar(primary.usedPercent, mode)} ${levelColor(primary.usedPercent, color)}${primary.usedPercent}%${color("reset", "")} ${color("dim", `(${timeUntil(primary.resetsAt)} / 5h)`)}`
    : color("dim", "Usage --");

  const weeklyPart = secondary
    ? ` | ${bar(secondary.usedPercent, mode)} ${levelColor(secondary.usedPercent, color)}${secondary.usedPercent}%${color("reset", "")} ${color("dim", `(${timeUntil(secondary.resetsAt)} / 7d)`)}`
    : "";

  if (options.layout === "expanded") {
    const limitLine = renderLimitLine(primary, secondary, mode, color);
    return [
      line1,
      `${color("dim", "◷")} ${color("dim", duration)}`,
      context == null
        ? color("dim", "Context --")
        : `${color("dim", "Context ")}${bar(context, mode)} ${levelColor(context, color)}${context}%${color("reset", "")}`,
      limitLine,
      color("dim", `${config.agentFiles} AGENTS.md | ${config.skills} skills | ${config.mcps} MCPs`),
      renderToolsLine(session.toolCounts, color),
      renderAgentLine(session.agent, color),
      renderTodoLine(session.todo, color),
      `${color("yellow", "▸▸ auto mode")} ${color("green", "on")} ${color("dim", "(shift+tab to cycle)")}`,
    ].map((line) => truncateDisplay(line, options.maxWidth || 120, mode));
  }

  if (options.preview) {
    return [line1, `${contextPart} │ ${usagePart}${weeklyPart}`, color("dim", `source: ${session.file ? compactHome(session.file, home) : "no session found"}`)];
  }

  return [line1, `${contextPart} │ ${usagePart}${weeklyPart}`].map((line) =>
    truncateDisplay(line, options.maxWidth || 120, mode),
  );
}

function colorizer(mode) {
  return (name, text = "") => {
    if (mode === "plain") return text;
    const palette = COLORS[mode] || COLORS.ansi;
    return `${palette[name] || ""}${text}${palette.reset || ""}`;
  };
}

function levelColor(percent, color) {
  if (percent >= 90) return color("red");
  if (percent >= 70) return color("yellow");
  return color("green");
}

function bar(percent, mode) {
  const width = 10;
  const filled = Math.max(0, Math.min(width, Math.round((Number(percent) / 100) * width)));
  const raw = "█".repeat(filled) + "░".repeat(width - filled);
  if (mode === "plain") return raw;
  if (mode === "tmux") return `#[fg=green]${raw}#[default]`;
  return `\x1b[32m${raw}\x1b[0m`;
}

function readLatestCodexSession(home) {
  const sessionsDir = path.join(home, ".codex", "sessions");
  const file = latestFile(sessionsDir, /^rollout-.*\.jsonl$/);
  if (!file) return {};

  const text = tailText(file, 512 * 1024);
  const lines = text.trim().split(/\n/).filter(Boolean);
  let model = null;
  let rateLimits = null;
  let contextPercent = null;
  let lastTool = null;
  let lastAssistantAt = null;
  let firstTimestamp = null;
  let sessionName = null;
  const toolCounts = new Map();
  let todo = null;
  let agent = null;

  for (const line of lines) {
    let record;
    try {
      record = JSON.parse(line);
    } catch {
      continue;
    }
    if (!firstTimestamp && record.timestamp) firstTimestamp = record.timestamp;
    if (record.type === "turn_context" && typeof record.payload?.model === "string") {
      model = record.payload.model;
    }
    const foundModel = findStringKey(record, "model");
    if (foundModel) model = foundModel;
    const payload = record.payload || {};
    if (record.type === "event_msg" && payload.rate_limits) {
      rateLimits = normalizeRateLimits(payload.rate_limits);
    }
    const usage = payload.info?.last_token_usage || payload.info?.total_token_usage;
    const window = payload.info?.model_context_window;
    if (usage && window) {
      const used = Number(usage.input_tokens || 0) + Number(usage.output_tokens || 0);
      contextPercent = Math.max(0, Math.min(100, (used / Number(window)) * 100));
    }
    if (payload.type === "function_call" && payload.name) {
      const name = String(payload.name);
      const category = toolCategory(name);
      increment(toolCounts, category);
      lastTool = name.replace(/^mcp__/, "").slice(0, 28);
      const parsedPlan = parsePlanFromArguments(payload.arguments);
      if (parsedPlan) todo = parsedPlan;
      const parsedAgent = parseAgentFromCall(name, payload.arguments, record.timestamp);
      if (parsedAgent) agent = parsedAgent;
    }
    if (payload.type === "custom_tool_call" && payload.name) {
      const name = String(payload.name);
      increment(toolCounts, toolCategory(name));
      lastTool = name.replace(/^mcp__/, "").slice(0, 28);
    }
    if (payload.type === "message" && payload.role === "assistant" && record.timestamp) {
      lastAssistantAt = record.timestamp;
    }
  }
  if (file) sessionName = sessionSlug(file);

  return {
    file,
    model,
    rateLimits,
    contextPercent,
    lastTool,
    firstTimestamp,
    sessionName,
    toolCounts,
    todo,
    agent,
    lastAssistantAgo: lastAssistantAt ? ago(lastAssistantAt) : null,
  };
}

function renderToolsLine(toolCounts, color) {
  const order = ["Edit", "Bash", "Read", "Write", "Search", "MCP"];
  const parts = order
    .map((name) => {
      const count = toolCounts?.get(name) || 0;
      return count > 0 ? `${color("green", "✓")} ${name} ×${count}` : null;
    })
    .filter(Boolean);
  return parts.length ? parts.join(` ${color("dim", "|")} `) : `${color("green", "✓")} Tools idle`;
}

function renderLimitLine(primary, secondary, mode, color) {
  const fiveHour = primary
    ? `${color("dim", "5h ")}${bar(primary.usedPercent, mode)} ${levelColor(primary.usedPercent, color)}${primary.usedPercent}%${color("reset", "")} ${color("dim", `reset ${timeUntil(primary.resetsAt)}`)}`
    : color("dim", "5h --");
  const weekly = secondary
    ? `${color("dim", "week ")}${bar(secondary.usedPercent, mode)} ${levelColor(secondary.usedPercent, color)}${secondary.usedPercent}%${color("reset", "")} ${color("dim", `reset ${timeUntil(secondary.resetsAt)}`)}`
    : color("dim", "week --");
  return `${fiveHour} ${color("dim", "|")} ${weekly}`;
}

function renderAgentLine(agent, color) {
  if (!agent) return `${color("green", "✓")} ${color("magenta", "Agents:")} idle`;
  const age = agent.timestamp ? ` (${elapsedSince(agent.timestamp)})` : "";
  return `${color("green", "✓")} ${color("magenta", `${agent.name}:`)} ${agent.summary}${color("dim", age)}`;
}

function renderTodoLine(todo, color) {
  if (!todo) return `${color("green", "✓")} Todos unavailable`;
  if (todo.inProgress) {
    return `${color("green", "✓")} ${todo.inProgress} ${color("dim", `(${todo.completed}/${todo.total})`)}`;
  }
  return `${color("green", "✓")} All todos complete ${color("dim", `(${todo.completed}/${todo.total})`)}`;
}

function toolCategory(name) {
  if (name.includes("apply_patch")) return "Edit";
  if (name.includes("exec_command") || name.includes("write_stdin")) return "Bash";
  if (name.includes("web") || name.includes("search") || name.includes("find")) return "Search";
  if (name.includes("mcp") || name.startsWith("mcp__")) return "MCP";
  if (name.includes("read") || name.includes("view") || name.includes("open")) return "Read";
  if (name.includes("write") || name.includes("create") || name.includes("update")) return "Write";
  return "Read";
}

function increment(map, key) {
  map.set(key, (map.get(key) || 0) + 1);
}

function parsePlanFromArguments(argumentsText) {
  if (!argumentsText || typeof argumentsText !== "string") return null;
  let parsed;
  try {
    parsed = JSON.parse(argumentsText);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed.plan)) return null;
  const total = parsed.plan.length;
  const completed = parsed.plan.filter((item) => item?.status === "completed").length;
  const inProgress = parsed.plan.find((item) => item?.status === "in_progress")?.step || null;
  return { total, completed, inProgress };
}

function parseAgentFromCall(name, argumentsText, timestamp) {
  if (!/agent|multi/i.test(name)) return null;
  let summary = name.replace(/^mcp__/, "");
  if (argumentsText && typeof argumentsText === "string") {
    try {
      const parsed = JSON.parse(argumentsText);
      summary = parsed.task || parsed.prompt || parsed.message || summary;
    } catch {
      // Keep the tool name as a safe fallback.
    }
  }
  return { name: "Agent", summary: String(summary).slice(0, 72), timestamp };
}

function readConfigCounts(cwd, home) {
  return {
    agentFiles: countNamedFiles(cwd, "AGENTS.md"),
    skills: countSkillDirs(cwd) + countSkillDirs(path.join(home, ".codex")),
    mcps: countMcpServers(path.join(home, ".codex", "config.toml")) + countMcpServers(path.join(cwd, ".codex", "config.toml")),
  };
}

function countNamedFiles(root, filename) {
  let count = 0;
  const stack = [root];
  while (stack.length) {
    const dir = stack.pop();
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.name === "node_modules" || entry.name === ".git" || entry.name === "reference") continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.name === filename) count += 1;
    }
  }
  return count;
}

function countSkillDirs(root) {
  const candidates = [path.join(root, ".agents", "skills"), path.join(root, "skills")];
  let count = 0;
  for (const dir of candidates) {
    if (!fs.existsSync(dir)) continue;
    try {
      count += fs
        .readdirSync(dir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(dir, entry.name, "SKILL.md"))).length;
    } catch {
      // Ignore unreadable skill directories.
    }
  }
  return count;
}

function countMcpServers(file) {
  if (!fs.existsSync(file)) return 0;
  const text = fs.readFileSync(file, "utf8");
  return [...text.matchAll(/^\s*\[mcp_servers\.[^\]]+\]/gm)].length;
}

function latestFile(root, pattern) {
  if (!fs.existsSync(root)) return null;
  let winner = null;
  let winnerTime = 0;
  const stack = [root];
  while (stack.length) {
    const dir = stack.pop();
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (pattern.test(entry.name)) {
        const mtime = fs.statSync(full).mtimeMs;
        if (mtime > winnerTime) {
          winner = full;
          winnerTime = mtime;
        }
      }
    }
  }
  return winner;
}

function tailText(file, bytes) {
  const stat = fs.statSync(file);
  const start = Math.max(0, stat.size - bytes);
  const fd = fs.openSync(file, "r");
  try {
    const buffer = Buffer.alloc(stat.size - start);
    fs.readSync(fd, buffer, 0, buffer.length, start);
    return buffer.toString("utf8");
  } finally {
    fs.closeSync(fd);
  }
}

function normalizeRateLimits(raw) {
  const normalize = (item) => {
    if (!item) return null;
    return {
      usedPercent: Math.round(Number(item.used_percent || 0)),
      resetsAt: Number(item.resets_at || 0),
    };
  };
  return {
    primary: normalize(raw.primary),
    secondary: normalize(raw.secondary),
  };
}

function readGit(cwd) {
  try {
    const branch = execFileSync("git", ["branch", "--show-current"], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    const dirty = execFileSync("git", ["status", "--porcelain"], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim().length > 0;
    return { branch, dirty };
  } catch {
    return {};
  }
}

function readConfiguredModel(home) {
  const file = path.join(home, ".codex", "config.toml");
  if (!fs.existsSync(file)) return null;
  const text = fs.readFileSync(file, "utf8");
  const match = text.match(/^\s*model\s*=\s*["']([^"']+)["']/m);
  return match?.[1] || null;
}

function findStringKey(value, key) {
  if (!value || typeof value !== "object") return null;
  if (typeof value[key] === "string") return value[key];
  for (const child of Object.values(value)) {
    const result = findStringKey(child, key);
    if (result) return result;
  }
  return null;
}

function modelLabel(model) {
  const value = String(model).trim();
  if (!value || value === "codex") return value;
  if (/\bdefault\b/i.test(value)) return value;
  return `${value} default`;
}

function timeUntil(epochSeconds) {
  if (!epochSeconds) return "--";
  const ms = epochSeconds * 1000 - Date.now();
  if (ms <= 0) return "now";
  const minutes = Math.round(ms / 60000);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours < 48) return rest ? `${hours}h ${rest}m` : `${hours}h`;
  return `${Math.round(hours / 24)}d`;
}

function ago(timestamp) {
  const ms = Date.now() - new Date(timestamp).getTime();
  if (!Number.isFinite(ms) || ms < 0) return "now";
  const minutes = Math.max(0, Math.round(ms / 60000));
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours}h ago` : `${Math.round(hours / 24)}d ago`;
}

function elapsedSince(timestamp) {
  const ms = Date.now() - new Date(timestamp).getTime();
  if (!Number.isFinite(ms) || ms < 0) return "now";
  const minutes = Math.max(0, Math.round(ms / 60000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours < 48) return rest ? `${hours}h ${rest}m` : `${hours}h`;
  return `${Math.round(hours / 24)}d`;
}

function sessionSlug(file) {
  const base = path.basename(file, ".jsonl");
  const match = base.match(/rollout-\d{4}-\d{2}-\d{2}T[\d-]+-([a-f0-9-]+)/i);
  return match ? match[1].slice(0, 18) : base.slice(0, 24);
}

function compactHome(file, home) {
  return file.startsWith(home) ? `~${file.slice(home.length)}` : file;
}

function truncateDisplay(text, maxWidth, mode) {
  const plain = text.replace(/\x1b\[[0-9;]*m/g, "").replace(/#\[[^\]]+\]/g, "");
  if (plain.length <= maxWidth) return text;
  const keep = Math.max(0, maxWidth - 1);
  if (mode === "plain") return `${plain.slice(0, keep)}…`;
  return `${text.slice(0, keep)}…`;
}
