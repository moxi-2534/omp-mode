# @moxi-2534/omp-mode

[English](README.md) | 简体中文

一个用于 OMP 的模式与角色管理扩展。它在保留 OMP 现有工具、策略、项目指令和全局配置的基础上，按需切换模型、角色指令、技能和项目级 MCP 服务。

## 安装

```sh
omp install @moxi-2534/omp-mode
```

也可以在仓库目录中安装本地版本：

```sh
omp install .
```

扩展要求 OMP 19.1.1 或更高版本。安装后提供 `/mode` 命令和 `omp_mode` 工具。当 `tools.commands` 已启用且 Bash 可用时，可在 Bash 中调用 `omp_mode <action> ...`。

## 模式

虚拟模式 `default` 代表当前 OMP 配置。它立即可用，不会创建模式目录、预设角色或配置文件。切回 `default` 时会恢复会话开始时记录的模型，并且只移除此扩展管理的 MCP 条目。

需要不同角色时再创建模式。模式目录位于当前 OMP agent 目录下，通常是 `~/.omp/agent/modes/`；使用配置档或 `PI_CODING_AGENT_DIR` 时，以当前 agent 目录为准：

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

`AGENTS.md`、`default-models`、`.mcp.json` 和 `skills/` 都是可选项：

- 角色的 `AGENTS.md` 替换全局 `AGENTS.md`，保留仓库指令。角色缺少该文件时不加载全局指令；切回 `default` 恢复。
- `default-models` 写一个 OMP 模型选择器，例如 `anthropic/claude-sonnet-4-6` 或 `@slow`。省略时，进入模式会沿用当前模型。
- 技能采用 OMP 的 `skills/<name>/SKILL.md` 目录结构。
- 模式选择会保存在 `modes/.current` 中。

## 命令

```text
/mode                 显示当前模式和可用模式
/mode list            列出模式
/mode switch reviewer 切换模式，支持角色名补全
/mode switch default  恢复会话默认模型和 OMP 资源
/mode create reviewer 交互式创建模式
/mode help            显示使用说明
```

Bash 工具命令提供 `list`、`current`、`switch`、`create` 和 `help` 操作。OMP 会根据工具 schema 生成 `--help`：

```text
omp_mode --help
omp_mode list
omp_mode current
omp_mode switch reviewer
```

只让这一次启动进入某个模式，且不改变已保存的选择：

```sh
omp --agentmode reviewer
```

`--agentmode` 仅在本次启动时覆盖 `modes/.current`。HUD 显示当前角色。自定义角色继承仓库技能（包括 `.omp/skills/`），叠加角色自身的技能，不自动加载全局技能。用 `/mode switch default` 恢复常规发现。

安装 OMP 后可运行 `npm run test:host`，在临时配置下检查首次模型请求内容，无需连接真实模型。

## 让 OMP 创建角色

可以这样描述需求：

> 帮我设计一个 reviewer 模式，使用 code-review 技能和 `@slow` 模型。先提出完整的 AGENTS.md、模型、技能和 MCP 文件方案。

创建前，OMP 必须询问缺失的需求，展示所有拟创建文件的完整内容，并等待你明确确认后再调用 `omp_mode create`。仅仅说“创建一个角色”不代表你已确认具体文件内容。确认后，创建工具还会弹出最后一次确认；拒绝后不会写入任何文件。没有交互确认界面的会话会安全地拒绝创建。创建操作不会覆盖已有模式。

创建工具接受角色指令、可选模型选择器、可选 `.mcp.json` 内容，以及一个或多个技能名和对应 `SKILL.md` 内容。后续修改模式文件时，也应先让 OMP 提出变更并在确认后执行。

## 模式 MCP 配置

模式的 `.mcp.json` 使用 OMP 标准格式：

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

切换模式时，这些服务会合并到当前项目根目录的 `.mcp.json`，并使用 `omp-mode.reviewer.github` 这样的名称，然后在当前 OMP 进程中立即刷新 MCP。已有项目服务和无关 JSON 字段会保留。切回 `default` 时，只删除扩展记录且内容未被改动的托管条目。如果某个托管条目被外部修改，切换会停止并保留该修改。

这是项目级配置：共享 OMP MCP manager 的会话都可能看到这组 MCP 变更。OMP 的 `mcp.allowedServers` 和 `mcp.enableProjectConfig` 设置仍然生效。若设置了允许列表，请加入生成的服务名，例如 `omp-mode.reviewer.github`。需要交互式 OAuth 的远程 MCP 服务，应先通过 OMP 的 `/mcp add` 或 `/mcp reauth` 完成授权。

## 开发

```sh
npm ci
npm run check
npm pack --dry-run
```

检查会运行 ESLint、TypeScript 类型检查和针对行为的测试。发布工作流会在 push 和 pull request 时执行相同检查，并要求 tag 发布先通过检查。
