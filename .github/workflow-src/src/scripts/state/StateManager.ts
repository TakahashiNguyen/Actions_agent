import { existsSync, readFileSync } from 'node:fs';
import type { GhApiLike } from './GhApiClient';
import { GhApiClient } from './GhApiClient';
import { StateFallback } from './StateFallback';
import { StateMarkerParser } from './StateMarkerParser';
import type { StateProps } from './StateModels';
import { StateSchemaValidator } from './StateSchemaValidator';

interface GhComment {
  id?: number;
  user?: { login?: string };
  body?: string;
}

const BOT_LOGIN = 'github-actions[bot]';
const MARKER = '<!-- sdlc-state:';

export class StateManager {
  private readonly gh: GhApiLike;
  private readonly parser: StateMarkerParser;
  private readonly validator: StateSchemaValidator;
  private readonly fallback: StateFallback;

  constructor(gh?: GhApiLike) {
    this.gh = gh ?? new GhApiClient();
    this.parser = new StateMarkerParser();
    this.validator = new StateSchemaValidator();
    this.fallback = new StateFallback(this.gh);
  }

  async stateCommentId(issue?: number): Promise<string> {
    const { repository, issueNumber } = this.requireEnv(issue);
    let comments: GhComment[];
    try {
      const raw = await this.gh.listComments(repository, issueNumber);
      comments = JSON.parse(raw) as GhComment[];
    } catch {
      return '';
    }
    const cid = this.findStateCommentId(comments);
    return cid !== undefined ? String(cid) : '';
  }

  async stateLoad(issue?: number): Promise<StateProps> {
    const { repository, issueNumber } = this.requireEnv(issue);
    let comments: GhComment[];
    try {
      const raw = await this.gh.listComments(repository, issueNumber);
      comments = JSON.parse(raw) as GhComment[];
    } catch {
      throw new Error(
        `Lỗi: không liệt kê được comment của issue ${issueNumber}`,
      );
    }

    const cid = this.findStateCommentId(comments);
    const body =
      cid !== undefined ? (comments.find(c => c.id === cid)?.body ?? '') : '';

    if (!body) {
      return await this.fallback.build(repository, issueNumber);
    }

    const stateJson = this.parser.extractJson(body);
    if (stateJson === null) {
      return await this.fallback.build(repository, issueNumber);
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(stateJson);
    } catch {
      return await this.fallback.build(repository, issueNumber);
    }

    const result = this.validator.validate(parsed);
    if (!result.success) {
      process.stderr.write(
        'Cảnh báo: state JSON không khớp schema SDLC, dùng fallback labels + PR\n',
      );
      return await this.fallback.build(repository, issueNumber);
    }

    return result.data as StateProps;
  }

  async stateSave(input: string, issue?: number): Promise<void> {
    const { repository, issueNumber } = this.requireEnv(issue);

    let raw: string;
    if (existsSync(input)) {
      raw = readFileSync(input, 'utf8');
    } else {
      const trimmed = input.trim();
      if (!trimmed.startsWith('{')) {
        throw new Error(`Lỗi: không tìm thấy file state ${input}`);
      }
      raw = input;
    }

    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      throw new Error('Lỗi: JSON không hợp lệ, từ chối ghi state');
    }

    if (!this.validator.isValid(json)) {
      throw new Error('Lỗi: state JSON không khớp schema SDLC, từ chối ghi');
    }

    let comments: GhComment[];
    try {
      const rawComments = await this.gh.listComments(repository, issueNumber);
      comments = JSON.parse(rawComments) as GhComment[];
    } catch {
      throw new Error(
        `Lỗi: không liệt kê được comment của issue ${issueNumber}`,
      );
    }

    const cid = this.findStateCommentId(comments);
    const compact = JSON.stringify(json);

    if (cid !== undefined) {
      const comment = comments.find(c => c.id === cid);
      const body = comment?.body ?? '';
      let newBody: string;
      try {
        newBody = this.parser.swapMarker(body, compact);
      } catch {
        throw new Error(`Lỗi: state comment ${cid} không còn marker`);
      }
      await this.gh.updateComment(repository, cid, newBody);
    } else {
      await this.gh.createComment(
        repository,
        issueNumber,
        `<!-- sdlc-state:${compact}-->`,
      );
    }
  }

  /**
   * Đăng `output` + marker state thành 1 comment duy nhất của bot:
   * PATCH comment state cũ nếu có, không thì tạo comment mới.
   * Dùng cho job dispatch (vd /po) tránh tạo 2 comment riêng biệt.
   */
  async postWithState(
    output: string,
    state: StateProps,
    issue?: number,
  ): Promise<void> {
    const { repository, issueNumber } = this.requireEnv(issue);
    const compact = JSON.stringify(state);

    let comments: GhComment[];
    try {
      const rawComments = await this.gh.listComments(repository, issueNumber);
      comments = JSON.parse(rawComments) as GhComment[];
    } catch {
      throw new Error(
        `Lỗi: không liệt kê được comment của issue ${issueNumber}`,
      );
    }

    const cid = this.findStateCommentId(comments);
    const body = `${output}\n\n<!-- sdlc-state:${compact}-->\n`;

    if (cid !== undefined) {
      await this.gh.updateComment(repository, cid, body);
    } else {
      await this.gh.createComment(repository, issueNumber, body);
    }
  }

  private requireEnv(issue?: number): {
    repository: string;
    issueNumber: number;
  } {
    const repository = process.env.GITHUB_REPOSITORY;
    if (!repository) {
      throw new Error('Lỗi: GITHUB_REPOSITORY bắt buộc');
    }
    let issueNumber = issue;
    if (issueNumber === undefined) {
      const raw = process.env.SDLC_ISSUE_NUMBER;
      if (!raw) {
        throw new Error(
          'Lỗi: SDLC_ISSUE_NUMBER (issue chưa có state comment) bắt buộc',
        );
      }
      issueNumber = Number(raw);
    }
    if (!Number.isInteger(issueNumber) || issueNumber <= 0) {
      throw new Error('Lỗi: SDLC_ISSUE_NUMBER phải là số nguyên dương');
    }
    return { repository, issueNumber };
  }

  /** Lấy state mới nhất: comment bot chứa marker CUỐI cùng trong issue. */
  private findStateCommentId(comments: GhComment[]): number | undefined {
    let cid: number | undefined;
    for (const c of comments) {
      if (
        c.user?.login === BOT_LOGIN &&
        typeof c.body === 'string' &&
        c.body.includes(MARKER)
      ) {
        cid = c.id;
      }
    }
    return cid;
  }
}
