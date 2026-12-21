import * as z from 'zod';

export interface ArgsExtractorProps {
  cmd: string;
  args: string[];
}

export const ArgsExtractorSchema = z.object({
  cmd: z.string().min(1),
  args: z.array(z.string()),
});

// In chuỗi tham số gốc sau lệnh (tất cả các token sau token lệnh trên cùng
// một dòng), ghép bằng khoảng trắng. Giữ tương đương với `choose_args` và
// `combine_args` trong cmd.sh (cả hai in "$*" sau shift).
export class ArgsExtractor {
  private readonly cmd: string;
  private readonly args: string[];

  constructor(props: ArgsExtractorProps) {
    const parsed = ArgsExtractorSchema.parse(props);
    this.cmd = parsed.cmd;
    this.args = parsed.args;
  }

  chooseArgs(): string {
    return this.args.join(' ');
  }

  combineArgs(): string {
    return this.args.join(' ');
  }
}
