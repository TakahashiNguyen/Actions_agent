export class CommandArgumentExtractor {
  extractArgument(body: string, cmd: string): string {
    const lines = body.split('\n');
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed.startsWith(cmd)) {
        return trimmed.slice(cmd.length).trimStart();
      }
    }
    return '';
  }
}
