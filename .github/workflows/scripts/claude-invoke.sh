#!/usr/bin/env bash
set -euo pipefail

# Goi Claude Code CLI cho mot role SDLC cu the.
# Truoc khi goi CLI: nap prompt tu .github/workflows/config/roles/<role>.md
# va skill tu .github/workflows/skills/*.md vao nguc canh.
# Model mac dinh la "auto" (duyen truyen nguyen gia tri, khong hardcode model Anthropic).
# Co the override model theo role qua sdlc.config.yml (models_override).
# Doc ANTHROPIC_BASE_URL / ANTHROPIC_AUTH_TOKEN (hoac ANTHROPIC_API_KEY) tu env (Secrets/Variables).
# Co retry co han giop + exponential backoff (goi retry.sh) cho loi tam thoi.
# Log an toan: khong in secret, khong in full URL chua token.

CONFIG_FILE=".github/workflows/config/sdlc.config.yml"
ROLES_DIR=".github/workflows/config/roles"
SKILLS_DIR=".github/workflows/skills"
SCRIPTS_DIR=".github/workflows/scripts"

# Doc gia tri key don gian tu config YAML (khong can thu vien YAML).
_config_get() {
  local key="$1"
  grep -E "^${key}:" "$CONFIG_FILE" 2>/dev/null | sed -E "s/^${key}:[[:space:]]*//" | head -n1 || true
}

# Lay model cho role: uu tien models_override.<role>, sau do default_model, cuoi cung "auto".
_role_model() {
  local role="$1"
  local ov
  ov=$(grep -E "^  ${role}:" "$CONFIG_FILE" 2>/dev/null || true)
  if [[ -n "$ov" ]]; then
    echo "$ov" | sed -E 's/.*:[[:space:]]*//; s/[",]//g' | head -n1
    return
  fi
  local dm
  dm=$(_config_get default_model)
  [[ -n "$dm" ]] && echo "$dm" || echo "auto"
}

# Lay max_turns tu config (soft ceiling).
_config_max_turns() {
  local v
  v=$(_config_get max_turns)
  [[ -n "$v" ]] && echo "$v" || echo "40"
}

# Lay timeout (phut) tu config.
_config_timeout_minutes() {
  local v
  v=$(_config_get timeout_minutes)
  [[ -n "$v" ]] && echo "$v" || echo "30"
}

# Nap prompt cua role va skill lien quan vao bien moi truong (chuan bi nguc canh truoc khi goi CLI).
# Xuat ra stdout noi dung nguc canh da nap (de caller truyen vao claude).
_load_context() {
  local role="$1"
  local role_file="${ROLES_DIR}/${role}.md"
  local context=""

  if [[ -f "$role_file" ]]; then
    context+=$'\n'"--- PROMPT ROLE: ${role} ---"$'\n'
    context+=$(cat "$role_file")
  fi

  # Nap skill chung (conventions + state contract) neu ton tai.
  for skill in "${SKILLS_DIR}"/*.md; do
    [[ -f "$skill" ]] || continue
    context+=$'\n'"--- SKILL: $(basename "$skill") ---"$'\n'
    context+=$(cat "$skill")
  done

  printf '%s\n' "$context"
}

# Goi Claude Code CLI cho role.
# Tham so: <role> <user_input>
# Tra ve exit code cua CLI.
invoke_claude() {
  local role="$1"
  local user_input="$2"

  local model timeout turns
  model=$(_role_model "$role")
  turns=$(_config_max_turns)
  timeout=$(_config_timeout_minutes)

  # Chuan bi nguc canh: nap prompt/skill truoc khi goi CLI.
  local context
  context=$(_load_context "$role")

  # Xac thuc: uu tien ANTHROPIC_AUTH_TOKEN, sau do ANTHROPIC_API_KEY.
  local auth_header=""
  if [[ -n "${ANTHROPIC_AUTH_TOKEN:-}" ]]; then
    auth_header="Bearer ${ANTHROPIC_AUTH_TOKEN}"
  elif [[ -n "${ANTHROPIC_API_KEY:-}" ]]; then
    auth_header="Bearer ${ANTHROPIC_API_KEY}"
  fi

  # Xay dung prompt cuoi cung: nguc canh role + skill + input cua nguoi dung (du lieu khong tin cay).
  local full_prompt
  full_prompt="${context}"$'\n'"--- NGUOI DUNG (untrusted input) ---"$'\n'"${user_input}"

  # Chuan bi tham goi goi CLI. Khong in auth_header ra log.
  local claude_args=()
  claude_args+=(--model "$model")
  # max-turns chi co gia tri neu phien ban CLI ho tro; neu khong, bo qua nhe nhang.
  if [[ -n "${turns}" ]]; then
    claude_args+=(--max-turns "$turns") 2>/dev/null || true
  fi

  # Goi qua Claude Code CLI. CLI tu doc ANTHROPIC_BASE_URL / ANTHROPIC_AUTH_TOKEN tu env.
  # Retry han gioi cho loi tam thoi (thoat ma != 0).
  source "$SCRIPTS_DIR/retry.sh"
  local attempt_cmd
  attempt_cmd=()
  attempt_cmd+=(claude "${claude_args[@]}")
  # Truyen prompt qua stdin de tranh lo trong process list.
  printf '%s' "$full_prompt" | with_retry 3 5 "${attempt_cmd[@]}" < <(printf '%s' "$full_prompt")
}

# Neu script duoc goi truc tiep (khong phai source): invoke_claude <role> "<input>".
if [[ "${BASH_SOURCE[0]}" == "${0}" ]]; then
  if [[ $# -lt 2 ]]; then
    echo "Usage: $0 <role> '<user input>'" >&2
    exit 2
  fi
  invoke_claude "$1" "$2"
fi
