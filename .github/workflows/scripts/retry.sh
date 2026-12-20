#!/usr/bin/env bash
set -euo pipefail

# Retry with exponential backoff + jitter, max max_attempts tries.
# Retry based on exit code only (no 429/5xx distinction).
# Usage: with_retry <max_attempts> <base_seconds> <cmd...>
# When a API call needs Retry-After, the caller should use a lower max_attempts
# and handle that separately.

with_retry() {
  local max_attempts="$1" base_seconds="$2"
  shift 2
  local attempt=1 rc=0
  local cmd=("$@")
  while (( attempt <= max_attempts )); do
    if "${cmd[@]}"; then
      printf 'Success on attempt %d\n' "$attempt" >&2
      return 0
    fi
    rc=$?
    (( attempt++ ))
    if (( attempt > max_attempts )); then
      break
    fi
    # exponential backoff: base, 2*base, 4*base, ... capped at 30, plus jitter 0..2s
    local backoff=$(( base_seconds * (1 << (attempt - 2)) ))
    (( backoff > 30 )) && backoff=30
    local jitter=$(( RANDOM % 3 ))
    local total=$(( backoff + jitter ))
    if (( total > 30 )); then
      total=30
    fi
    printf 'Sleeping %ds before attempt %d\n' "$total" "$attempt" >&2
    sleep "$total"
  done
  printf 'Error: command failed after %d attempt(s), rc=%d\n' "$max_attempts" "$rc" >&2
  return "$rc"
}
