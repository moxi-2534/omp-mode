import { createMode, previewModeFiles, type NewMode } from "./modes.js";

export interface ModeCreationConfirmation {
  hasUI: boolean;
  confirm(title: string, message: string): Promise<boolean>;
}

export async function createModeAfterConfirmation(
  agentDir: string,
  name: string,
  input: NewMode,
  confirmation: ModeCreationConfirmation,
): Promise<string[] | undefined> {
  if (!confirmation.hasUI) throw new Error("Mode creation requires an interactive confirmation dialog.");
  const files = previewModeFiles(name, input);
  const preview = files.map((file) => `--- ${file.path} ---\n${file.content}`).join("\n\n");
  if (!await confirmation.confirm(`Create OMP mode "${name}"?`, preview)) return undefined;
  return createMode(agentDir, name, input);
}
