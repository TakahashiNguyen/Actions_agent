/**
 * Gate pre-merge (fail-closed): kiểm tra marker BLOCKER + PlantUML validator.
 * Được PoFlow gọi trước khi tạo PR /po accept.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

import { type BlockerMarkerResult, PoComment } from './PoComment';
import type { PoMergeGate } from './PoFlow';
import { PoPumlValidator } from './PoPumlValidator';

export class PoFlowGate {
  /**
   * Kiểm tra gate trước merge: file quyết định tồn tại, marker BLOCKER = 0, PlantUML pass.
   * Fail-closed: bất kỳ lỗi nào cũng chặn merge.
   */
  static async preMergeGate(docs: string): Promise<PoMergeGate> {
    const decisionPath = path.join(docs, '05-decision-and-questions.md');
    const content = this.readDocFile(decisionPath);
    if (content === null) {
      return {
        ok: false,
        reason: `Thiếu \`${decisionPath}\` trên nhánh PO.`,
      };
    }
    const marker: BlockerMarkerResult = PoComment.parseBlockerMarker(content);
    if (marker.malformed === true || marker.count > 0) {
      const open = PoComment.openBlockerLines(content);
      return {
        ok: false,
        reason:
          marker.malformed === true
            ? `Marker \`<!-- po:open-blockers: N -->\` sai/thiếu (fail-closed).`
            : `Còn ${marker.count} BLOCKER: ${open.slice(0, 20).join(' | ') || '(liệt kê trong file)'}`,
      };
    }
    const pumlFiles = this.listDocFiles(docs)
      .filter(f => f.endsWith('.puml'))
      .map(f => path.join(docs, f));
    const jar = process.env.PLANTUML_JAR ?? '';
    const puml = await PoPumlValidator.validate(pumlFiles, jar);
    if (!puml.ok) {
      return {
        ok: false,
        reason: `PlantUML validator chặn merge (fail-closed):\n${puml.errors.map(e => `- ${e}`).join('\n')}`,
      };
    }
    return { ok: true, reason: '' };
  }

  /** Liệt kê file trong thư mục (recursive), null nếu không có. */
  private static listDocFiles(dir: string): string[] {
    try {
      const entries = fs.readdirSync(dir, { recursive: true });
      return entries.map(String);
    } catch {
      return [];
    }
  }

  private static readDocFile(file: string): string | null {
    try {
      return fs.readFileSync(file, 'utf8');
    } catch {
      return null;
    }
  }
}
