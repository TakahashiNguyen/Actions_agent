#!/usr/bin/env bash
set -euo pipefail

# State JSON song trong marker mot dong tren comment bot duyien:
#   <!-- sdlc-state: {...} -->
# Ghi chu: chi orchestrator/job tong hop duoc goi state_save/state_load
# (tranh tran chung tren comment state duyien); script khong tu lock.
# Yeu cau env: SDLC_ISSUE_NUMBER (so issue chua state comment), GITHUB_REPOSITORY, gh da auth.

# jq filter: comment dau tien cua github-actions[bot] chua chua marker
_STATE_JQ='map(select(.user.login == "github-actions[bot]" and ((.body // "") | contains("<!-- sdlc-state:")))) | .[0]'

_state_env() {
  : "${SDLC_ISSUE_NUMBER:?SDLC_ISSUE_NUMBER (issue chua state comment) bat buoc}"
  : "${GITHUB_REPOSITORY:?GITHUB_REPOSITORY bat buoc}"
}

_state_comments() {
  gh api "repos/${GITHUB_REPOSITORY}/issues/${SDLC_ISSUE_NUMBER}/comments?per_page=100"
}

# In id comment bot chua marker, hoac trong.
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

# Kiem tra schema toi thieu cua state JSON (theo state-contract.md).
# Tra ve 0 neu hop le, 1 neu thieu/truong sai kieu.
_state_schema_valid() {
  local json="$1"
  jq -e '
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
    (all(.solutions[]; (
      (.id | type == "number") and
      (.branch | type == "string") and
      (.pr | type == "number") and
      (.status | type == "string") and
      (.gate | type == "string") and
      (.rounds | type == "number")
    )))
  ' >/dev/null 2>&1
}

# Trich JSON tu dong marker trong body; rc 1 neu khong co marker.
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

# In state JSON ra stdout; exit 1 neu khong co comment hoac JSON hong (khong doan).
state_load() {
  _state_env
  local json body state
  if ! json=$(_state_comments); then
    printf 'Loi: khong liet ke duoc comment cua issue %s\n' "$SDLC_ISSUE_NUMBER" >&2
    exit 1
  fi
  body=$(printf '%s' "$json" | jq -r "${_STATE_JQ}.body // empty" 2>/dev/null) || body=""
  if [[ -z "$body" ]]; then
    # Fallback: doc lai tu labels + PR mo neu state comment bi xao/hong.
    state_fallback
    return $?
  fi
  if ! state=$(_state_json_from_body "$body"); then
    # Fallback: comment ton tai nhung khong co marker -> doc tu labels + PR.
    state_fallback
    return $?
  fi
  if ! printf '%s' "$state" | jq . >/dev/null 2>&1; then
    # Fallback: JSON hong -> doc tu labels + PR.
    state_fallback
    return $?
  fi
  # Validate JSON schema (Q11): neu schema khong hop le, coi nhu hong -> fallback.
  if ! _state_schema_valid "$state"; then
    printf 'Canh bao: state JSON khong khop schema SDLC, dung fallback labels + PR\n' >&2
    state_fallback
    return $?
  fi
  printf '%s\n' "$state"
}

# Fallback neu state comment khong co/hong: tai toan JSON toi thieu tu labels + PR mo cua issue.
state_fallback() { # -> JSON ra stdout
  local labels prs phase auto_step
  _state_env
  labels=$(gh api "repos/${GITHUB_REPOSITORY}/issues/${SDLC_ISSUE_NUMBER}/labels?per_page=100" --jq '.[].name // empty' 2>/dev/null || true)
  prs=$(gh api "repos/${GITHUB_REPOSITORY}/issues/${SDLC_ISSUE_NUMBER}/pulls?per_page=100" --jq '[.[] | {id:.number, branch:.head.ref, status:"open", gate:"pending", rounds:0}]' 2>/dev/null || echo '[]')
  # Xac din phase tu label sdlc:* neu co.
  phase="intake"; auto_step=1
  if printf '%s' "$labels" | grep -qx 'sdlc:awaiting-selection'; then phase="selection"; auto_step=8; elif printf '%s' "$labels" | grep -qx 'sdlc:implementing'; then phase="implementation"; elif printf '%s' "$labels" | grep -qx 'sdlc:security-review'; then phase="security"; elif printf '%s' "$labels" | grep -qx 'sdlc:testing'; then phase="test"; elif printf '%s' "$labels" | grep -qx 'sdlc:ready-for-review'; then phase="review"; fi
  cat <<EOF
{"version":1,"issue":${SDLC_ISSUE_NUMBER},"phase":"${phase}","auto_step":${auto_step},"solutions":${prs},"selected":null,"combined_pr":null,"remediation":{},"updated_at":"$(date -u +%Y-%m-%dT%H:%M:%SZ)","updated_by":"state-fallback"}
EOF
}

# Thay dong marker trong body bang marker moi, giu nguyen cac dong khac.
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

# state_save <json_file_or_string>: PATCH comment cu neu co, khong co thi tao moi;
# JSON hong thi tu choi ghi. Chi ghi comment do bot (github-actions[bot]) chua marker.
state_save() {
  _state_env
  local input="$1" json comments cid body new_body
  if [[ -f "$input" ]]; then
    input=$(cat "$input")
  fi
  if ! json=$(printf '%s' "$input" | jq -c . 2>/dev/null); then
    printf 'Loi: JSON khong hop le, tu choi ghi state\n' >&2
    exit 1
  fi
  # Validate schema truoc khi ghi (Q11).
  if ! _state_schema_valid "$json"; then
    printf 'Loi: state JSON khong khop schema SDLC, tu choi ghi\n' >&2
    exit 1
  fi
  if ! comments=$(_state_comments); then
    printf 'Loi: khong liet ke duoc comment cua issue %s\n' "$SDLC_ISSUE_NUMBER" >&2
    exit 1
  fi
  cid=$(printf '%s' "$comments" | jq -r "${_STATE_JQ}.id // empty" 2>/dev/null) || cid=""
  if [[ -n "$cid" ]]; then
    body=$(printf '%s' "$comments" | jq -r "${_STATE_JQ}.body // empty" 2>/dev/null) || body=""
    if ! new_body=$(_state_swap_marker "$body" "$json"); then
      printf 'Loi: state comment %s khong con dong marker\n' "$cid" >&2
      exit 1
    fi
    if ! gh api -X PATCH "repos/${GITHUB_REPOSITORY}/issues/comments/${cid}" -f body="$new_body" >/dev/null; then
      printf 'Loi: khong cap nhat duoc state comment %s\n' "$cid" >&2
      exit 1
    fi
  else
    if ! gh api "repos/${GITHUB_REPOSITORY}/issues/${SDLC_ISSUE_NUMBER}/comments" -f body="<!-- sdlc-state:${json}-->" >/dev/null; then
      printf 'Loi: khong tao duoc state comment\n' >&2
      exit 1
    fi
  fi
}
