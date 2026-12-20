#!/usr/bin/env bash
set -euo pipefail

# Parse command from file body: first line with '/' at start (after whitespace), lowercase, check if valid command
parse_command() {
  local body="$1"
  local line cmd
  while IFS= read -r line; do
    # Trim whitespace and check if line starts with /
    cmd=$(printf '%s' "$line" | sed -E 's/^[[:space:]]+//; s/[[:space:]]+$//')
    if [[ "$cmd" == /* ]]; then
      printf '%s\n' "$cmd" | tr '[:upper:]' '[:lower:]'
      return 0
    fi
  done <<< "$body"
  return 1
}

# Print the raw argument string after the command (everything after the command token on the same line)
choose_args() {
  local cmd="$1"; shift || true
  printf '%s\n' "$*"
}

combine_args() {
  local cmd="$1"; shift || true
  printf '%s\n' "$*"
}

# Get permission for user: admin/maintain/write/triage/read; exit nonzero on error
author_permission() {
  local user="$1"
  gh api "repos/${GITHUB_REPOSITORY}/collaborators/${user}/permission" --jq .permission 2>/dev/null || {
    printf 'Error: cannot get permission for %s\n' "$user" >&2
    exit 1
  }
}

# Exit 0 if permission is admin/maintain/write
is_write_user() {
  local user="$1" perm
  perm=$(author_permission "$user") || return 1
  case "$perm" in
    admin|maintain|write) return 0 ;;
    *) return 1 ;;
  esac
}

# Exit 0 if PR head.repo.full_name != GITHUB_REPOSITORY (fork PR)
is_fork_pr() {
  local number="$1"
  local full
  full=$(gh api "repos/${GITHUB_REPOSITORY}/pulls/${number}" --jq '.head.repo.full_name // ""' 2>/dev/null) || return 1
  [[ "$full" != "$GITHUB_REPOSITORY" ]]
}