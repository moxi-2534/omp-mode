import * as fs from "node:fs";
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import { isRecord } from "./guards.js";

export const DEFAULT_MODE = "default";

export interface ModeDefinition {
  name: string;
  directory: string;
  instructions: string;
  model: string | undefined;
  mcpServers: Record<string, Record<string, unknown>>;
  skillsDirectory: string | undefined;
  sharedSkillsDirectory?: string;
}

export interface ModeSkillFile {
  name: string;
  content: string;
}

export interface NewMode {
  instructions: string;
  model?: string;
  mcpJson?: string;
  skills?: ModeSkillFile[];
}

export function modesDirectory(agentDir: string): string {
  return path.join(agentDir, "modes");
}

export function modeDirectory(agentDir: string, name: string): string {
  return path.join(modesDirectory(agentDir), name);
}

export function validateModeName(name: string): string | undefined {
  if (name === ".all") return '".all" is reserved for shared role settings.';
  if (name === DEFAULT_MODE) return '"default" is reserved for the current OMP setup.';
  if (name.length > 64 || !/^[a-z0-9][a-z0-9_-]*$/.test(name)) {
    return "Use 1–64 lowercase letters, digits, hyphens, or underscores; start with a letter or digit.";
  }
  return undefined;
}

export function validateSkillName(name: string): string | undefined {
  if (name.length > 64 || !/^[a-z0-9][a-z0-9_-]*$/.test(name)) {
    return "Skill names must use 1–64 lowercase letters, digits, hyphens, or underscores.";
  }
  return undefined;
}

export function listModes(agentDir: string): string[] {
  const directory = modesDirectory(agentDir);
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith(".") && !validateModeName(entry.name))
    .map((entry) => entry.name)
    .sort();
}

export function readCurrentMode(agentDir: string): string {
  try {
    const value = fs.readFileSync(path.join(modesDirectory(agentDir), ".current"), "utf8").trim();
    return value === DEFAULT_MODE || !validateModeName(value) ? value : DEFAULT_MODE;
  } catch {
    return DEFAULT_MODE;
  }
}

export function readMode(agentDir: string, name: string): ModeDefinition | undefined {
  if (name === DEFAULT_MODE) return undefined;
  const nameError = validateModeName(name);
  if (nameError) throw new Error(nameError);
  const role = readLayer(agentDir, name);
  if (!role) return undefined;
  const shared = readLayer(agentDir, ".all");
  if (!shared) return role;
  if (shared.instructions) role.instructions = [role.instructions, shared.instructions].filter(Boolean).join("\n\n");
  role.model ??= shared.model;
  role.mcpServers = { ...shared.mcpServers, ...role.mcpServers };
  if (shared.skillsDirectory) role.sharedSkillsDirectory = shared.skillsDirectory;
  return role;
}

function readLayer(agentDir: string, name: string): ModeDefinition | undefined {
  const directory = modeDirectory(agentDir, name);
  if (!fs.existsSync(directory) || !fs.statSync(directory).isDirectory()) return undefined;

  const instructionsPath = path.join(directory, "AGENTS.md");
  const modelPath = path.join(directory, "default-models");
  const mcpPath = path.join(directory, ".mcp.json");
  const skillsDirectory = path.join(directory, "skills");
  const instructions = fs.existsSync(instructionsPath) ? fs.readFileSync(instructionsPath, "utf8").trim() : "";
  const model = fs.existsSync(modelPath) ? parseDefaultModel(fs.readFileSync(modelPath, "utf8")) : undefined;
  const mcpServers = fs.existsSync(mcpPath) ? parseModeMcp(fs.readFileSync(mcpPath, "utf8"), mcpPath) : {};

  return {
    name,
    directory,
    instructions,
    model,
    mcpServers,
    skillsDirectory: fs.existsSync(skillsDirectory) && fs.statSync(skillsDirectory).isDirectory() ? skillsDirectory : undefined,
  };
}

export function parseDefaultModel(text: string): string | undefined {
  const selectors = text.split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));
  if (selectors.length > 1) throw new Error("default-models must contain at most one model selector.");
  return selectors[0];
}

export function parseModeMcp(text: string, filePath = ".mcp.json"): Record<string, Record<string, unknown>> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(`Invalid JSON in ${filePath}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
  if (!isRecord(parsed) || !isRecord(parsed.mcpServers)) {
    throw new Error(`${filePath} must contain an object-valued "mcpServers" field.`);
  }
  for (const [name, config] of Object.entries(parsed.mcpServers)) {
    if (!name || !isRecord(config)) throw new Error(`${filePath} has an invalid MCP server entry "${name}".`);
  }
  return parsed.mcpServers as Record<string, Record<string, unknown>>;
}

export function previewModeFiles(name: string, input: NewMode): Array<{ path: string; content: string }> {
  const nameError = validateModeName(name);
  if (nameError) throw new Error(nameError);
  if (!input.instructions.trim()) throw new Error("AGENTS.md instructions must be non-empty.");
  const files = [{ path: `modes/${name}/AGENTS.md`, content: `${input.instructions.trim()}\n` }];

  if (input.model?.trim()) {
    const modelError = validateDefaultModel(input.model.trim());
    if (modelError) throw new Error(modelError);
    files.push({ path: `modes/${name}/default-models`, content: `${input.model.trim()}\n` });
  }
  if (input.mcpJson?.trim()) {
    const mcpServers = parseModeMcp(input.mcpJson, `modes/${name}/.mcp.json`);
    files.push({
      path: `modes/${name}/.mcp.json`,
      content: `${JSON.stringify({ mcpServers }, null, 2)}\n`,
    });
  }

  const seenSkills = new Set<string>();
  for (const skill of input.skills ?? []) {
    const skillError = validateSkillName(skill.name);
    if (skillError) throw new Error(skillError);
    if (seenSkills.has(skill.name)) throw new Error(`Duplicate skill name "${skill.name}".`);
    if (!skill.content.trim()) throw new Error(`Skill "${skill.name}" must have non-empty SKILL.md content.`);
    seenSkills.add(skill.name);
    files.push({ path: `modes/${name}/skills/${skill.name}/SKILL.md`, content: `${skill.content.trim()}\n` });
  }
  return files;
}

export function createMode(agentDir: string, name: string, input: NewMode): string[] {
  const files = previewModeFiles(name, input);
  const directory = modeDirectory(agentDir, name);
  if (fs.existsSync(directory)) throw new Error(`Mode "${name}" already exists.`);
  fs.mkdirSync(modesDirectory(agentDir), { recursive: true });
  fs.mkdirSync(directory);
  try {
    for (const file of files) {
      const target = path.join(agentDir, ...file.path.split("/"));
      fs.mkdirSync(path.dirname(target), { recursive: true });
      atomicWrite(target, file.content);
    }
  } catch (error) {
    fs.rmSync(directory, { recursive: true, force: true });
    throw error;
  }
  return files.map((file) => file.path);
}

export function writeCurrentMode(agentDir: string, name: string): void {
  const modePath = path.join(modesDirectory(agentDir), ".current");
  fs.mkdirSync(path.dirname(modePath), { recursive: true });
  atomicWrite(modePath, `${name}\n`);
}

export function atomicWrite(filePath: string, content: string): void {
  const tempPath = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(tempPath, content, { encoding: "utf8", mode: 0o600, flag: "wx" });
    fs.renameSync(tempPath, filePath);
  } catch (error) {
    fs.rmSync(tempPath, { force: true });
    throw error;
  }
}

export function validateDefaultModel(model: string): string | undefined {
  if (!model.trim() || /[\r\n]/.test(model)) return "Provide one non-empty OMP model selector on a single line.";
  return undefined;
}

