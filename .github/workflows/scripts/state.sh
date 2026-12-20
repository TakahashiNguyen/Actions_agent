#!/usr/bin/env bash
set -euo pipefail

# State JSON sống trong marker một dòng trên comment bot duy nhất:
#   <!-- sdlc-state:<json>-->
# Ghi chú: chỉ orchestrator/job tổng hợp được gọi state_save/state_load
# (tránh race trên comment state duy nhất); script không tự lock.
# Yêu cầu env: SDLC_ISSUE_NUMBER (số issue chứa state comment), GITHUB_REPOSITORY, gh đã auth.

# jq filter: comment đầu tiên của github-actions[bot] có chứa marker
_STATE_JQ='map(select(.user.login == "github-actions[bot]" and ((.body // "") | contains("<!-- sdlc-state:")))) | .[0]'

_state_env() {
  : "${SDLC_ISSUE_NUMBER:?SDLC_ISSUE_NUMBER (issue chứa state comment) bắt buộc}"
  : "${GITHUB_REPOSITORY:?GITHUB_REPOSITORY bắt buộc}"
}

_state_comments() {
  gh api "repos/${GITHUB_REPOSITORY}/issues/${SDLC_ISSUE_NUMBER}/comments?per_page=100"
}

# In id comment bot chứa marker, hoặc rỗng.
state_comment_id() {
  _state_env
  local json id
  if ! json=$(_state_comments 2>/dev/null); then
    printf '\n'
    return 0
  fi
  id=$(printf '%s' "$json" | jq -r "${_STATE_JQ}.id // empty" 2>/dev/null) || id=""
  printf '%s\n' "$id"
}

# Trích JSON từ dòng marker trong body; rc 1 nếu không có marker.
_state_json_from_body() {
  local line s
  while IFS= read -r line || [[ -n "$line" ]]; do
    if [[ "$line" == *'<!-- sdlc-state:'* ]]; then
      s="${line#*<!-- sdlc-state:}"
      s="${s%-->*}"
      printf '%s' "$s"
      return 0
    fi
  done <<< "$1"
  return 1
}

# In state JSON ra stdout; exit 1 nếu không có comment hoặc JSON hỏng (không đoán).
state_load() {
  _state_env
  local json body state
  if ! json=$(_state_comments); then
    printf 'Error: không liệt kê được comment của issue %s\n' "$SDLC_ISSUE_NUMBER" >&2
    exit 1
  fi
  body=$(printf '%s' "$json" | jq -r "${_STATE_JQ}.body // empty" 2>/dev/null) || body=""
  if [[ -z "$body" ]]; then
    printf 'Error: không có state comment trên issue %s\n' "$SDLC_ISSUE_NUMBER" >&2
    exit 1
  fi
  if ! state=$(_state_json_from_body "$body"); then
    printf 'Error: state comment không có dòng marker\n' >&2
    exit 1
  fi
  if ! printf '%s' "$state" | jq . >/dev/null 2>&1; then
    printf 'Error: JSON trong state comment bị hỏng\n' >&2
    exit 1
  fi
  printf '%s\n' "$state"
}

# Thay dòng marker trong body bằng marker mới, giữ nguyên các dòng khác.
_state_swap_marker() { # <body> <json>
  local line replaced=0
  while IFS= read -r line || [[ -n "$line" ]]; do
    if [[ $replaced -eq 0 && "$line" == *'<!-- sdlc-state:'* ]]; then
      printf '<!-- sdlc-state:%s-->\n' "$2"
      replaced=1
    else
      printf '%s\n' "$line"
    fi
  done <<< "$1"
  (( replaced )) || return 1
}

# state_save <json_file_or_string>: PATCH comment cũ nếu có, không có thì tạo mới;
# JSON hỏng thì từ chối ghi. Chỉ ghi comment do bot (github-actions[bot]) chứa marker.
state_save() {
  _state_env
  local input="$1" json comments cid body new_body
  if [[ -f "$input" ]]; then
    input=$(cat "$input")
  fi
  if ! json=$(printf '%s' "$input" | jq -c . 2>/dev/null); then
    printf 'Error: JSON không hợp lệ, từ chối ghi state\n' >&2
    exit 1
  fi
  if ! comments=$(_state_comments); then
    printf 'Error: không liệt kê được comment của issue %s\n' "$SDLC_ISSUE_NUMBER" >&2
    exit 1
  fi
  cid=$(printf '%s' "$comments" | jq -r "${_STATE_JQ}.id // empty" 2>/dev/null) || cid=""
  if [[ -n "$cid" ]]; then
    body=$(printf '%s' "$comments" | jq -r "${_STATE_JQ}.body // empty" 2>/dev/null) || body=""
    if ! new_body=$(_state_swap_marker "$body" "$json"); then
      printf 'Error: state comment %s không còn dòng marker\n' "$cid" >&2
      exit 1
    fi
    if ! gh api -X PATCH "repos/${GITHUB_REPOSITORY}/issues/comments/${cid}" -f body="$new_body" >/dev/null; then
      printf 'Error: không cập nhật được state comment %s\n' "$cid" >&2
      exit 1
    fi
  else
    if ! gh api "repos/${GITHUB_REPOSITORY}/issues/${SDLC_ISSUE_NUMBER}/comments" -f body="<!-- sdlc-state:${json}-->" >/dev/null; then
      printf 'Error: không tạo được state comment\n' >&2
      exit 1
    fi
  fi
}
