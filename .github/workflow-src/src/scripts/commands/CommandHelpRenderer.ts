export class CommandHelpRenderer {
  render(): string {
    return `Danh sách lệnh SDLC (gõ vào comment issue, không phân biệt hoa thường, phải bắt đầu dòng):
  /po              - Chốt yêu cầu sản phẩm (pha PO)
  /po [cập nhật từ người dùng] để bổ sung thông tin làm rõ trước khi chuyển role khác
  /po accept - Chốt PO (chỉ user quyền write); chỉ chạy khi 0 BLOCKER và .puml hợp lệ
  /po <feedback> - tiếp tục cập nhật PO (feedback nhiều dòng; sau po:accepted bị khóa)
  /architect       - Thiết kế kiến trúc (pha Architect)
  /architect new   - Kiến trúc đề xuất solution mới (có cơ chế đề xuất của Architect)
  /architect choose <n> - Chọn PR phương án n (có cơ chế đề xuất của Architect)
  /architect combine <n>+<m> - Kết hợp PR n và m (có cơ chế đề xuất của Architect)
  /security        - Ra soát bảo mật (pha Security)
  /devops          - Xác định stack và tạo/cập nhật CI (pha DevOps)
  /devops new      - DevOps đề xuất solution mới (có cơ chế đề xuất của DevOps)
  /devops choose <n> - Chọn PR phương án n (có cơ chế đề xuất của DevOps)
  /devops combine <n>+<m> - Kết hợp PR n và m (có cơ chế đề xuất của DevOps)
  /dev             - Triển khai code solution (pha Dev)
  /dev new         - Dev đề xuất solution mới (có cơ chế đề xuất của Dev)
  /dev choose <n> - Chọn PR phương án n (có cơ chế đề xuất của Dev)
  /dev combine <n>+<m> - Kết hợp PR n và m (có cơ chế đề xuất của Dev)
  /tester          - Viết và chạy test (pha Tester)
  /qa              - Review chất lượng PR (pha QA)
  /auto            - Chạy toàn luồng PO->...->QA, dùng cho chọn solution
  /auto --auto-pick - Bỏ qua chọn, chọn phương án khuyến nghị và chạy tiếp
  /merge           - Tạo PR từ nhánh issue-<N>/integration vào base branch (merge_base_branch trong config, hoặc default_branch), đóng các solution PR, không auto-merge
  /help            - Hiển thị bảng lệnh này
Ghi chú: chỉ người có quyền write (OWNER/MEMBER/COLLABORATOR) mới kích hoạt lệnh.`;
  }
}
