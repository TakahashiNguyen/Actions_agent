export class StateMarkerParser {
  private static readonly PREFIX = '<!-- sdlc-state:';
  private static readonly SUFFIX = '-->';

  extractJson(body: string): string | null {
    for (const line of body.split('\n')) {
      if (line.includes(StateMarkerParser.PREFIX)) {
        const start =
          line.indexOf(StateMarkerParser.PREFIX) +
          StateMarkerParser.PREFIX.length;
        const end = line.indexOf(StateMarkerParser.SUFFIX, start);
        if (end === -1) {
          return null;
        }
        return line.slice(start, end);
      }
    }
    return null;
  }

  swapMarker(body: string, json: string): string {
    const lines = body.split('\n');
    let replaced = false;
    const result = lines.map(line => {
      if (!replaced && line.includes(StateMarkerParser.PREFIX)) {
        replaced = true;
        return `${StateMarkerParser.PREFIX}${json}${StateMarkerParser.SUFFIX}`;
      }
      return line;
    });
    if (!replaced) {
      throw new Error('Lỗi: state comment không còn marker');
    }
    return result.join('\n');
  }
}
