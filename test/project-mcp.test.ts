import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { applyProjectMcpChange } from "../src/project-mcp.js";

function fixture(): { root: string; agentDir: string; projectDir: string; file: string } {
  const root = mkdtempSync(path.join(tmpdir(), "omp-mode-mcp-test-"));
  const agentDir = path.join(root, "home", "agent");
  const projectDir = path.join(root, "project");
  mkdirSync(projectDir, { recursive: true });
  const file = path.join(projectDir, ".mcp.json");
  return { root, agentDir, projectDir, file };
}

function readConfig(file: string): Record<string, unknown> {
  return JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
}

test("project MCP switching preserves user entries and removes only managed entries", () => {
  const { root, agentDir, projectDir, file } = fixture();
  const original = {
    $schema: "https://example.invalid/mcp-schema.json",
    workspace: { team: "tools" },
    mcpServers: { existing: { type: "stdio", command: "node", args: ["server.js"] } },
  };
  writeFileSync(file, JSON.stringify(original, null, 2));

  const add = applyProjectMcpChange({
    agentDir,
    cwd: projectDir,
    mode: "reviewer",
    servers: { github: { type: "http", url: "https://example.invalid/mcp" } },
  });
  assert.equal(add.changed, true);
  const active = readConfig(file);
  assert.deepEqual(active.workspace, original.workspace);
  assert.deepEqual((active.mcpServers as Record<string, unknown>).existing, original.mcpServers.existing);
  assert.deepEqual((active.mcpServers as Record<string, unknown>)["omp-mode.reviewer.github"], {
    type: "http",
    url: "https://example.invalid/mcp",
  });

  const remove = applyProjectMcpChange({ agentDir, cwd: projectDir, mode: "default", servers: {} });
  assert.equal(remove.changed, true);
  assert.deepEqual(readConfig(file), original);
  rmSync(root, { recursive: true, force: true });
});

test("switching back to default removes a project file created only for mode MCP", () => {
  const { root, agentDir, projectDir, file } = fixture();
  applyProjectMcpChange({
    agentDir,
    cwd: projectDir,
    mode: "reviewer",
    servers: { github: { type: "http", url: "https://example.invalid/mcp" } },
  });
  assert.equal(existsSync(file), true);
  applyProjectMcpChange({ agentDir, cwd: projectDir, mode: "default", servers: {} });
  assert.equal(existsSync(file), false);
  assert.equal(existsSync(path.join(agentDir, "modes", ".mcp-state.json")), false);
  rmSync(root, { recursive: true, force: true });
});

test("an external edit to a managed server blocks switching without overwriting it", () => {
  const { root, agentDir, projectDir, file } = fixture();
  applyProjectMcpChange({
    agentDir,
    cwd: projectDir,
    mode: "reviewer",
    servers: { github: { type: "http", url: "https://example.invalid/mcp" } },
  });
  const config = readConfig(file);
  (config.mcpServers as Record<string, unknown>)["omp-mode.reviewer.github"] = { type: "http", url: "https://user-edited.invalid/mcp" };
  writeFileSync(file, JSON.stringify(config, null, 2));
  const before = readFileSync(file, "utf8");

  assert.throws(
    () => applyProjectMcpChange({ agentDir, cwd: projectDir, mode: "writer", servers: {} }),
    /changed outside omp-mode/i,
  );
  assert.equal(readFileSync(file, "utf8"), before);
  rmSync(root, { recursive: true, force: true });
});

test("malformed project JSON and unowned generated-name collisions are preserved", () => {
  const { root, agentDir, projectDir, file } = fixture();
  writeFileSync(file, "{bad json");
  assert.throws(() => applyProjectMcpChange({ agentDir, cwd: projectDir, mode: "reviewer", servers: { github: {} } }), /Invalid JSON/i);
  assert.equal(readFileSync(file, "utf8"), "{bad json");
  writeFileSync(file, JSON.stringify({ mcpServers: { "omp-mode.reviewer.github": { type: "http", url: "https://existing.invalid" } } }));
  const before = readFileSync(file, "utf8");
  assert.throws(() => applyProjectMcpChange({ agentDir, cwd: projectDir, mode: "reviewer", servers: { github: { type: "http", url: "https://new.invalid" } } }), /not owned/i);
  assert.equal(readFileSync(file, "utf8"), before);
  rmSync(root, { recursive: true, force: true });
});
