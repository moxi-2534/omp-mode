import path from "node:path";
import type { Model } from "@oh-my-pi/pi-ai";
import { applyProjectMcpChange, managedServerName } from "./project-mcp.js";
import { DEFAULT_MODE, readCurrentMode, readMode, writeCurrentMode, type ModeDefinition } from "./modes.js";

export interface ModeActivationHost {
  agentDir: string;
  cwd: string;
  explicitModel?: boolean;
  currentModel(): Model | undefined;
  resolveModel(selector: string): Model | undefined;
  setModel(model: Model): Promise<boolean>;
  setModeSkills(mode: ModeDefinition | undefined): Promise<void>;
  validateMcp(mode: string, servers: Record<string, Record<string, unknown>>): void;
  refreshMcp(requiredServers: readonly string[]): Promise<void>;
  emitModeReady(getters: ModeGetters): void;
  emitModeChanged(mode: string, previous: string, getters: ModeGetters): void;
}

export interface ModeGetters {
  getCurrentMode(): string;
  getModeConfig(name: string): ModeDefinition | undefined;
  isActiveMode(): boolean;
  isActiveForMode(name: string): boolean;
}

export class ModeActivation {
  #current = DEFAULT_MODE;
  #baselineModel: Model | undefined;
  #initialized = false;

  constructor(private readonly host: ModeActivationHost) {}

  get current(): string {
    return this.#current;
  }

  async start(agentMode?: string): Promise<void> {
    this.#baselineModel = this.host.currentModel();
    const target = agentMode?.trim() || readCurrentMode(this.host.agentDir);
    this.#initialized = true;
    try {
      await this.#switch(target, false);
    } catch (error) {
      this.#current = DEFAULT_MODE;
      this.host.emitModeReady(this.#getters());
      throw error;
    }
    this.host.emitModeReady(this.#getters());
  }

  async switchTo(name: string): Promise<void> {
    if (!this.#initialized) throw new Error("Mode session has not started.");
    await this.#switch(name, true);
  }

  applyPrompt(systemPrompt: string[]): string[] {
    if (this.#current === DEFAULT_MODE) return systemPrompt;
    const mode = readMode(this.host.agentDir, this.#current);
    const globalFile = path.join(this.host.agentDir, "AGENTS.md");
    const roleFile = path.join(this.host.agentDir, "modes", this.#current, "AGENTS.md");
    const replacement = mode?.instructions ? `<file path="${roleFile}">\n${mode.instructions}\n</file>` : "";
    let replaced = false;
    const result = systemPrompt.map(block => block.replace(
      /^<file path="([^"\n]+)">\r?\n[\s\S]*?^<\/file>$/gm,
      (file, source: string) => {
        if (path.relative(globalFile, source) !== "") return file;
        replaced = true;
        return replacement;
      },
    ));
    if (!replaced && replacement) result.push(replacement);
    return result;
  }

  #getters(): ModeGetters {
    return {
      getCurrentMode: () => this.#current,
      getModeConfig: (name) => name === DEFAULT_MODE ? undefined : readMode(this.host.agentDir, name),
      isActiveMode: () => this.#current !== DEFAULT_MODE,
      isActiveForMode: (name) => this.#current === name,
    };
  }

  async #switch(name: string, persist: boolean): Promise<void> {
    const target = name === DEFAULT_MODE ? undefined : readMode(this.host.agentDir, name);
    if (name !== DEFAULT_MODE && !target) {
      throw new Error(`Mode "${name}" does not exist. Create it with /mode create <name>.`);
    }
    if (name === this.#current) return;
    const previousName = this.#current;
    const previous = previousName === DEFAULT_MODE ? undefined : readMode(this.host.agentDir, previousName);
    const previousModel = this.host.currentModel();
    const selector = this.host.explicitModel ? undefined : target?.model;
    const nextModel = name === DEFAULT_MODE
      ? this.#baselineModel
      : selector ? this.host.resolveModel(selector) : undefined;

    if (selector && !nextModel) {
      throw new Error(`Model selector "${selector}" in mode "${name}" is unavailable.`);
    }
    this.host.validateMcp(name, target?.mcpServers ?? {});

    let modelChanged = false;
    let skillChanged = false;
    let mcpRollback: (() => void) | undefined;
    try {
      if (nextModel && nextModel !== previousModel) {
        if (!await this.host.setModel(nextModel)) throw new Error(`OMP could not select model "${nextModel.provider}/${nextModel.id}".`);
        modelChanged = true;
      }
      skillChanged = true;
      await this.host.setModeSkills(target);

      const mcpChange = applyProjectMcpChange({
        agentDir: this.host.agentDir,
        cwd: this.host.cwd,
        mode: name,
        servers: target?.mcpServers ?? {},
      });
      if (mcpChange.changed) {
        mcpRollback = mcpChange.rollback;
        await this.host.refreshMcp(Object.keys(target?.mcpServers ?? {}).map((server) => managedServerName(name, server)));
      }

      if (persist) writeCurrentMode(this.host.agentDir, name);
      this.#current = name;
    } catch (error) {
      const rollbackErrors: unknown[] = [];
      if (mcpRollback) {
        try {
          mcpRollback();
          await this.host.refreshMcp(Object.keys(previous?.mcpServers ?? {}).map((server) => managedServerName(previousName, server)));
        } catch (rollbackError) {
          rollbackErrors.push(rollbackError);
        }
      }
      if (skillChanged) {
        try {
          await this.host.setModeSkills(previous);
        } catch (rollbackError) {
          rollbackErrors.push(rollbackError);
        }
      }
      if (modelChanged && previousModel) {
        try {
          if (!await this.host.setModel(previousModel)) rollbackErrors.push("OMP could not restore the previous model.");
        } catch (rollbackError) {
          rollbackErrors.push(rollbackError);
        }
      }
      if (rollbackErrors.length > 0) {
        throw new AggregateError([error, ...rollbackErrors], "Mode switch failed and rollback was incomplete.", { cause: error });
      }
      throw error;
    }
    if (persist) this.host.emitModeChanged(name, previousName, this.#getters());
  }
}
