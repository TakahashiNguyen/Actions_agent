import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

/**
 * PlantUML validator "thật" (quyết định Q6): chạy `java -jar plantuml.jar
 * -checkonly` trên mỗi file .puml, không chỉ grep @startuml/@enduml.
 * Fail-closed: thiếu jar, thiếu java, hoặc validator lỗi -> ok = false,
 * merge gate phải chặn.
 */
export interface PumlValidation {
  ok: boolean;
  /** Lỗi nguyên văn từ PlantUML (hoặc lỗi hạ tầng khi validator không chạy). */
  errors: string[];
}

export class PoPumlValidator {
  /** Preflight: mỗi @startuml phải có @enduml kèm (cân bằng cơ bản). */
  static structuralErrors(file: string, content: string): string[] {
    const starts = content.split('@startuml').length - 1;
    const ends = content.split('@enduml').length - 1;
    if (starts !== ends) {
      return [`${file}: thiếu cân bằng @startuml(${starts})/@enduml(${ends})`];
    }
    return [];
  }

  private static readFileSafe(file: string): string | null {
    try {
      return readFileSync(file, 'utf8');
    } catch {
      return null;
    }
  }

  /** Chạy `java -jar <jar> -checkonly <files...>`, trả về output lỗi. */
  private static runCheckOnly(
    files: string[],
    jarPath: string,
  ): Promise<string> {
    const argv = ['-jar', jarPath, '-checkonly', ...files];
    return new Promise((resolve, reject) => {
      execFile(
        'java',
        argv,
        { timeout: 120_000, maxBuffer: 4 * 1024 * 1024 },
        (error, stdout, stderr) => {
          // -checkonly in lỗi cú pháp ra stdout và exit code khác 0 khi có
          // lỗi. Thu thập cả hai; không throw ở tầng này (caller quyết định).
          const combined = [stdout, stderr]
            .filter(s => s !== '')
            .join('\n')
            .trim();
          if (error) {
            const detail = combined !== '' ? combined : error.message;
            // exit code khác 0 (kể cả không có text lỗi) -> fail-closed.
            reject(new Error(`plantuml -checkonly failed: ${detail}`));
            return;
          }
          resolve(combined);
        },
      );
    });
  }

  /** Validate tập file .puml. Fail-closed mọi trường hợp không kiểm được. */
  static async validate(
    files: string[],
    jarPath: string,
  ): Promise<PumlValidation> {
    if (files.length === 0) {
      return { ok: true, errors: [] };
    }
    // Fallback: node-plantuml vendor jar.
    let resolved = jarPath;
    if (resolved === '' || !existsSync(resolved)) {
      const fallback =
        'node_modules/.pnpm/node-plantuml@0.9.0/node_modules/node-plantuml/vendor/plantuml.jar';
      if (existsSync(fallback)) resolved = fallback;
    }
    if (resolved === '' || !existsSync(resolved)) {
      return {
        ok: false,
        errors: [`PlantUML validator không chạy được: thiếu jar '${jarPath}'.`],
      };
    }
    jarPath = resolved;
    const errors: string[] = [];
    for (const file of files) {
      const content = PoPumlValidator.readFileSafe(file);
      if (content === null) {
        errors.push(`${file}: không đọc được file.`);
        continue;
      }
      errors.push(...PoPumlValidator.structuralErrors(file, content));
    }
    if (errors.length > 0) {
      return { ok: false, errors };
    }
    try {
      const out = await PoPumlValidator.runCheckOnly(files, jarPath);
      if (out !== '') {
        return {
          ok: false,
          errors: out.split('\n').filter(l => l.trim() !== ''),
        };
      }
      return { ok: true, errors: [] };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return { ok: false, errors: [`PlantUML validator lỗi: ${message}`] };
    }
  }
}
