#!/usr/bin/env bash
set -euo pipefail

# Gọi Claude Code CLI cho một role SDLC cụ thể.
# Trước khi gọi CLI: nạp prompt từ .github/workflows/config/roles/<role>.md
# và skill từ .github/workflows/skills/<role>/*.md (theo skills.<role> trong config)
# vào ngực canh. Cài plugin qua claude-setup.sh trước khi invoke CLI.
# Model mặc định là "auto". LƯU Ý: CLI Claude Code không nhận model tên "auto"
# (báo "unrecognized_model") và gateway cũng không xử lý được. Do đó khi model
# là "auto", script đọc các biến môi trường ANTHROPIC_MODEL /
# ANTHROPIC_DEFAULT_OPUS_MODEL / _SONNET_ / _HAIKU_ để lấy model cụ thể; nếu
# cả những biến đó cũng là "auto" thì KHÔNG truyền --model (để CLI/gateway
# chọn mặc định của riêng họ).
# Có thể override model theo role qua sdlc.config.yml (models_override).
# Đọc ANTHROPIC_BASE_URL / ANTHROPIC_AUTH_TOKEN (hoặc ANTHROPIC_API_KEY) từ env (Secrets/Variables).
# Có retry có hạn giúp + exponential backoff (gọi retry.sh) cho lỗi tạm thời.
# Log an toàn: không in secret, không in full URL chứa token.

CONFIG_FILE=".github/workflows/config/sdlc.config.yml"
ROLES_DIR=".github/workflows/config/roles"
SKILLS_DIR=".github/workflows/skills"
SCRIPTS_DIR=".github/workflows/scripts"

# Đọc giá trị key đơn giản từ config YAML (không cần thư viện YAML).
_config_get() {
  local key="$1"
  grep -E "^${key}:" "$CONFIG_FILE" 2>/dev/null | sed -E "s/^${key}:[[:space:]]*//" | head -n1 || true
}

# Lấy model cho role: ưu tiên models_override.<role>, sau đó default_model, cuối cùng "auto".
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

# Lấy max_turns từ config (soft ceiling).
_config_max_turns() {
  local v
  v=$(_config_get max_turns)
  [[ -n "$v" ]] && echo "$v" || echo "40"
}

# Lấy timeout (phút) từ config.
_config_timeout_minutes() {
  local v
  v=$(_config_get timeout_minutes)
  [[ -n "$v" ]] && echo "$v" || echo "30"
}

# Nạp prompt của role và skill liên quan vào biến môi trường (chuẩn bị ngực canh trước khi gọi CLI).
# Xuất ra stdout nội dung ngực canh đã nạp (để caller truyền vào claude).
_load_context() {
  local role="$1"
  local role_file="${ROLES_DIR}/${role}.md"
  local context=""

  if [[ -f "$role_file" ]]; then
    context+=$'\n'"--- PROMPT ROLE: ${role} ---"$'\n'
    context+=$(cat "$role_file")
  fi

  # Nạp skill theo từng role (đọc skills.<role> từ config, mỗi giá trị là tên file .md).
  local skill_list=""
  skill_list=$(grep -E "^  ${role}:" "$CONFIG_FILE" 2>/dev/null \
    | sed -E 's/^[[:space:]]*[^:]+:[[:space:]]*//; s/^"//; s/"$//; s/^[[:space:]]*//; s/[[:space:]]*$//' || true)
  skill_list=$(printf '%s' "$skill_list" | tr -d '\r')
  for skill in $skill_list; do
    local skill_file="${SKILLS_DIR}/${skill}.md"
    [[ -f "$skill_file" ]] || continue
    context+=$'\n'"--- SKILL: $(basename "$skill_file") ---"$'\n'
    context+=$(cat "$skill_file")
  done

  printf '%s\n' "$context"
}

# Đảm bảo Claude Code CLI đã cài; nếu chưa thì cài qua npm.
_ensure_claude_cli() {
  if command -v claude >/dev/null 2>&1; then
    return 0
  fi
  if ! command -v npm >/dev/null 2>&1; then
    printf 'Lỗi: npm không tồn tại, không thể cài @anthropic-ai/claude-code\n' >&2
    return 1
  fi
  printf 'Đang cài @anthropic-ai/claude-code (npm) vì lệnh claude chưa tồn tại\n' >&2
  npm install -g @anthropic-ai/claude-code >/dev/null 2>&1 || {
    printf 'Lỗi: cài @anthropic-ai/claude-code thất bại\n' >&2
    return 1
  }
}

# Xác định model cần truyền cho CLI. "auto" không phải model tên thật nên
# bỏ qua; ưu tiên biến ANTHROPIC_MODEL / ANTHROPIC_DEFAULT_* từ env (theo thứ
# tự ưu tiên), không có model cụ thể thì trả về chuỗi rỗng (không truyền --model).
_resolve_model_arg() {
  local model="$1"
  # Model cụ thể từ config (không phải "auto") thì dùng trực tiếp.
  if [[ -n "$model" && "$model" != "auto" ]]; then
    printf '%s' "$model"
    return 0
  fi
  # "auto"/rỗng: đọc biến môi trường gateway đã khai báo.
  local v
  for v in "${ANTHROPIC_MODEL:-}" "${ANTHROPIC_DEFAULT_OPUS_MODEL:-}" "${ANTHROPIC_DEFAULT_SONNET_MODEL:-}" "${ANTHROPIC_DEFAULT_HAIKU_MODEL:-}"; do
    v="${v//\"/}"
    v="${v//[[:space:]]/}"
    if [[ -n "$v" && "$v" != "auto" ]]; then
      printf '%s' "$v"
      return 0
    fi
  done
  # Không có model cụ thể nào -> không truyền --model, để CLI/gateway chọn.
  return 0
}

# Gọi Claude Code CLI cho role.
# Tham số: <role> <user_input>
# Trả về exit code của CLI.
invoke_claude() {
  local role="$1"
  local user_input="$2"

  _ensure_claude_cli || return 1

  local model timeout turns
  model=$(_role_model "$role")
  turns=$(_config_max_turns)
  timeout=$(_config_timeout_minutes)
  model=$(_resolve_model_arg "$model")

  # Chuẩn bị ngực canh: nạp prompt/skill trước khi gọi CLI.
  local context
  context=$(_load_context "$role")

  # Cài plugin và kiểm tra skill của role (nếu có) trước khi invoke CLI.
  # Đọc SDLC_PLUGIN_ACCEPT_COMMAND từ env (đã được workflow export nếu cần).
  bash "${SCRIPTS_DIR}/claude-setup.sh" "$role"

  # Xác thực: ưu tiên ANTHROPIC_AUTH_TOKEN, sau đó ANTHROPIC_API_KEY.
  local auth_header=""
  if [[ -n "${ANTHROPIC_AUTH_TOKEN:-}" ]]; then
    auth_header="Bearer ${ANTHROPIC_AUTH_TOKEN}"
  elif [[ -n "${ANTHROPIC_API_KEY:-}" ]]; then
    auth_header="Bearer ${ANTHROPIC_API_KEY}"
  fi

  # Xây dựng prompt cuối cùng: ngực canh role + skill + input của người dùng (dữ liệu không tin cậy).
  local full_prompt
  full_prompt="${context}"$'\n'"--- NGUOI DUNG (untrusted input) ---"$'\n'"${user_input}"

  # Chuẩn bị tham số gọi CLI. Không in auth_header ra log.
  # Chỉ truyền --model khi có model cụ thể; model "auto"/rỗng bỏ qua để CLI
  # dùng mặc định gateway (tránh lỗi unrecognized_model).
  local claude_args=()
  if [[ -n "$model" ]]; then
    claude_args+=(--model "$model")
  fi
  # max-turns chỉ có giá trị nếu phiên bản CLI hỗ trợ; nếu không, bỏ qua nhẹ nhàng.
  if [[ -n "${turns}" ]]; then
    claude_args+=(--max-turns "$turns") 2>/dev/null || true
  fi

  # Gọi qua Claude Code CLI. CLI từ đọc ANTHROPIC_BASE_URL / ANTHROPIC_AUTH_TOKEN từ env.
  # Retry hạn giới cho lỗi tạm thời (thoát mã != 0).
  source "$SCRIPTS_DIR/retry.sh"
  local attempt_cmd
  attempt_cmd=()
  attempt_cmd+=(claude  --dangerously-skip-permissions "${claude_args[@]}")
  # Truyền prompt qua stdin để tránh lỗi trong process list.
  printf '%s' "$full_prompt" | with_retry 3 5 "${attempt_cmd[@]}" < <(printf '%s' "$full_prompt")
}

# Nếu script được gọi trực tiếp (không phải source): invoke_claude <role> "<input>".
if [[ "${BASH_SOURCE[0]}" == "${0}" ]]; then
  if [[ $# -lt 2 ]]; then
    echo "Usage: $0 <role> '<user input>'" >&2
    exit 2
  fi
  invoke_claude "$1" "$2"
fi
