<p align="center">
  <img src="assets/omp-mode.gif" width="100%" alt="omp-mode：输入 /mode switch reviewer，像素机器人举起放大镜；切回 default 后放下放大镜">
</p>

<p align="center"><strong>在 Oh My Pi 里切换角色，保留仓库的规则和技能。</strong></p>

<p align="center">
  <a href="README.md">English</a> · <b>简体中文</b> &nbsp; / &nbsp;
  <a href="#快速上手">快速上手</a> · <a href="#终端演示">终端演示</a> · <a href="#角色文件">角色文件</a> · <a href="#命令速查">命令速查</a>
</p>

## 快速上手

使用 [Oh My Pi](https://github.com/can1357/oh-my-pi) **19.1.1 或更高版本**安装扩展，然后打开新会话：

```sh
omp install git:github.com/moxi-2534/omp-mode
omp
```

已经克隆了仓库？也可以在仓库根目录执行 `omp install .` 安装本地版本。

### 创建一个代码审查角色

1. 输入 `/mode create reviewer`，在编辑器里写下审查要求：

   > 审查当前改动，按严重程度列出缺陷。每项给出文件、行号和能触发问题的例子。不要修改文件。

2. 模型留空表示继承，也可以填 `@slow` 等模型选择器。检查并确认要创建的文件。
3. 输入 `/mode switch rev`，按 **Tab** 补全，再按 **Enter**。底部状态栏会显示 `Mode: reviewer`。

**以后也用这个角色**：`/mode switch reviewer` 会把选择保存到 `modes/.current`。**只用这一次**：从终端指定启动角色，不改保存的选择：

```sh
omp --agentmode reviewer
```

输入 `/mode switch default` 即可恢复原有配置。`default` 代表你现有的 OMP 环境，首次启动不会创建预设角色或配置文件。

## 终端演示

这段 39 秒的动画从安装开始，演示如何让 Agent 分别为审查员和写作者编写指令与技能，确认后再切换角色。右侧的机器人只在动画里标记当前角色。

![确认创建两个角色后，用 /mode switch 从带有 diff-check 技能的 reviewer 切到带有 release-notes 技能的 writer，最后切回 default](assets/walkthrough.zh-CN.gif)
## 角色文件

可手动创建 `~/.omp/agent/modes/.all/`，供所有自定义角色共享。它不能单独选择，`default` 不加载它。共享指令和技能追加在角色之后，MCP 服务按名称合并（同名时角色优先），仅当角色没指定模型时才使用共享模型。

角色默认放在 `~/.omp/agent/modes/`。使用配置档或设置了 `PI_CODING_AGENT_DIR` 时，以当前 agent 目录为准。

```text
reviewer/
├── AGENTS.md
├── default-models
├── skills/code-review/SKILL.md
└── .mcp.json
```

| 文件 | 切到自定义角色 | 切回 `default` |
| --- | --- | --- |
| `AGENTS.md` | 替换全局指令。缺少该文件时也不加载全局指令。 | 恢复全局指令。 |
| `default-models` | 优先级：`--model`（含 Multica）> 角色 > `.all` > OMP 当前模型。 | 恢复会话开始时的模型。 |
| `skills/` | 加载仓库技能和角色技能，排除全局技能。 | 恢复常规技能发现。 |
| `.mcp.json` | 把角色的 MCP 服务合并到项目配置。 | 只移除由扩展管理且未经外部修改的条目。 |

仓库的 `AGENTS.md`、`.omp/skills/` 下的技能、现有工具和 OMP 策略始终生效。角色指令不会改变工具权限。

## 命令速查

| 在 OMP 中输入 | 作用 |
| --- | --- |
| `/mode` | 查看当前角色和所有可用角色。 |
| `/mode list` | 列出角色。 |
| `/mode create <name>` | 交互式创建角色。 |
| `/mode switch <name>` | 切换并保存选择，支持角色名补全。 |
| `/mode help` | 打开内置使用指南。 |

### 让 OMP 帮你写角色文件

> 帮我设计一个 reviewer 角色，使用我的 `@slow` 模型，配一个代码审查技能。先展示所有文件的完整内容，等我确认后再创建。

OMP 必须先问清缺失的信息，等你明确批准完整方案后才能调用 `omp_mode create`。工具还会弹出最终确认框。拒绝确认或会话没有交互界面时，不会写入文件。创建操作不会覆盖已有角色。后续修改时，也可以要求 OMP 先展示变更再动手。

<details>
<summary><strong>在 Bash 中使用 omp_mode 工具</strong></summary>

当 Bash 可用且已启用 `tools.commands` 时，OMP 会将模型可调用的工具挂载为 Bash 命令。用 `omp_mode --help` 查看参数，用 `omp_mode help` 查看使用指南。

```sh
omp_mode list
omp_mode current
omp_mode switch reviewer
```

`create` 接受角色指令、可选的模型选择器、MCP 配置，以及技能名和对应的 `SKILL.md` 内容。

</details>

<details>
<summary><strong>配置项目 MCP 服务</strong></summary>

在 `reviewer/.mcp.json` 中使用 OMP 标准格式，将示例地址换成你的服务地址：

```json
{
  "mcpServers": {
    "github": { "type": "http", "url": "https://example.invalid/mcp" }
  }
}
```

切换到 `reviewer` 后，扩展会在项目根目录的 `.mcp.json` 中加入 `omp-mode.reviewer.github` 并刷新 MCP。已有服务和无关字段会保留。如果你在扩展外修改了托管条目，角色切换会停止，保留你的修改。

**影响范围是整个项目**：即使用 `--agentmode` 启动，共享 MCP 管理器的会话也可能看到变更。`mcp.enableProjectConfig` 和 `mcp.allowedServers` 仍然生效。如有允许列表，请加入生成的服务名。需要交互式 OAuth 的服务，请先通过 `/mcp add` 或 `/mcp reauth` 授权。

</details>

<details>
<summary><strong>开发与验证</strong></summary>

```sh
npm ci
npm run check
npm pack --dry-run
```

`check` 运行 ESLint、TypeScript 和行为测试。安装 OMP 后，还可运行 `npm run test:host`，在临时配置中检查首次模型请求，无需连接真实模型。

</details>

---

[MIT 许可证](LICENSE) · [持续集成](https://github.com/moxi-2534/omp-mode/actions/workflows/publish.yml) · [反馈问题](https://github.com/moxi-2534/omp-mode/issues)
