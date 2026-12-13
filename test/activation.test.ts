import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import type { Model } from "@oh-my-pi/pi-ai";
import { ModeActivation } from "../src/activation.js";
import { createMode, type ModeDefinition } from "../src/modes.js";

function fixture(): { root: string; agentDir: string; cwd: string } {
  const root = mkdtempSync(path.join(tmpdir(), "omp-mode-activation-test-"));
  const agentDir = path.join(root, "home", "agent");
  const cwd = path.join(root, "project");
  return { root, agentDir, cwd };
}

function fakeHost(agentDir: string, cwd: string, options: { failFirstMcp?: boolean } = {}) {
  const baseline = { provider: "mock", id: "baseline" } as Model;
  const reviewer = { provider: "mock", id: "reviewer" } as Model;
  let model = baseline;
  let skillMode: ModeDefinition | undefined;
  let refreshCalls = 0;
  const events: Array<{ type: string; mode?: string; previous?: string }> = [];
  const host = {
    agentDir,
    cwd,
    currentModel: () => model,
    resolveModel: (selector: string) => selector === "mock/reviewer" ? reviewer : undefined,
    async setModel(next: Model) { model = next; return true; },
    async setModeSkills(mode: ModeDefinition | undefined) { skillMode = mode; },
    validateMcp() {},
    async refreshMcp(_required: readonly string[]) {
      refreshCalls++;
      if (options.failFirstMcp && refreshCalls === 1) throw new Error("simulated MCP reload failure");
    },
    emitModeReady() { events.push({ type: "ready" }); },
    emitModeChanged(mode: string, previous: string) { events.push({ type: "changed", mode, previous }); },
  };
  return { host, baseline, reviewer, get model() { return model; }, get skillMode() { return skillMode; }, refreshCalls: () => refreshCalls, events };
}

test("default startup is virtual and prompt composition preserves OMP blocks", async () => {
  const { root, agentDir, cwd } = fixture();
  const state = fakeHost(agentDir, cwd);
  const activation = new ModeActivation(state.host);
  await activation.start();
  const original = ["OMP tool policy", "project instructions"];
  assert.equal(activation.current, "default");
  assert.deepEqual(activation.applyPrompt(original), original);
  assert.equal(existsSync(agentDir), false);
  assert.equal(state.events[0]?.type, "ready");
  rmSync(root, { recursive: true, force: true });
});

test("--agentmode selects a role without skills over the saved mode", async (t) => {
  const { root, agentDir, cwd } = fixture();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  createMode(agentDir, "no-value", { instructions: "Only answer in examples." });
  createMode(agentDir, "reviewer", { instructions: "Review changes." });
  const state = fakeHost(agentDir, cwd);
  const activation = new ModeActivation(state.host);
  await activation.start("default");
  await activation.switchTo("reviewer");
  const run = new ModeActivation(state.host);
  await run.start("no-value");
  assert.equal(state.skillMode?.name, "no-value");
  assert.equal(state.skillMode.skillsDirectory, undefined);
  const original = ["base", `<file path="${path.join(agentDir, "AGENTS.md")}">\nGlobal rules\n</file>`];
  assert.deepEqual(run.applyPrompt(original), ["base", `<file path="${path.join(agentDir, "modes", "no-value", "AGENTS.md")}">\nOnly answer in examples.\n</file>`]);
  assert.equal(readFileSync(path.join(agentDir, "modes", ".current"), "utf8").trim(), "reviewer");
  await run.switchTo("default");
  assert.equal(state.skillMode, undefined);
  assert.deepEqual(run.applyPrompt(original), original);
});

test("switch applies mode model, skills, prompt, and MCP; default restores session baseline", async () => {
  const { root, agentDir, cwd } = fixture();
  createMode(agentDir, "reviewer", {
    instructions: "Review changes for correctness.",
    model: "mock/reviewer",
    mcpJson: JSON.stringify({ mcpServers: { github: { type: "http", url: "https://example.invalid/mcp" } } }),
    skills: [{ name: "review-skill", content: "---\nname: review-skill\ndescription: Review code\n---\nReview code." }],
  });
  const state = fakeHost(agentDir, cwd);
  const activation = new ModeActivation(state.host);
  await activation.start();
  await activation.switchTo("reviewer");

  assert.equal(activation.current, "reviewer");
  assert.equal(state.model, state.reviewer);
  assert.equal(state.skillMode?.skillsDirectory, path.join(agentDir, "modes", "reviewer", "skills"));
  assert.match(activation.applyPrompt(["native prompt"])[1] ?? "", /Review changes for correctness/);
  assert.match(readFileSync(path.join(cwd, ".mcp.json"), "utf8"), /omp-mode\.reviewer\.github/);
  assert.deepEqual(state.events.at(-1), { type: "changed", mode: "reviewer", previous: "default" });

  await activation.switchTo("default");
  assert.equal(activation.current, "default");
  assert.equal(state.model, state.baseline);
  assert.equal(state.skillMode, undefined);
  assert.equal(existsSync(path.join(cwd, ".mcp.json")), false);
  assert.deepEqual(state.events.at(-1), { type: "changed", mode: "default", previous: "reviewer" });
  rmSync(root, { recursive: true, force: true });
});

test("unavailable models fail before mode files or current selection change", async () => {
  const { root, agentDir, cwd } = fixture();
  createMode(agentDir, "writer", { instructions: "Write documents.", model: "missing/model" });
  const state = fakeHost(agentDir, cwd);
  const activation = new ModeActivation(state.host);
  await activation.start();
  await assert.rejects(activation.switchTo("writer"), /unavailable/i);
  assert.equal(activation.current, "default");
  assert.equal(state.model, state.baseline);
  assert.equal(existsSync(path.join(cwd, ".mcp.json")), false);
  assert.equal(readFileSync(path.join(agentDir, "modes", "writer", "AGENTS.md"), "utf8"), "Write documents.\n");
  rmSync(root, { recursive: true, force: true });
});

test("MCP refresh failure rolls back model, skills, project config, and mode state", async () => {
  const { root, agentDir, cwd } = fixture();
  createMode(agentDir, "reviewer", {
    instructions: "Review changes.",
    model: "mock/reviewer",
    mcpJson: JSON.stringify({ mcpServers: { github: { type: "http", url: "https://example.invalid/mcp" } } }),
    skills: [{ name: "review-skill", content: "---\nname: review-skill\ndescription: Review\n---\nReview." }],
  });
  const state = fakeHost(agentDir, cwd, { failFirstMcp: true });
  const activation = new ModeActivation(state.host);
  await activation.start();
  await assert.rejects(activation.switchTo("reviewer"), /simulated MCP reload failure/);
  assert.equal(activation.current, "default");
  assert.equal(state.model, state.baseline);
  assert.equal(state.skillMode, undefined);
  assert.equal(existsSync(path.join(cwd, ".mcp.json")), false);
  assert.equal(existsSync(path.join(agentDir, "modes", ".current")), false);
  assert.equal(state.refreshCalls(), 2);
  rmSync(root, { recursive: true, force: true });
});
