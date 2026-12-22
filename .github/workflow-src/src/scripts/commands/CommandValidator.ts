import { VALID_COMMANDS } from './CommandType';

export interface ValidationResult {
  valid: boolean;
  error?: string;
}

export class CommandValidator {
  validate(cmd: string): ValidationResult {
    if (VALID_COMMANDS.includes(cmd)) {
      return { valid: true };
    }
    const error =
      `Lệnh không hợp lệ: ${cmd}\n` +
      'Các lệnh hỗ trợ: /po, /architect [new | choose <n> | combine <n>+<m>], /security, /devops [new | choose <n> | combine <n>+<m>], /dev [new | choose <n> | combine <n>+<m>], /tester, /qa, /auto, /merge, /help.\n' +
      'Gợi ý: kiểm tra lại dấu gạch chéo "/" ở đầu dòng và tên lệnh (không phân biệt hoa thường). Gọi /help để xem bảng lệnh đầy đủ.';
    return { valid: false, error };
  }
}
