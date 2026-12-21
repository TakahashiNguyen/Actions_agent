#!/usr/bin/env bash
set -euo pipefail

# Phân tích lệnh từ nội dung file: dòng đầu tiên có '/' ở đầu (sau khoảng trắng), chữ thường, kiểm tra lệnh hợp lệ
parse_command() {
  local body="$1"
  local line cmd
  while IFS= read -r line; do
    # Bỏ khoảng trắng và kiểm tra nếu dòng bắt đầu bởi /
    cmd=$(printf '%s' "$line" | sed -E 's/^[[:space:]]+//; s/[[:space:]]+$//')
    if [[ "$cmd" == /* ]]; then
      printf '%s\n' "$cmd" | tr '[:upper:]' '[:lower:]'
      return 0
    fi
  done <<< "$body"
  return 1
}

# In chuỗi tham số gốc sau lệnh (tất cả sau token lệnh trên cùng một dòng)
choose_args() {
  local cmd="$1"; shift || true
  printf '%s\n' "$*"
}

combine_args() {
  local cmd="$1"; shift || true
  printf '%s\n' "$*"
}

# Lấy quyền của người dùng: admin/maintain/write/triage/read; thoát nếu có lỗi
author_permission() {
  local user="$1"
  gh api "repos/${GITHUB_REPOSITORY}/collaborators/${user}/permission" --jq .permission 2>/dev/null || {
    printf 'Lỗi: không lấy được quyền cho %s\n' "$user" >&2
    exit 1
  }
}

# Thoát 0 nếu quyền là admin/maintain/write
is_write_user() {
  local user="$1" perm
  perm=$(author_permission "$user") || return 1
  case "$perm" in
    admin|maintain|write) return 0 ;;
    *) return 1 ;;
  esac
}

# Thoát 0 nếu head.repo.full_name của PR != GITHUB_REPOSITORY (PR fork)
is_fork_pr() {
  local number="$1"
  local full
  full=$(gh api "repos/${GITHUB_REPOSITORY}/pulls/${number}" --jq '.head.repo.full_name // ""' 2>/dev/null) || return 1
  [[ "$full" != "$GITHUB_REPOSITORY" ]]
}
