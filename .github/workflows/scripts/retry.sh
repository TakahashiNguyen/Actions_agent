#!/usr/bin/env bash
set -euo pipefail

# Retry với exponential backoff + jitter, tối đa max_attempts lần thử.
# Hỗ trợ hai chế độ:
#   1) with_retry <max_attempts> <base_seconds> <cmd...>
#      Retry dựa trên exit code của lệnh.
#   2) with_retry_http <max_attempts> <base_seconds> <cmd...>
#      Lệnh in mã HTTP ra stdout (dòng đầu tiên). Retry khi mã là 429 hoặc 5xx.
# Khi API cần header Retry-After, caller nên dùng max_attempts thấp hơn và xử lý riêng.
# Log an toàn: không in URL, không in token/key.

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
    _sleep_backoff "$base_seconds" "$attempt"
  done
  printf 'Error: command failed after %d attempt(s), rc=%d\n' "$max_attempts" "$rc" >&2
  return "$rc"
}

with_retry_http() {
  local max_attempts="$1" base_seconds="$2"
  shift 2
  local attempt=1 http_code=0 rc=0
  local cmd=("$@")
  while (( attempt <= max_attempts )); do
    http_code=$("${cmd[@]}" 2>/dev/null || true)
    rc=$?
    case "$http_code" in
      429|500|502|503|504)
        if (( attempt >= max_attempts )); then
          printf 'Error: HTTP %s persisted after %d attempt(s)\n' "$http_code" "$max_attempts" >&2
          return "$rc"
        fi
        (( attempt++ ))
        _sleep_backoff "$base_seconds" "$attempt"
        ;;
      *)
        if [[ "$http_code" =~ ^[0-9]+$ ]] && (( http_code >= 200 )) && (( http_code < 300 )); then
          printf 'Success on attempt %d (HTTP %s)\n' "$attempt" "$http_code" >&2
          return 0
        fi
        # Mã HTTP không xác định hoặc lỗi khác: không retry, trả về ngay.
        printf 'Error: unexpected HTTP response "%s" on attempt %d\n' "$http_code" "$attempt" >&2
        return "$rc"
        ;;
    esac
  done
  return "$rc"
}

_sleep_backoff() {
  local base_seconds="$1" attempt="$2"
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
}
