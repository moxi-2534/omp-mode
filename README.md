<p align="center">
  <img src="assets/omp-mode.gif" width="100%" alt="omp-mode: a pixel robot picks up a magnifier for /mode switch reviewer and puts it down for /mode switch default">
</p>

<p align="center"><strong>Switch roles in Oh My Pi without losing your project’s rules or skills.</strong></p>

<p align="center">
  <b>English</b> · <a href="README.zh-CN.md">简体中文</a> &nbsp; / &nbsp;
  <a href="#quick-start">Quick start</a> · <a href="#terminal-demo">Terminal demo</a> · <a href="#role-files">Role files</a> · <a href="#commands">Commands</a>
</p>

## Quick start

Install with [Oh My Pi](https://github.com/can1357/oh-my-pi) **19.1.1 or later**, then open a new session:

```sh
omp install git:github.com/moxi-2534/omp-mode
omp
```

Starting from a local checkout? Run `omp install .` in the repository instead.

### Try a code reviewer

1. Run `/mode create reviewer`. In the editor, give the role a job:

   > Review the current diff. Report bugs in order of severity, with a file, line and failing example for each. Don’t edit files.

2. Leave the model blank to inherit it, or enter a selector like `@slow`. Confirm the files.
3. Type `/mode switch rev`, press **Tab**, then **Enter**. Look for `Mode: reviewer` in the HUD.

**Keep the role** with `/mode switch reviewer`, which saves the selection in `modes/.current`. **Use it once** from your shell without changing that selection:

```sh
omp --agentmode reviewer
```

Run `/mode switch default` to return to your usual setup. The virtual `default` works immediately. The extension creates no preset roles or files on first launch.

## Terminal demo

Watch OMP install the extension, draft separate instructions and skills for a reviewer and a writer, then switch between them. The robots illustrate the active role in this 39-second animation only.

![Terminal walkthrough: approve both roles, then use /mode switch to move from reviewer with diff-check to writer with release-notes and back to default](assets/walkthrough.gif)

## Role files

Create `~/.omp/agent/modes/.all/` for settings shared by custom roles only. It cannot be selected. OMP appends its instructions and skills after the role's, merges MCP servers by name (role wins), and uses its model only when the role specifies none. `default` ignores it.

Each role lives under `~/.omp/agent/modes/`. If you use a profile or set `PI_CODING_AGENT_DIR`, look under that agent directory instead.

```text
reviewer/
├── AGENTS.md
├── default-models
├── skills/code-review/SKILL.md
└── .mcp.json
```

| File | In a named role | Back in `default` |
| --- | --- | --- |
| `AGENTS.md` | Replaces global instructions. If absent, no global instructions load. | Global instructions return. |
| `default-models` | Priority: `--model` (including Multica), role, `.all`, current OMP model. | Restores the model from session start. |
| `skills/` | Adds role skills to project skills. Global skills stay out. | Normal skill discovery resumes. |
| `.mcp.json` | Merges role servers into the project configuration. | Removes only unchanged entries managed by omp-mode. |

Project `AGENTS.md`, repository skills such as `.omp/skills/`, existing tools and OMP policies remain in effect. A role changes instructions, not permissions.

## Commands

| Inside OMP | Action |
| --- | --- |
| `/mode` | Show the active role and available roles. |
| `/mode list` | List roles. |
| `/mode create <name>` | Create a role interactively. |
| `/mode switch <name>` | Switch and save the selection. Supports name completion. |
| `/mode help` | Open the built-in guide. |

### Let OMP write the files

> Design a reviewer role using my `@slow` model. Include a code-review skill. Show me the complete files before creating anything.

OMP must ask for missing details and get your approval of the full proposal before calling `omp_mode create`. The tool then asks for final confirmation. Declining or running without a confirmation UI writes nothing. Creation never overwrites an existing role. Ask to review later edits before applying them, too.

<details>
<summary><strong>Using the omp_mode tool from Bash</strong></summary>

With Bash active and `tools.commands` enabled, OMP exposes the model-callable tool as a Bash command. Run `omp_mode --help` for the schema or `omp_mode help` for the guide.

```sh
omp_mode list
omp_mode current
omp_mode switch reviewer
```

The `create` action accepts instructions, an optional model selector, MCP JSON and skill names with their `SKILL.md` contents.

</details>

<details>
<summary><strong>Configuring project MCP servers</strong></summary>

Use OMP’s standard format in `reviewer/.mcp.json`. Replace the example URL with your server endpoint.

```json
{
  "mcpServers": {
    "github": { "type": "http", "url": "https://example.invalid/mcp" }
  }
}
```

Switching to `reviewer` adds `omp-mode.reviewer.github` to the project root’s `.mcp.json` and reloads MCP. Existing servers and unrelated fields stay intact. If you edit a managed entry externally, switching stops rather than overwriting your change.

**Project-wide effect:** sessions sharing the active MCP manager can see changes, even when you start with `--agentmode`. OMP still enforces `mcp.enableProjectConfig` and `mcp.allowedServers`. Add the generated name to any allowlist. For interactive OAuth, authorize first with `/mcp add` or `/mcp reauth`.

</details>

<details>
<summary><strong>Development and verification</strong></summary>

```sh
npm ci
npm run check
npm pack --dry-run
```

`check` runs ESLint, TypeScript and behavior tests. With OMP installed, `npm run test:host` inspects the first model request in a temporary profile without contacting a live model.

</details>

---

[MIT License](LICENSE) · [CI](https://github.com/moxi-2534/omp-mode/actions/workflows/publish.yml) · [Report an issue](https://github.com/moxi-2534/omp-mode/issues)
