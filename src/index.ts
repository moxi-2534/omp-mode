import type { AgentToolResult, ExtensionAPI, ExtensionCommandContext, ExtensionContext, Settings } from "@oh-my-pi/pi-coding-agent";
import { setTimeout as delay } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import { getActiveSkills, getAgentDir, loadSkills } from "@oh-my-pi/pi-coding-agent";
import { clearCache } from "@oh-my-pi/pi-coding-agent/capability/fs";
import { findScopedSettings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { lookup } from "@oh-my-pi/pi-coding-agent/config/registry";
import { cfgMcpAllowedServers, cfgMcpEnableProjectConfig } from "@oh-my-pi/pi-coding-agent/mcp/settings";
import { MCPManager, validateServerConfig, validateServerName, type MCPDiscoverOptions, type MCPManagerApi, type MCPServerConfig } from "@oh-my-pi/pi-coding-agent/mcp";
import { resolveMCPTransformContext } from "@oh-my-pi/pi-coding-agent/mcp/transforms";
import { ModeActivation } from "./activation.js";
import { MODE_HELP } from "./help.js";
import { createModeAfterConfirmation } from "./mode-creation.js";
import { listModes, parseModeMcp, type NewMode } from "./modes.js";
import { managedServerName } from "./project-mcp.js";

interface ReloadableMCPManager extends MCPManagerApi {
  disconnectAll(): Promise<void>;
  discoverAndConnect(options?: MCPDiscoverOptions): Promise<{ errors: Map<string, string> }>;
}

interface ModeToolParams {
  action: "list" | "current" | "switch" | "create" | "help";
  name?: string;
  instructions?: string;
  model?: string;
  mcp_json?: string;
  skills?: Array<{ name: string; content: string }>;
}

function toolResult(text: string): AgentToolResult {
  return { content: [{ type: "text", text }] };
}

function modeListText(agentDir: string, current: string): string {
  const names = ["default", ...listModes(agentDir)];
  return `Current mode: ${current}\nAvailable modes:\n${names.map((name) => `- ${name}${name === current ? " (current)" : ""}`).join("\n")}`;
}

function currentSettings(): Settings {
  const settings = findScopedSettings();
  if (!settings) throw new Error("OMP session settings are unavailable in this context.");
  return settings;
}

function validateModeMcp(mode: string, servers: Record<string, Record<string, unknown>>): string[] {
  const settings = currentSettings();
  const projectMcpEnabled = cfgMcpEnableProjectConfig.get(settings);
  const allowed = cfgMcpAllowedServers.get(settings);
  const generatedNames: string[] = [];
  if (!projectMcpEnabled && Object.keys(servers).length > 0) {
    throw new Error("Project MCP configuration is disabled by OMP (mcp.enableProjectConfig).");
  }
  for (const [serverName, rawConfig] of Object.entries(servers)) {
    const sourceNameError = validateServerName(serverName);
    if (sourceNameError) throw new Error(`Invalid MCP server name "${serverName}": ${sourceNameError}`);
    const generatedName = managedServerName(mode, serverName);
    const generatedNameError = validateServerName(generatedName);
    if (generatedNameError) throw new Error(`Invalid mode MCP server name "${generatedName}": ${generatedNameError}`);
    const errors = validateServerConfig(generatedName, rawConfig as unknown as MCPServerConfig);
    if (errors.length > 0) throw new Error(`Invalid MCP server "${serverName}": ${errors.join("; ")}`);
    if (allowed.length > 0 && !allowed.includes(generatedName)) {
      throw new Error(`OMP mcp.allowedServers does not allow "${generatedName}". Add that generated name before switching to this mode.`);
    }
    generatedNames.push(generatedName);
  }
  return generatedNames;
}

function refreshProjectMcp(pi: ExtensionAPI, requiredServers: readonly string[]): Promise<void> {
  const manager = MCPManager.instance();
  if (!manager) throw new Error("OMP has no active MCP manager in this session.");
  const candidate = manager as ReloadableMCPManager;
  if (typeof candidate.disconnectAll !== "function" || typeof candidate.discoverAndConnect !== "function") {
    throw new Error("This OMP MCP manager does not expose live rediscovery; no mode MCP changes were kept.");
  }
  const settings = currentSettings();
  const allowedServers = cfgMcpAllowedServers.get(settings);
  const evalActive = pi.getActiveTools().includes("eval");
  const browserEnabled = lookup("browser.enabled")?.get(settings) === true;
  const builtinTransforms = resolveMCPTransformContext(settings, { evalActive });
  const options: MCPDiscoverOptions = {
    enableProjectConfig: cfgMcpEnableProjectConfig.get(settings),
    filterExa: true,
    filterBrowser: evalActive && browserEnabled,
    ...(builtinTransforms ? { builtinTransforms } : {}),
    allowedServers,
  };
  return (async () => {
    await candidate.disconnectAll();
    clearCache();
    const result = await candidate.discoverAndConnect(options);
    const failed = requiredServers.filter((name) => result.errors.has(name));
    if (failed.length > 0) {
      throw new Error(`OMP could not load mode MCP server(s): ${failed.map((name) => `${name}: ${result.errors.get(name)}`).join("; ")}`);
    }
  })();
}

export default function ompModeExtension(pi: ExtensionAPI): void {
  const agentDir = getAgentDir();
  pi.registerFlag("agentmode", { type: "string", description: "Start this session in an OMP role mode" });
  let currentCwd = process.cwd();
  let activeContext: ExtensionContext | undefined;
  const skillSettings = ["skills.enablePiUser", "skills.enableAgentsUser", "skills.customDirectories", "skills.ignoredSkills"].map((id) => {
    const setting = lookup(id);
    if (!setting) throw new Error(`OMP setting ${id} is unavailable.`);
    return setting;
  });
  const baseline = new Map<string, unknown>();
  let ignoredSkills: string[] = [];
  const activation = new ModeActivation({
    agentDir,
    get cwd() { return currentCwd; },
    explicitModel: process.argv.slice(2, process.argv.indexOf("--") === -1 ? undefined : process.argv.indexOf("--"))
      .some(arg => arg === "--model" || arg.startsWith("--model=")),
    currentModel: () => activeContext?.models.current(),
    resolveModel: (selector) => activeContext?.models.resolve(selector),
    setModel: (model) => pi.setModel(model),
    async setModeSkills(mode) {
      const settings = currentSettings();
      const overrides = new Map<string, unknown>();
      if (mode) {
        const project = settings.getProjectSettings().skills as { customDirectories?: string[] } | undefined;
        const customDirectories = [...(project?.customDirectories ?? [])];
        if (mode.skillsDirectory) customDirectories.push(mode.skillsDirectory);
        if (mode.sharedSkillsDirectory) customDirectories.push(mode.sharedSkillsDirectory);
        overrides.set("skills.customDirectories", customDirectories);
        overrides.set("skills.enablePiUser", false);
        overrides.set("skills.enableAgentsUser", false);
        // Managed and plugin skills bypass OMP's two user-source switches.
        const { skills } = await loadSkills({ cwd: currentCwd, customDirectories, enablePiUser: false, enableAgentsUser: false });
        const globalNames = skills.filter(skill => skill.source !== "custom:user" && skill._source?.level === "user")
          .map(skill => skill.name.replace(/[\\*?{}[\]!]/g, "\\$&"));
        overrides.set("skills.ignoredSkills", [...ignoredSkills, ...globalNames]);
      }
      const previous = getActiveSkills();
      let changed = false;
      for (const setting of skillSettings) {
        const before = setting.get(settings);
        const value = overrides.get(setting.id) ?? baseline.get(setting.id);
        if (value === undefined) setting.clearOverride(settings);
        else setting.override(settings, value);
        if (!isDeepStrictEqual(before, setting.get(settings))) changed = true;
      }
      // OMP schedules rediscovery asynchronously. Do not let the first turn freeze the old skill list.
      if (!changed) return;
      const deadline = Date.now() + 5000;
      while (getActiveSkills() === previous) {
        if (Date.now() >= deadline) throw new Error("Timed out waiting for OMP to refresh skills.");
        await delay(10);
      }
    },
    validateMcp: validateModeMcp,
    refreshMcp: (requiredServers) => refreshProjectMcp(pi, requiredServers),
    emitModeReady(getters) {
      activeContext?.ui.setStatus("omp-mode", `Mode: ${getters.getCurrentMode()}`);
      pi.events.emit("mode_ready", getters);
    },
    emitModeChanged(mode, previous, getters) {
      activeContext?.ui.setStatus("omp-mode", `Mode: ${mode}`);
      pi.events.emit("mode_changed", { mode, previousMode: previous, ...getters });
    },
  });

  async function captureSession(ctx: ExtensionContext): Promise<void> {
    if (ctx.agent.kind !== "main") return;
    activeContext = ctx;
    currentCwd = ctx.cwd;
    const settings = currentSettings();
    baseline.clear();
    for (const setting of skillSettings) {
      if (setting.id === "skills.ignoredSkills") ignoredSkills = setting.get(settings) as string[];
      if (settings.hasRuntimeOverride(setting)) baseline.set(setting.id, setting.get(settings));
    }
    try {
      const requested = pi.getFlag("agentmode");
      await activation.start(typeof requested === "string" ? requested : undefined);
    } catch (error) {
      ctx.ui.notify(`Mode startup failed: ${messageOf(error)}. Using default for this session.`, "warning");
    }
  }

  function assertMain(ctx: ExtensionContext): void {
    if (ctx.agent.kind !== "main") throw new Error("omp-mode can only change the main session mode.");
  }

  async function createWithConfirmation(
    ctx: ExtensionContext,
    name: string,
    input: NewMode,
  ): Promise<string> {
    assertMain(ctx);
    if (!ctx.hasUI || ctx.toolContext?.hasUI === false) {
      throw new Error("Mode creation needs an interactive confirmation dialog. Run it in OMP's interactive UI.");
    }
    const servers = input.mcpJson?.trim() ? parseModeMcp(input.mcpJson, `modes/${name}/.mcp.json`) : {};
    validateModeMcp(name, servers);
    const created = await createModeAfterConfirmation(agentDir, name, input, {
      hasUI: ctx.hasUI && ctx.toolContext?.hasUI !== false,
      confirm: (title, message) => ctx.ui.confirm(title, `Existing modes are never overwritten.\n\n${message}`),
    });
    return created
      ? `Created mode "${name}" with ${created.length} file(s). Switch with /mode switch ${name}.`
      : `Mode "${name}" was not created; no files were written.`;
  }

  async function createFromCommand(nameArg: string, ctx: ExtensionCommandContext): Promise<void> {
    try {
      assertMain(ctx);
      const name = nameArg || await ctx.ui.input("Mode name:", "reviewer");
      if (!name) return;
      const instructions = await ctx.ui.editor(`AGENTS.md — ${name}`, `# ${name}\n\nDescribe the role and its working rules.\n`);
      if (instructions === undefined) return;
      const model = await ctx.ui.input("Default model selector (optional):", "provider/model or @slow");
      if (model === undefined) return;
      const modelSelector = model.trim();
      const input: NewMode = { instructions, ...(modelSelector ? { model: modelSelector } : {}) };
      const created = await createModeAfterConfirmation(agentDir, name, input, {
        hasUI: ctx.hasUI,
        confirm: (title, message) => ctx.ui.confirm(title, message),
      });
      if (!created) {
        ctx.ui.notify("Mode creation cancelled; no files were written.", "info");
        return;
      }
      ctx.ui.notify(`Created mode "${name}" (${created.length} file(s)).`, "info");
    } catch (error) {
      ctx.ui.notify(messageOf(error), "error");
    }
  }

  pi.on("session_start", async (_event, ctx) => {
    await captureSession(ctx);
  });

  pi.on("before_agent_start", async (event, ctx) => {
    if (ctx.agent.kind !== "main" || activation.current === "default") return;
    activeContext = ctx;
    currentCwd = ctx.cwd;
    const systemPrompt = activation.applyPrompt(event.systemPrompt);
    return systemPrompt === event.systemPrompt ? undefined : { systemPrompt };
  });

  pi.registerCommand("mode", {
    description: "List, create, switch, or get help for OMP modes",
    getArgumentCompletions: (prefix) => {
      const command = prefix.match(/^switch\s+/)?.[0] ?? "";
      const values = command ? ["default", ...listModes(agentDir)] : ["list", "create", "help", "switch"];
      return values.filter((name) => name.startsWith(prefix.slice(command.length)))
        .map((name) => ({ value: command + name, label: name }));
    },
    handler: async (args, ctx) => {
      try {
        assertMain(ctx);
        activeContext = ctx;
        currentCwd = ctx.cwd;
        const [action, ...rest] = args.trim().split(/\s+/).filter(Boolean);
        if (!action || action === "list") {
          ctx.ui.notify(modeListText(agentDir, activation.current), "info");
          return;
        }
        if (action === "help") {
          ctx.ui.notify(MODE_HELP, "info");
          return;
        }
        if (action === "create") {
          if (rest.length > 1) throw new Error("Usage: /mode create <name>");
          await createFromCommand(rest[0] ?? "", ctx);
          return;
        }
        const [name] = rest;
        if (action !== "switch" || !name || rest.length !== 1) {
          throw new Error("Usage: /mode [list|create <name>|help|switch <name>]");
        }
        await activation.switchTo(name);
        ctx.ui.notify(`Switched to mode "${name}".`, "info");
      } catch (error) {
        ctx.ui.notify(messageOf(error), "error");
      }
    },
  });

  const z = pi.zod;
  pi.registerTool({
    name: "omp_mode",
    label: "OMP Mode",
    description: "List, inspect, switch, or create OMP modes. Before create, ask the user for requirements, show the complete proposed files, and wait for explicit confirmation; creation also opens a final confirmation dialog.",
    parameters: z.object({
      action: z.enum(["list", "current", "switch", "create", "help"]),
      name: z.string().optional(),
      instructions: z.string().optional(),
      model: z.string().optional(),
      mcp_json: z.string().optional(),
      skills: z.array(z.object({ name: z.string(), content: z.string() })).optional(),
    }),
    approval: "write",
    loadMode: "discoverable",
    async execute(_id, params, _signal, _onUpdate, ctx) {
      try {
        assertMain(ctx);
        activeContext = ctx;
        currentCwd = ctx.cwd;
        const input = params as ModeToolParams;
        switch (input.action) {
          case "help": return toolResult(MODE_HELP);
          case "list": return toolResult(modeListText(agentDir, activation.current));
          case "current": return toolResult(`Current mode: ${activation.current}`);
          case "switch": {
            if (!input.name) throw new Error("Provide a mode name to switch to.");
            await activation.switchTo(input.name);
            return toolResult(`Switched to mode "${input.name}".`);
          }
          case "create": {
            if (!input.name) throw new Error("Provide the proposed mode name.");
            if (!input.instructions) throw new Error("Provide AGENTS.md instructions for the mode.");
            const creation: NewMode = {
              instructions: input.instructions,
              ...(input.model ? { model: input.model } : {}),
              ...(input.mcp_json ? { mcpJson: input.mcp_json } : {}),
              ...(input.skills ? { skills: input.skills } : {}),
            };
            return toolResult(await createWithConfirmation(ctx, input.name, creation));
          }
        }
      } catch (error) {
        return toolResult(`Mode operation failed: ${messageOf(error)}`);
      }
    },
  });
}


function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
