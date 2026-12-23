/**
 * Helpers (class-based theo quy ước repo) cho luồng PO: parse lệnh /po,
 * /po accept, feedback multi-line, marker blocker, naming nhánh.
 * Input là body comment issue (untrusted) — không gọi API, dễ test.
 * Quy tắc (chốt theo quyết định Q3/Q4):
 *  - Lệnh chỉ hợp lệ ngoài code fence và không nằm trong blockquote `>`.
 *  - `/po accept` chỉ khớp khi cả dòng (sau trim) đúng 2 token `/po accept`
 *    (case-insensitive); mention giữa câu hay trong fence/blockquote không tính.
 *  - Feedback `/po` hỗ trợ nội dung nhiều dòng ngay sau dòng lệnh.
 */
export interface BlockerMarkerResult {
  count: number;
  malformed: boolean;
}

export class PoComment {
  static readonly BOT_MARKER = '<!-- orchestra:po-bot -->';
  static readonly ACCEPTED_LABEL = 'po:accepted';
  static readonly WAITING_LABEL = 'po:waiting-for-feedback';

  /** Các dòng đủ điều kiện chứa lệnh: ngoài code fence, không phải blockquote. */
  static commandEligibleLines(body: string | null | undefined): string[] {
    const lines: string[] = [];
    let fence = false;
    for (const raw of (body ?? '').split('\n')) {
      const t = raw.trim();
      if (t.startsWith('```') || t.startsWith('~~~')) {
        fence = !fence;
        continue;
      }
      if (fence) {
        continue;
      }
      if (t.startsWith('>')) {
        continue;
      }
      lines.push(t);
    }
    return lines;
  }

  /** Comment có dòng lệnh /po hợp lệ (khởi tạo hoặc tiếp tục PO). */
  static hasPoCommand(body: string | null | undefined): boolean {
    return PoComment.commandEligibleLines(body).some(l =>
      /^\/po(?=\s|$)/i.test(l),
    );
  }

  /** Strict match /po accept: dòng standalone đúng `/po accept` sau trim. */
  static poAcceptRequested(body: string | null | undefined): boolean {
    return PoComment.commandEligibleLines(body).some(l => {
      const parts = l.split(/\s+/);
      return (
        parts.length === 2 &&
        parts[0].toLowerCase() === '/po' &&
        parts[1].toLowerCase() === 'accept'
      );
    });
  }

  /**
   * Feedback đi cùng /po trong comment: phần sau token /po của dòng lệnh +
   * các dòng tiếp theo cho đến dòng lệnh / khác; bỏ qua blockquote và fence.
   */
  static poFeedbackText(body: string | null | undefined): string {
    const collected: string[] = [];
    let fence = false;
    let started = false;
    for (const raw of (body ?? '').split('\n')) {
      const t = raw.trim();
      if (t.startsWith('```') || t.startsWith('~~~')) {
        fence = !fence;
        continue;
      }
      if (fence || t.startsWith('>')) {
        continue;
      }
      if (!started) {
        if (!/^\/po(?=\s|$)/i.test(t)) {
          continue;
        }
        const rest = t.slice(t.indexOf('/po') + 3).trim();
        started = true;
        if (rest !== '') {
          collected.push(rest);
        }
      } else if (/^\/[a-z]/i.test(t)) {
        break;
      } else {
        collected.push(t);
      }
    }
    return collected.join('\n').trim();
  }

  /**
   * Marker `<!-- po:open-blockers: N -->` trong 05-decision-and-questions.md.
   * Fail-closed: thiếu marker hoặc file trống -> malformed = true.
   */
  static parseBlockerMarker(content: string | null): BlockerMarkerResult {
    if (content === null || content === '') {
      return { count: 0, malformed: true };
    }
    const m = content.match(/<!--\s*po:open-blockers:\s*(\d+)\s*-->/);
    if (!m) {
      return { count: 0, malformed: true };
    }
    return { count: Number(m[1]), malformed: false };
  }

  /** Liệt kê các dòng còn chứa BLOCKER (để báo lên issue khi gate fail). */
  static openBlockerLines(content: string | null): string[] {
    if (content === null) {
      return [];
    }
    return content
      .split('\n')
      .filter(
        l =>
          l.trim() !== '' && /blocker/i.test(l) && !l.trim().startsWith('<!--'),
      );
  }

  /** Nhánh tích hợp của issue (contract chuẩn, thay thế `issue/<n>` cũ). */
  static integrationBranch(issue: number): string {
    return `issue-${issue}/integration`;
  }

  /** Nhánh làm việc riêng của PO (tạo từ nhánh integration). */
  static workingBranch(issue: number): string {
    return `issue-${issue}/po`;
  }

  /** Thư mục artifacts PO trên nhánh làm việc. */
  static docsDir(issue: number): string {
    return `docs/issues/issue-${issue}/po`;
  }
}
