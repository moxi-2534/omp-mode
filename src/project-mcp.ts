import * as fs from "node:fs";
import * as path from "node:path";
import { isRecord } from "./guards.js";
import { atomicWrite } from "./modes.js";

const MANAGED_PREFIX = "omp-mode.";

interface ProjectModeState {
  entries: Record<string, Record<string, unknown>>;
  createdProjectFile: boolean;
}

interface ModeState {
  projects: Record<string, ProjectModeState>;
}

export interface ProjectMcpChange {
  projectFile: string;
  changed: boolean;
  rollback(): void;
}

export interface ProjectMcpInput {
  agentDir: string;
  cwd: string;
  mode: string;
  servers: Record<string, Record<string, unknown>>;
}

export function managedServerName(mode: string, server: string): string {
  const name = `${MANAGED_PREFIX}${mode}.${server}`;
  if (name.length > 100) throw new Error(`Mode MCP server name exceeds OMP's 100-character limit: ${name}`);
  return name;
}

export function applyProjectMcpChange(input: ProjectMcpInput): ProjectMcpChange {
  const projectFile = path.join(input.cwd, ".mcp.json");
  const stateFile = path.join(input.agentDir, "modes", ".mcp-state.json");
  const projectKey = path.resolve(input.cwd);
  const previousProjectText = readOptional(projectFile);
  const previousStateText = readOptional(stateFile);
  const state = parseState(previousStateText, stateFile);
  const previous = state.projects[projectKey] ?? { entries: {}, createdProjectFile: false };
  if (Object.keys(previous.entries).length === 0 && Object.keys(input.servers).length === 0) {
    return { projectFile, changed: false, rollback() {} };
  }
  const project = parseProjectConfig(previousProjectText, projectFile);
  const mcpServers = project.mcpServers as Record<string, unknown>;

  for (const [name, previousValue] of Object.entries(previous.entries)) {
    if (!Object.hasOwn(mcpServers, name) || !deepEqual(mcpServers[name], previousValue)) {
      throw new Error(`Managed MCP server "${name}" was changed outside omp-mode. Restore it or remove its ownership record before switching.`);
    }
    delete mcpServers[name];
  }

  const nextEntries: Record<string, Record<string, unknown>> = {};
  for (const [serverName, config] of Object.entries(input.servers)) {
    const name = managedServerName(input.mode, serverName);
    if (Object.hasOwn(mcpServers, name)) {
      throw new Error(`Project MCP server "${name}" already exists and is not owned by omp-mode.`);
    }
    mcpServers[name] = config;
    nextEntries[name] = config;
  }

  const createdProjectFile = previous.createdProjectFile || previousProjectText === null;
  const projectHasOnlyManagedEmptyState = Object.keys(mcpServers).length === 0 &&
    Object.keys(project).every((key) => key === "mcpServers");
  const removeProjectFile = Object.keys(nextEntries).length === 0 && createdProjectFile && projectHasOnlyManagedEmptyState;
  const nextState: ModeState = { projects: { ...state.projects } };
  if (Object.keys(nextEntries).length === 0) delete nextState.projects[projectKey];
  else nextState.projects[projectKey] = { entries: nextEntries, createdProjectFile };

  const nextProjectText = removeProjectFile ? null : `${JSON.stringify(project, null, 2)}\n`;
  const nextStateText = Object.keys(nextState.projects).length === 0 ? null : `${JSON.stringify(nextState, null, 2)}\n`;
  const changed = nextProjectText !== previousProjectText || nextStateText !== previousStateText;
  if (!changed) return { projectFile, changed: false, rollback() {} };

  try {
    writeOrRemove(projectFile, nextProjectText);
    writeOrRemove(stateFile, nextStateText);
  } catch (error) {
    try {
      writeOrRemove(projectFile, previousProjectText);
      writeOrRemove(stateFile, previousStateText);
    } catch (rollbackError) {
      throw new AggregateError([error, rollbackError], "Project MCP update failed and file rollback was incomplete.", { cause: rollbackError });
    }
    throw error;
  }

  let rolledBack = false;
  return {
    projectFile,
    changed: true,
    rollback() {
      if (rolledBack) return;
      writeOrRemove(projectFile, previousProjectText);
      writeOrRemove(stateFile, previousStateText);
      rolledBack = true;
    },
  };
}

function parseProjectConfig(text: string | null, filePath: string): Record<string, unknown> & { mcpServers: Record<string, unknown> } {
  if (text === null) return { mcpServers: {} };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(`Invalid JSON in ${filePath}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
  if (!isRecord(parsed)) throw new Error(`${filePath} must contain a JSON object.`);
  if (parsed.mcpServers === undefined) parsed.mcpServers = {};
  if (!isRecord(parsed.mcpServers)) throw new Error(`${filePath} has a non-object "mcpServers" value.`);
  return parsed as Record<string, unknown> & { mcpServers: Record<string, unknown> };
}

function parseState(text: string | null, filePath: string): ModeState {
  if (text === null) return { projects: {} };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(`Invalid mode MCP ownership state ${filePath}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
  if (!isRecord(parsed) || !isRecord(parsed.projects)) throw new Error(`Invalid mode MCP ownership state ${filePath}.`);
  for (const [project, value] of Object.entries(parsed.projects)) {
    if (!isRecord(value) || !isRecord(value.entries) || typeof value.createdProjectFile !== "boolean") {
      throw new Error(`Invalid mode MCP ownership state for ${project}.`);
    }
  }
  return parsed as unknown as ModeState;
}

function readOptional(filePath: string): string | null {
  try {
    return fs.readFileSync(filePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

function writeOrRemove(filePath: string, content: string | null): void {
  if (content === null) {
    fs.rmSync(filePath, { force: true });
    return;
  }
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  atomicWrite(filePath, content);
}

function deepEqual(left: unknown, right: unknown): boolean {
  return stableJson(left) === stableJson(right);
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (isRecord(value)) {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "undefined";
}

