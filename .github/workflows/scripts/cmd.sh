#!/usr/bin/env bash
set -euo pipefail

# Phan tich lenh tu noi dung file: dong dau tien co '/' o dau (sau khoang trang), chu thuong, kiem tra lenh hop le
parse_command() {
  local body="$1"
  local line cmd
  while IFS= read -r line; do
    # Bo khoang trang va kiem tra neu dong bat dau boi /
    cmd=$(printf '%s' "$line" | sed -E 's/^[[:space:]]+//; s/[[:space:]]+$//')
    if [[ "$cmd" == /* ]]; then
      printf '%s\n' "$cmd" | tr '[:upper:]' '[:lower:]'
      return 0
    fi
  done <<< "$body"
  return 1
}

# In chuoi tham so goc sau lenh (tat ca sau token lenh tren cung mot dong)
choose_args() {
  local cmd="$1"; shift || true
  printf '%s\n' "$*"
}

combine_args() {
  local cmd="$1"; shift || true
  printf '%s\n' "$*"
}

# Lay quyen cua nguoi dung: admin/maintain/write/triage/read; thoat neu co loi
author_permission() {
  local user="$1"
  gh api "repos/${GITHUB_REPOSITORY}/collaborators/${user}/permission" --jq .permission 2>/dev/null || {
    printf 'Loi: khong lay duoc quyen cho %s\n' "$user" >&2
    exit 1
  }
}

# Thoat 0 neu quyen la admin/maintain/write
is_write_user() {
  local user="$1" perm
  perm=$(author_permission "$user") || return 1
  case "$perm" in
    admin|maintain|write) return 0 ;;
    *) return 1 ;;
  esac
}

# Thoat 0 neu head.repo.full_name cua PR != GITHUB_REPOSITORY (PR fork)
is_fork_pr() {
  local number="$1"
  local full
  full=$(gh api "repos/${GITHUB_REPOSITORY}/pulls/${number}" --jq '.head.repo.full_name // ""' 2>/dev/null) || return 1
  [[ "$full" != "$GITHUB_REPOSITORY" ]]
}
