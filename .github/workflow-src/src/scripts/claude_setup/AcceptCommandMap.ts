import { z } from 'zod';

const NonEmptyString = z.string().min(1);

export interface AcceptCommandMapProps {
  envValue?: string;
}

/**
 * Parse env `SDLC_PLUGIN_ACCEPT_COMMAND` ("p1:s1,p2:s2") thành map plugin → accept-command.
 */
export class AcceptCommandMap {
  private readonly map: Map<string, string>;

  constructor(props: AcceptCommandMapProps = {}) {
    const raw = props.envValue ?? process.env.SDLC_PLUGIN_ACCEPT_COMMAND ?? '';
    this.map = new Map<string, string>();

    if (!raw) {
      return;
    }

    for (const pair of raw.split(',')) {
      const trimmed = pair.trim();
      if (!trimmed || !trimmed.includes(':')) {
        continue;
      }
      const idx = trimmed.indexOf(':');
      const plugin = trimmed.slice(0, idx).trim();
      const command = trimmed.slice(idx + 1).trim();
      if (plugin && command) {
        this.map.set(plugin, command);
      }
    }
  }

  get(plugin: string): string | undefined {
    NonEmptyString.parse(plugin);
    return this.map.get(plugin);
  }

  has(plugin: string): boolean {
    NonEmptyString.parse(plugin);
    return this.map.has(plugin);
  }

  toJSON(): Record<string, string> {
    return Object.fromEntries(this.map);
  }
}
