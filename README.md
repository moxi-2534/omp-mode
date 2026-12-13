# @moxi-2534/omp-mode

English | [简体中文](README.zh-CN.md)

An OMP extension for switching role modes while keeping OMP's existing tools, policies, project instructions, and global configuration intact.

## Install

```sh
omp install @moxi-2534/omp-mode
```

The extension targets OMP 19.1.1 or later. It installs the `/mode` command and a discoverable `omp_mode` tool. When `tools.commands` is enabled and Bash is active, call the tool from Bash as `omp_mode <action> ...`.

## Modes

The virtual `default` mode is the current OMP setup. It is available immediately and does not create a mode directory, preset roles, or configuration files. Returning to `default` restores the model captured at session start and removes only MCP entries owned by this extension.

Create modes when needed. Each mode directory is under the active OMP agent directory (normally `~/.omp/agent/modes/`; profiles and `PI_CODING_AGENT_DIR` use their active agent directory):

```text
modes/
├── .current
└── reviewer/
    ├── AGENTS.md
    ├── default-models
    ├── .mcp.json
    └── skills/
        └── code-review/
            └── SKILL.md
```

`AGENTS.md`, `default-models`, `.mcp.json`, and `skills/` are optional. Role instructions replace the global `AGENTS.md` while preserving project instructions. A missing role file means no global instructions until you switch back to `default`. `default-models` contains one model selector, such as `anthropic/claude-sonnet-4-6` or `@slow`; if omitted, entering the mode keeps the currently selected model. Skills use OMP's `skills/<name>/SKILL.md` layout.

## Commands

```text
/mode                 Show the current mode and available modes
/mode list            List modes
/mode switch reviewer Switch modes with name completion
/mode switch default  Restore the session's default model and OMP resources
/mode create reviewer Create a mode interactively
/mode help            Show the usage guide
```

The Bash tool command accepts `list`, `current`, `switch`, `create`, and `help` actions. OMP derives its `--help` usage from the tool schema:

```text
omp_mode --help
omp_mode list
omp_mode current
omp_mode switch reviewer
```

Start a single run in a mode without changing the saved selection:

```sh
omp --agentmode reviewer
```

`--agentmode` overrides `modes/.current` for one run. The HUD shows the active mode. Named modes inherit project skills (including `.omp/skills/`) and add their own skills without automatically loading global skills. Use `/mode switch default` to restore normal discovery.

With OMP installed, `npm run test:host` checks the first provider payload in a temporary profile without a live model.

## Ask OMP to create a role

Tell OMP what you need, for example:

> Help me design a reviewer mode. Use the code-review skill and my `@slow` model. Propose the AGENTS.md, model, skills, and MCP files first.

OMP must ask for missing requirements, show the complete proposed files, and wait for your explicit confirmation before calling `omp_mode create`. Saying “create a role” is not confirmation of the generated contents. After your confirmation, the create tool opens a final confirmation dialog; declining it writes nothing. Creation also fails closed in non-interactive sessions without a confirmation UI. Existing modes are never overwritten by create.

The tool accepts the role instructions, optional model selector, optional `.mcp.json` text, and skill names with `SKILL.md` contents. To revise a mode later, ask OMP to propose the changes and confirm before editing the files.

## Mode MCP configuration

A mode's `.mcp.json` uses OMP's standard format:

```json
{
  "mcpServers": {
    "github": {
      "type": "http",
      "url": "https://example.invalid/mcp"
    }
  }
}
```

Switching modes merges those servers into the current project's root `.mcp.json` under names like `omp-mode.reviewer.github`, then reloads MCP in the active OMP process. Existing project servers and unrelated JSON fields are preserved. On return to `default`, only the extension's unchanged managed entries are removed. If a managed entry was edited outside the extension, the switch stops and leaves that edit intact.

This is project-level state: sessions sharing OMP's active MCP manager can see the same MCP changes. OMP's `mcp.allowedServers` and `mcp.enableProjectConfig` settings still apply. If an allowed-server list is configured, include the generated name (for example `omp-mode.reviewer.github`). Remote MCP servers requiring interactive OAuth must be authorized with OMP's `/mcp add` or `/mcp reauth` flow first.

## Development

```sh
npm ci
npm run check
npm pack --dry-run
```

The check runs ESLint, TypeScript type checking, and focused behavior tests. The publish workflow runs the same checks for pushes and pull requests and gates tag publication on their success.
