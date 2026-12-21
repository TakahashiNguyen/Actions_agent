#!/usr/bin/env bash
set -euo pipefail

# State JSON sống trong một dòng trên comment bot duyên:
#   <!-- sdlc-state: {...} -->
# Ghi chú: chỉ orchestrator/job tổng hợp được gọi state_save/state_load
# (tránh trùng chung trên comment state duyên); script không tự lock.
# Yêu cầu env: SDLC_ISSUE_NUMBER (số issue chưa state comment), GITHUB_REPOSITORY, gh đã auth.

# jq filter: comment đầu tiên của github-actions[bot] chưa có marker
_STATE_JQ='map(select(.user.login == "github-actions[bot]" and ((.body // "") | contains("<!-- sdlc-state:")))) | .[0]'

_state_env() {
  : "${SDLC_ISSUE_NUMBER:?SDLC_ISSUE_NUMBER (issue chưa có state comment) bắt buộc}"
  : "${GITHUB_REPOSITORY:?GITHUB_REPOSITORY bắt buộc}"
}

_state_comments() {
  gh api "repos/${GITHUB_REPOSITORY}/issues/${SDLC_ISSUE_NUMBER}/comments?per_page=100"
}

# In id comment bot chứa marker, hoặc không.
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

# Kiểm tra schema tối thiểu của state JSON (theo state-contract.md).
# Trả về 0 nếu hợp lệ, 1 nếu thiếu/trường sai kiểu.
_state_schema_valid() {
  local json="$1"
  printf '%s' "$json" | jq -e '
    (.version | type == "number") and
    (.issue | type == "number") and
    (.phase | type == "string") and
    (.auto_step | type == "number") and
    (.solutions | type == "array") and
    (.selected | (type == "number") or (. == null)) and
    (.combined_pr | (type == "number") or (. == null)) and
    (.remediation | type == "object") and
    (.updated_at | type == "string") and
    (.updated_by | type == "string") and
    (.solutions | reduce .[] as $s (true; . and (($s.id | type == "number") and ($s.branch | type == "string") and ($s.pr | type == "number") and ($s.status | type == "string") and ($s.gate | type == "string") and ($s.rounds | type == "number"))))
  ' >/dev/null 2>&1
}

# Trích JSON từ marker trong body; rc 1 nếu không có marker.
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
    printf 'Lỗi: không liệt kê được comment của issue %s\n' "$SDLC_ISSUE_NUMBER" >&2
    exit 1
  fi
  body=$(printf '%s' "$json" | jq -r "${_STATE_JQ}.body // empty" 2>/dev/null) || body=""
  if [[ -z "$body" ]]; then
    # Fallback: đọc lại từ labels + PR mở nếu state comment bị xao/hỏng.
    state_fallback
    return $?
  fi
  if ! state=$(_state_json_from_body "$body"); then
    # Fallback: comment tồn tại nhưng không có marker -> đọc từ labels + PR.
    state_fallback
    return $?
  fi
  if ! printf '%s' "$state" | jq . >/dev/null 2>&1; then
    # Fallback: JSON hỏng -> đọc từ labels + PR.
    state_fallback
    return $?
  fi
  # Validate JSON schema (Q11): nếu schema không hợp lệ, coi như hỏng -> fallback.
  if ! _state_schema_valid "$state"; then
    printf 'Cảnh báo: state JSON không khớp schema SDLC, dùng fallback labels + PR\n' >&2
    state_fallback
    return $?
  fi
  printf '%s\n' "$state"
}

# Fallback nếu state comment không có/hỏng: tải toàn JSON tối thiểu từ labels + PR mở của issue.
state_fallback() { # -> JSON ra stdout
  local labels prs phase auto_step
  _state_env
  labels=$(gh api "repos/${GITHUB_REPOSITORY}/issues/${SDLC_ISSUE_NUMBER}/labels?per_page=100" --jq '.[].name // empty' 2>/dev/null || true)
  prs=$(gh api "repos/${GITHUB_REPOSITORY}/issues/${SDLC_ISSUE_NUMBER}/pulls?per_page=100" --jq '[.[] | {id:.number, branch:.head.ref, status:"open", gate:"pending", rounds:0}]' 2>/dev/null || echo '[]')
  # Xác định phase theo label sdlc:* nếu có.
  phase="intake"; auto_step=1
  if printf '%s' "$labels" | grep -qx 'sdlc:awaiting-selection'; then phase="selection"; auto_step=8; elif printf '%s' "$labels" | grep -qx 'sdlc:implementing'; then phase="implementation"; elif printf '%s' "$labels" | grep -qx 'sdlc:security-review'; then phase="security"; elif printf '%s' "$labels" | grep -qx 'sdlc:testing'; then phase="test"; elif printf '%s' "$labels" | grep -qx 'sdlc:ready-for-review'; then phase="review"; fi
  cat <<EOF
{"version":1,"issue":${SDLC_ISSUE_NUMBER},"phase":"${phase}","auto_step":${auto_step},"solutions":${prs},"selected":null,"combined_pr":null,"remediation":{},"updated_at":"$(date -u +%Y-%m-%dT%H:%M:%SZ)","updated_by":"state-fallback"}
EOF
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

# state_save <json_file_or_string>: PATCH comment cập nhật nếu có, không có thì tạo mới;
# JSON hỏng thì chọn ghi. Chỉ ghi comment do bot (github-actions[bot]) có marker.
state_save() {
  _state_env
  local input="$1" json comments cid body new_body
  if [[ -f "$input" ]]; then
    input=$(cat "$input")
  elif [[ -n "$input" && ! "$input" =~ ^[[:space:]]*\{ ]]; then
    # Đường dẫn file nhưng file không tồn tại (không phải chuỗi JSON thô)
    printf 'Lỗi: không tìm thấy file state %s\n' "$input" >&2
    exit 1
  fi
  if ! json=$(printf '%s' "$input" | jq -c . 2>/dev/null); then
    printf 'Lỗi: JSON không hợp lệ, từ chối ghi state\n' >&2
    exit 1
  fi
  # Validate schema trước khi ghi (Q11).
  if ! _state_schema_valid "$json"; then
    printf 'Lỗi: state JSON không khớp schema SDLC, từ chối ghi\n' >&2
    exit 1
  fi
  if ! comments=$(_state_comments); then
    printf 'Lỗi: không liệt kê được comment của issue %s\n' "$SDLC_ISSUE_NUMBER" >&2
    exit 1
  fi
  cid=$(printf '%s' "$comments" | jq -r "${_STATE_JQ}.id // empty" 2>/dev/null) || cid=""
  if [[ -n "$cid" ]]; then
    body=$(printf '%s' "$comments" | jq -r "${_STATE_JQ}.body // empty" 2>/dev/null) || body=""
    if ! new_body=$(_state_swap_marker "$body" "$json"); then
      printf 'Lỗi: state comment %s không còn marker\n' "$cid" >&2
      exit 1
    fi
    if ! gh api -X PATCH "repos/${GITHUB_REPOSITORY}/issues/comments/${cid}" -f body="$new_body" >/dev/null; then
      printf 'Lỗi: không cập nhật được state comment %s\n' "$cid" >&2
      exit 1
    fi
  else
    if ! gh api "repos/${GITHUB_REPOSITORY}/issues/${SDLC_ISSUE_NUMBER}/comments" -f body="<!-- sdlc-state:${json}-->" >/dev/null; then
      printf 'Lỗi: không tạo được state comment\n' >&2
      exit 1
    fi
  fi
}
