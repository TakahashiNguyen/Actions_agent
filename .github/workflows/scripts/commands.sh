#!/usr/bin/env bash
set -euo pipefail
#
# commands.sh — Phân tích & validate 12 lệnh SDLC (/po, /architect, …, /help).
# Được source bởi job parse và dispatch trong sdlc-dispatcher.yml.
# Không in secret/token/API key. Tất cả tương tác ghi (gh) do caller thực hiện.
#

# Danh sách 12 lệnh hợp lệ (lowercase).
VALID_COMMANDS=(
  /po /architect /security /devops /dev /tester /qa /auto
  /choose /combine /new /help
)

# Tra về lệnh đầu tiên tìm thấy trên một line (bắt đầu bởi '/', sau khi trim),
# dạng chữ thường. Trả về rc=1 nếu không có line nào bắt đầu bởi /.
parse_command() {
  local body="$1" line cmd
  while IFS= read -r line || [[ -n "$line" ]]; do
    cmd=$(printf '%s' "$line" | sed -E 's/^[[:space:]]+//; s/[[:space:]]+$//')
    if [[ "$cmd" == /* ]]; then
      printf '%s\n' "${cmd%% *}" | tr '[:upper:]' '[:lower:]'
      return 0
    fi
  done <<< "$body"
  return 1
}

# Trích phần argument trên line chứa lệnh (sau tên lệnh), dùng cho /choose /combine /new.
# Trả về chuỗi argument (có thể rỗng), rc=0.
command_arg() {
  local body="$1" cmd="$2" line trimmed rest
  while IFS= read -r line || [[ -n "$line" ]]; do
    trimmed=$(printf '%s' "$line" | sed -E 's/^[[:space:]]+//; s/[[:space:]]+$//')
    if [[ "$trimmed" == "$cmd"* ]]; then
      rest=$(printf '%s' "$trimmed" | sed -E "s|^${cmd}[[:space:]]*||")
      printf '%s\n' "$rest"
      return 0
    fi
  done <<< "$body"
  printf '\n'
  return 0
}

# Kiểm tra cmd có trong danh sách 12 lệnh. rc=0 hợp lệ; rc=1 + in lỗi/gợi ý nếu không.
validate_command() {
  local cmd="$1" v ok=1
  for v in "${VALID_COMMANDS[@]}"; do
    if [[ "$v" == "$cmd" ]]; then ok=0; break; fi
  done
  if [[ $ok -eq 0 ]]; then
    return 0
  fi
  printf 'Lệnh không hợp lệ: %s\n' "$cmd"
  printf 'Các lệnh hỗ trợ: /po, /architect, /security, /devops, /dev, /tester, /qa, /auto, /choose <n>, /combine <n>+<m>, /new [ý tưởng], /help.\n'
  printf 'Gợi ý: kiểm tra lại dấu gạch chéo "/" ở đầu dòng và tên lệnh (không phân biệt hoa thường). Gọi /help để xem bảng lệnh đầy đủ.\n'
  return 1
}

# In bảng lệnh đầy đủ (dùng cho /help).
command_help() {
  cat <<'EOF'
Danh sách lệnh SDLC (gõ vào comment issue, không phân biệt hoa thuong, phải bắt đầu dòng):
  /po              - Chốt yêu cầu sản phẩm (pha PO)
  /po [cập nhật từ người dùng] để bổ sung thông tin làm rõ trước khi chuyển role khác
  /architect       - Thiết kế kiến trúc (pha Architect)
  /security        - Ra soát bảo mật (pha Security)
  /devops          - Xác định stack và tạo/cập nhật CI (pha DevOps)
  /dev             - Triển khai code solution (pha Dev)
  /tester          - Viết và chạy test (pha Tester)
  /qa              - Review chat lượng PR (pha QA)
  /auto            - Chạy toàn luồng PO->...->QA, dùng cho chọn solution
  /auto --auto-pick - Bỏ qua chọn, chọn phương án khuyến nghị và chạy tiếp
  /choose <n>      - Giữ PR phương án n, đóng các PR phương án khác, không auto-merge
  /combine <n>+<m> - Tạo PR kết hợp n và m (branch sdlc/issue-<N>/combined), chạy test/lint/review, đóng PR cũ
  /new [ý tưởng]   - Tạo solution thứ 4 (ý tưởng người dùng, hoặc agent để xóa nếu để trống)
  /help            - Hiển thị bảng lệnh này
Ghi chú: chỉ người có quyền write (OWNER/MEMBER/COLLABORATOR) mới kích hoạt lệnh.
EOF
}

# Quyền viết của tác giả comment: admin/maintain/write -> được phép.
author_permission() {
  local user="$1"
  gh api "repos/${GITHUB_REPOSITORY}/collaborators/${user}/permission" --jq .permission 2>/dev/null || {
    printf 'Lỗi: không lấy được quyền cho %s\n' "$user" >&2
    exit 1
  }
}

# Exit 0 nếu user có quyền write (OWNER/MEMBER/COLLABORATOR).
is_write_user() {
  local user="$1" perm
  perm=$(author_permission "$user") || return 1
  case "$perm" in
    admin|maintain|write) return 0 ;;
    *) return 1 ;;
  esac
}
