#!/usr/bin/env bash
set -euo pipefail

# Retry voi exponential backoff + jitter, toi da max_attempts lan thu.
# Ho tro hai che do:
#   1) with_retry <max_attempts> <base_seconds> <cmd...>
#      Retry dua tren ma thoat cua lenh.
#   2) with_retry_http <max_attempts> <base_seconds> <cmd...>
#      Lenh in ma HTTP ra stdout (dong dau tien). Retry khi ma la 429 hoac 5xx.
# Khi API can header Retry-After, caller nen dung max_attempts thap hon va xu ly rieng.
# Log an toan: khong in URL, khong in token/key.

with_retry() {
  local max_attempts="$1" base_seconds="$2"
  shift 2
  local attempt=1 rc=0
  local cmd=("$@")
  while (( attempt <= max_attempts )); do
    if "${cmd[@]}"; then
      printf 'Thanh cong lan thu %d\n' "$attempt" >&2
      return 0
    fi
    rc=$?
    (( attempt++ ))
    if (( attempt > max_attempts )); then
      break
    fi
    _sleep_backoff "$base_seconds" "$attempt"
  done
  printf 'Loi: lenh that bai sau %d lan thu, rc=%d\n' "$max_attempts" "$rc" >&2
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
          printf 'Loi: HTTP %s bo qua %d lan thu\n' "$http_code" "$max_attempts" >&2
          return "$rc"
        fi
        (( attempt++ ))
        _sleep_backoff "$base_seconds" "$attempt"
        ;;
      *)
        if [[ "$http_code" =~ ^[0-9]+$ ]] && (( http_code >= 200 )) && (( http_code < 300 )); then
          printf 'Thanh cong lan thu %d (HTTP %s)\n' "$attempt" "$http_code" >&2
          return 0
        fi
        # Ma HTTP khong xac dinh hoac loi khac: khong retry, tra ve ngay.
        printf 'Loi: phan hoi HTTP khong mong doi "%s" lan thu %d\n' "$http_code" "$attempt" >&2
        return "$rc"
        ;;
    esac
  done
  return "$rc"
}

_sleep_backoff() {
  local base_seconds="$1" attempt="$2"
  # exponential backoff: base, 2*base, 4*base, ... gioi han toi da 30s, them jitter 0..2s
  local backoff=$(( base_seconds * (1 << (attempt - 2)) ))
  (( backoff > 30 )) && backoff=30
  local jitter=$(( RANDOM % 3 ))
  local total=$(( backoff + jitter ))
  if (( total > 30 )); then
    total=30
  fi
  printf 'Ngu %ds truoc lan thu %d\n' "$total" "$attempt" >&2
  sleep "$total"
}
