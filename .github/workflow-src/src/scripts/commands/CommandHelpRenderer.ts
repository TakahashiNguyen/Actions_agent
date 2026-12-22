export class CommandHelpRenderer {
  render(): string {
    return `Danh sách lệnh SDLC (gõ vào comment issue, không phân biệt hoa thường, phải bắt đầu dòng):
  /po              - Chốt yêu cầu sản phẩm (pha PO)
  /po [cập nhật từ người dùng] để bổ sung thông tin làm rõ trước khi chuyển role khác
  /architect       - Thiết kế kiến trúc (pha Architect)
  /security        - Ra soát bảo mật (pha Security)
  /devops          - Xác định stack và tạo/cập nhật CI (pha DevOps)
  /dev             - Triển khai code solution (pha Dev)
  /tester          - Viết và chạy test (pha Tester)
  /qa              - Review chất lượng PR (pha QA)
  /auto            - Chạy toàn luồng PO->...->QA, dùng cho chọn solution
  /auto --auto-pick - Bỏ qua chọn, chọn phương án khuyến nghị và chạy tiếp
  /choose <n>      - Giữ PR phương án n, đóng các PR phương án khác, không auto-merge
  /combine <n>+<m> - Tạo PR kết hợp n và m (branch sdlc/issue-<N>/combined), chạy test/lint/review, đóng PR cũ
  /new [ý tưởng]   - Tạo solution thứ 4 (ý tưởng người dùng, hoặc agent để xóa nếu để trống)
  /merge           - Tạo PR từ nhánh issue/<N> vào base branch (merge_base_branch trong config, hoặc default_branch), đóng các solution PR, không auto-merge
  /help            - Hiển thị bảng lệnh này
Ghi chú: chỉ người có quyền write (OWNER/MEMBER/COLLABORATOR) mới kích hoạt lệnh.`;
  }
}
