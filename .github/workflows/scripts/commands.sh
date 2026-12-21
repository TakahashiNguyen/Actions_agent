#!/usr/bin/env bash
set -euo pipefail
#
# commands.sh — Phan tich & validate 12 lenh SDLC (/po, /architect, …, /help).
# Duoc source boi job parse va dispatch trong sdlc-dispatcher.yml.
# Khong in secret/token/API key. Tat ca tuong tac ghi (gh) do caller thuc hien.
#

# Danh sach 12 lenh hop le (lowercase).
VALID_COMMANDS=(
  /po /architect /security /devops /dev /tester /qa /auto
  /choose /combine /new /help
)

# Tra ve lenh dau tien tim thay tren mot line (bat dau boi '/', sau khi trim),
# dang chu thuong. Tra ve rc=1 neu khong co line nao bat dau boi /.
parse_command() {
  local body="$1" line cmd
  while IFS= read -r line || [[ -n "$line" ]]; do
    cmd=$(printf '%s' "$line" | sed -E 's/^[[:space:]]+//; s/[[:space:]]+$//')
    if [[ "$cmd" == /* ]]; then
      printf '%s\n' "$cmd" | tr '[:upper:]' '[:lower:]'
      return 0
    fi
  done <<< "$body"
  return 1
}

# Trich phan argument tren line chua lenh (sau ten lenh), dung cho /choose /combine /new.
# Tra ve chuoi argument (co the rong), rc=0.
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

# Kiem tra cmd co trong danh sach 12 lenh. rc=0 hop le; rc=1 + in loi/goi y neu khong.
validate_command() {
  local cmd="$1" v ok=1
  for v in "${VALID_COMMANDS[@]}"; do
    if [[ "$v" == "$cmd" ]]; then ok=0; break; fi
  done
  if [[ $ok -eq 0 ]]; then
    return 0
  fi
  printf 'Lenh khong hop le: %s\n' "$cmd"
  printf 'Cac lenh ho tro: /po, /architect, /security, /devops, /dev, /tester, /qa, /auto, /choose <n>, /combine <n>+<m>, /new [ye tuong], /help.\n'
  printf 'Goi y: kiem tra lai dau gach chieu "/" o dau dong va ten lenh (khong phan biet hoa thuong). Goi /help de xem bang lenh day du.\n'
  return 1
}

# In bang lenh day du (dung cho /help).
command_help() {
  cat <<'EOF'
Danh sach lenh SDLC (go vao comment issue, khong phan biet hoa thuong, phai bat dau dong):
  /po              - Chot yeu cau san pham (pha PO)
  /architect       - Thiet ke kien truc (pha Architect)
  /security        - Ra soat bao mat (pha Security)
  /devops          - Xac dinh stack va tao/cap nhat CI (pha DevOps)
  /dev             - Trien khai code solution (pha Dev)
  /tester          - Viet va chay test (pha Tester)
  /qa              - Review chat luong PR (pha QA)
  /auto            - Chay toan luong PO->...->QA, dung cho chon solution
  /auto --auto-pick - Bo qua cho chon, chon phuong an khuyen nghiep va chay tiep
  /choose <n>      - Giu PR phuong an n, dong cac PR phuong an khac, khong auto-merge
  /combine <n>+<m> - Tao PR ket hop n va m (branch sdlc/issue-<N>/combined), chay test/lint/review, dong PR cu
  /new [ye tuong]  - Tao solution thu 4 (ye tuong nguoi dung, hoac agent de xua neu de trong)
  /help            - Hien thi bang lenh nay
Luu note: chi nguoi co quyen write (OWNER/MEMBER/COLLABORATOR) moi kich hoat lenh.
EOF
}

# Quyen write cua tac gia comment: admin/maintain/write -> duoc phep.
author_permission() {
  local user="$1"
  gh api "repos/${GITHUB_REPOSITORY}/collaborators/${user}/permission" --jq .permission 2>/dev/null || {
    printf 'Loi: khong lay duoc quyen cho %s\n' "$user" >&2
    exit 1
  }
}

# Exit 0 neu user co quyen write (OWNER/MEMBER/COLLABORATOR).
is_write_user() {
  local user="$1" perm
  perm=$(author_permission "$user") || return 1
  case "$perm" in
    admin|maintain|write) return 0 ;;
    *) return 1 ;;
  esac
}
