import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { createMode } from "../src/modes.js";

// Run with npm run test:host on a machine with OMP installed. No model credentials needed.
test("OMP keeps project instructions and skills alongside the selected role without user skills", (t) => {
  const home = mkdtempSync(path.join(tmpdir(), "omp-mode-host-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const agent = path.join(home, ".omp", "agent");
  const cwd = path.join(home, "project");
  mkdirSync(cwd);
  const skill = (name: string) => `---\nname: ${name}\ndescription: Use ${name} for testing\n---\nTest.\n`;
  const globalDir = path.join(agent, "skills", "global-marker");
  mkdirSync(globalDir, { recursive: true });
  writeFileSync(path.join(globalDir, "SKILL.md"), skill("global-marker"));
  writeFileSync(path.join(agent, "AGENTS.md"), "GLOBAL_INSTRUCTIONS_MARKER");
  writeFileSync(path.join(cwd, "AGENTS.md"), "PROJECT_INSTRUCTIONS_MARKER");
  const projectDir = path.join(cwd, ".omp", "skills", "project-marker");
  mkdirSync(projectDir, { recursive: true });
  writeFileSync(path.join(projectDir, "SKILL.md"), skill("project-marker"));
  const duplicate = path.join(agent, "skills", "project-marker");
  mkdirSync(duplicate);
  writeFileSync(path.join(duplicate, "SKILL.md"), skill("project-marker").replace("use project-marker", "USER_COPY_MARKER").replace("Use project-marker", "USER_COPY_MARKER"));
  createMode(agent, "no-value", { instructions: "EMPTY_ROLE_MARKER" });
  const shared = path.join(agent, "modes", ".all");
  mkdirSync(path.join(shared, "skills", "shared-marker"), { recursive: true });
  writeFileSync(path.join(shared, "skills", "shared-marker", "SKILL.md"), skill("shared-marker"));
  writeFileSync(path.join(shared, "AGENTS.md"), "SHARED_INSTRUCTIONS");
  writeFileSync(path.join(shared, "default-models"), "localtest/shared");
  createMode(agent, "reviewer", {
    instructions: "REVIEW_ROLE_MARKER",
    model: "localtest/role",
    skills: [{ name: "review-marker", content: skill("review-marker") }],
  });
  writeFileSync(path.join(agent, "models.yml"), JSON.stringify({ providers: { localtest: {
    api: "openai-completions", baseUrl: "http://127.0.0.1:1/v1", apiKey: "local-test-only",
    models: ["test", "shared", "role"].map(id => ({ id, name: id, contextWindow: 128000, maxTokens: 4096 })),
  } } }));
  const probe = path.join(home, "probe.ts");
  writeFileSync(probe, `import { writeFileSync } from 'node:fs';
    export default function (pi) {
      pi.on('before_provider_request', ({ payload }, ctx) => {
        writeFileSync(process.env.PROBE_OUTPUT, JSON.stringify({ model: payload.model, messages: payload.messages, skills: ctx.skills.map(s => s.name) }));
        process.exit(0);
      });
    }`);
  for (const mode of ["default", "no-value", "reviewer"]) {
    const output = path.join(home, `${mode}.json`);
    const result = spawnSync(process.platform === "win32" ? "omp.exe" : "omp", [
      "--no-session", "--no-extensions", "-e", path.resolve("src/index.ts"), "-e", probe,
      "--model", "localtest/test", "--agentmode", mode, "-p", "Check role",
    ], {
      cwd, encoding: "utf8", timeout: 20000,
      env: { ...process.env, HOME: home, USERPROFILE: home, PI_CODING_AGENT_DIR: agent, PROBE_OUTPUT: output },
    });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    const { messages, skills, model } = JSON.parse(readFileSync(output, "utf8"));
    assert.equal(model, "test", mode);
    const prompt = JSON.stringify(messages);
    assert.equal(prompt.includes("EMPTY_ROLE_MARKER"), mode === "no-value", mode);
    assert.equal(prompt.includes("REVIEW_ROLE_MARKER"), mode === "reviewer", mode);
    assert.equal(prompt.includes("global-marker"), mode === "default", mode);
    assert.equal(prompt.includes("review-marker"), mode === "reviewer", mode);
    assert.equal(prompt.includes("GLOBAL_INSTRUCTIONS_MARKER"), mode === "default", mode + JSON.stringify(prompt.match(/.{0,100}GLOBAL_INSTRUCTIONS_MARKER/g)));
    assert.ok(prompt.includes("PROJECT_INSTRUCTIONS_MARKER"), mode);
    assert.ok(prompt.includes("Use project-marker for testing"), mode);
    if (mode !== "default") {
      assert.ok(!prompt.includes("USER_COPY_MARKER"), mode);
      assert.ok(prompt.indexOf("SHARED_INSTRUCTIONS") > prompt.indexOf("ROLE_MARKER"), mode);
      assert.deepEqual(skills.sort(), mode === "reviewer" ? ["project-marker", "review-marker", "shared-marker"] : ["project-marker", "shared-marker"]);
    } else {
      assert.doesNotMatch(prompt, /SHARED_INSTRUCTIONS|shared-marker/);
    }
  }
});
