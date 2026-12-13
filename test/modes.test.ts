import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, existsSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { createModeAfterConfirmation } from "../src/mode-creation.js";
import { createMode, listModes, parseDefaultModel, readCurrentMode, readMode } from "../src/modes.js";

function tempDirectory(): string {
  return mkdtempSync(path.join(tmpdir(), "omp-mode-test-"));
}

test(".all supplements only selectable roles and respects explicit values", (t) => {
  const dir = tempDirectory();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const input = { instructions: "shared", model: "base", mcpJson: JSON.stringify({ mcpServers: { a: { command: "a" }, b: { command: "b" } } }) };
  assert.throws(() => createMode(dir, ".all", input), /reserved/);
  createMode(dir, "shared", input);
  renameSync(path.join(dir, "modes", "shared"), path.join(dir, "modes", ".all"));
  assert.throws(() => readMode(dir, ".all"), /reserved/);
  assert.deepEqual(listModes(dir), []);
  assert.equal(readMode(dir, "missing"), undefined);
  createMode(dir, "plain", { instructions: "plain" });
  assert.equal(readMode(dir, "plain")?.model, "base");
  createMode(dir, "custom", { instructions: "custom", model: "own", mcpJson: JSON.stringify({ mcpServers: { a: { command: "own" } } }) });
  const role = readMode(dir, "custom");
  assert.equal(role?.model, "own");
  assert.deepEqual(role?.mcpServers, { a: { command: "own" }, b: { command: "b" } });
});
test("fresh listing is read-only and exposes the virtual default only", () => {
  const agentDir = path.join(tempDirectory(), "agent");
  assert.deepEqual(listModes(agentDir), []);
  assert.equal(readCurrentMode(agentDir), "default");
  assert.equal(existsSync(agentDir), false);
});

test("mode creation writes only validated files after confirmation", async () => {
  const agentDir = tempDirectory();
  let confirmed = false;
  const confirmation = {
    hasUI: true,
    async confirm(_title: string, message: string) {
      assert.match(message, /AGENTS\.md/);
      assert.match(message, /default-models/);
      return confirmed;
    },
  };
  const input = {
    instructions: "Review code for correctness and regressions.",
    model: "anthropic/claude-sonnet-4-6",
    mcpJson: JSON.stringify({ mcpServers: { github: { type: "http", url: "https://example.invalid/mcp" } } }),
    skills: [{ name: "code-review", content: "---\nname: code-review\ndescription: Review code\n---\nReview carefully." }],
  };

  assert.equal(await createModeAfterConfirmation(agentDir, "reviewer", input, confirmation), undefined);
  assert.equal(existsSync(path.join(agentDir, "modes", "reviewer")), false);
  confirmed = true;
  const created = await createModeAfterConfirmation(agentDir, "reviewer", input, confirmation);
  assert.equal(created?.length, 4);
  assert.equal(readFileSync(path.join(agentDir, "modes", "reviewer", "AGENTS.md"), "utf8"), `${input.instructions}\n`);
  assert.equal(readFileSync(path.join(agentDir, "modes", "reviewer", "default-models"), "utf8"), `${input.model}\n`);
  assert.equal(readMode(agentDir, "reviewer")?.model, input.model);
  assert.deepEqual(Object.keys(readMode(agentDir, "reviewer")?.mcpServers ?? {}), ["github"]);
  await assert.rejects(createModeAfterConfirmation(agentDir, "reviewer", input, confirmation), /already exists/i);
  rmSync(agentDir, { recursive: true, force: true });
});

test("creation without an interactive confirmation surface fails closed", async () => {
  const agentDir = tempDirectory();
  await assert.rejects(
    createModeAfterConfirmation(agentDir, "writer", { instructions: "Write concise docs." }, {
      hasUI: false,
      async confirm() { throw new Error("must not prompt"); },
    }),
    /interactive confirmation/i,
  );
  assert.equal(existsSync(path.join(agentDir, "modes")), false);
  rmSync(agentDir, { recursive: true, force: true });
});

test("mode names and model selectors reject unsafe or ambiguous values", () => {
  const agentDir = tempDirectory();
  assert.throws(() => createMode(agentDir, "../escape", { instructions: "Do work." }), /lowercase letters/i);
  assert.throws(() => createMode(agentDir, "default", { instructions: "Do work." }), /reserved/i);
  assert.throws(() => createMode(agentDir, "writer", { instructions: "Do work.", model: "a\nb" }), /single line/i);
  assert.throws(() => parseDefaultModel("model-a\nmodel-b"), /at most one/i);
  assert.equal(existsSync(path.join(agentDir, "escape")), false);
  rmSync(agentDir, { recursive: true, force: true });
});
