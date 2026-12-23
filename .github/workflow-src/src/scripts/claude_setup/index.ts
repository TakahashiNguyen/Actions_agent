import { ClaudeSetupOrchestrator } from './ClaudeSetupOrchestrator';

export { ConfigBlockReader } from './ConfigBlockReader';
export type { ConfigBlockReaderProps } from './ConfigBlockReader';
export { AcceptCommandMap } from './AcceptCommandMap';
export type { AcceptCommandMapProps } from './AcceptCommandMap';
export { PluginInstaller } from './PluginInstaller';
export type {
  PluginInstallerProps,
  PluginInstallResult,
} from './PluginInstaller';
export { SkillChecker } from './SkillChecker';
export type { SkillCheckerProps, SkillCheckResult } from './SkillChecker';
export { SetupResult } from './SetupResult';
export type { SetupResultProps } from './SetupResult';
export type { ClaudeSetupOrchestratorProps } from './ClaudeSetupOrchestrator';
export { ClaudeSetupOrchestrator } from './ClaudeSetupOrchestrator';


if (require.main === module) {
  const role = process.argv[2];
  if (!role) {
    console.error(
      'Usage: npx ts-node src/scripts/claude_setup/index.ts <role>',
    );
    process.exit(1);
  }

  (async () => {
    const orchestrator = new ClaudeSetupOrchestrator({ role });
    const result = await orchestrator.run();

    console.log(JSON.stringify(result.toJSON(), null, 2));

    if (!result.isSuccess()) {
      process.exit(1);
    }
  })();
}
