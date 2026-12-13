export const MODE_HELP = `# OMP modes

A mode adds role instructions, one default model, skills, and project MCP servers to your existing OMP setup. The virtual **default** mode uses the model and resources already configured in OMP. Starting or listing modes creates no files.

## Commands

- /mode — show the current mode and available modes
- /mode list — list modes
- /mode switch <name> — switch modes with name completion; the HUD shows the active role
- /mode switch default — restore the session baseline
- /mode create <name> — interactively create a mode
- /mode help — show this guide
- omp_mode --help — show the schema-derived Bash tool command help
- omp --agentmode <name> — start this run in a mode without changing the saved selection

The model-callable omp_mode tool supports list, current, switch, create and help actions. OMP mounts it as a Bash command when tools.commands is enabled and Bash is active.

## Role files

Reserved .all/ shares files across custom roles only. Instructions and skills follow the role's; role models and same-name MCP servers take priority.

~/.omp/agent/modes/<name>/
  AGENTS.md                 Replaces global AGENTS.md; project instructions stay active
  default-models            One OMP model selector, such as provider/model or @slow
  .mcp.json                 Standard JSON with an mcpServers object
  skills/<skill>/SKILL.md   OMP skill files

All files except AGENTS.md are optional. Skill directories use OMP's standard one-level skills layout. Model priority: --model, role default-models, .all/default-models, current OMP model.

Named modes keep project skills and add their own skills/ directory. Global skills return when you switch to default.

## Ask OMP to create a mode

1. Say what you want the mode to do. Example: “Help me design a reviewer mode with the code-review skill and my @slow model.”
2. OMP must ask for missing details and show the proposed AGENTS.md, model selector, MCP servers, and skills.
3. OMP must ask you to confirm the complete plan before it calls omp_mode create. A request to create a mode is not itself confirmation. Do not write role files until you answer clearly that the proposal is approved.
4. The create tool shows one final confirmation dialog before writing. If the dialog is declined or no interactive UI is available, no files are written.

Example after reviewing the proposal: “Confirmed. Create the reviewer mode exactly as shown.”

## MCP behavior and notes

- A mode's MCP server definitions are merged into the current project's root .mcp.json under omp-mode.<mode>.<server> names. Existing server entries and unrelated JSON fields are preserved.
- Switching modes reloads the project's MCP configuration. Other OMP sessions sharing the active MCP manager can see the same project MCP changes.
- OMP's session MCP manager must expose disconnectAll and discoverAndConnect for an immediate reload. If it does not, the switch is rolled back with an error.
- Remote MCP servers that need interactive OAuth must first be authorized through OMP's /mcp add or /mcp reauth flow.
- Mode names use lowercase letters, digits, hyphens, and underscores. default is reserved.
`;
