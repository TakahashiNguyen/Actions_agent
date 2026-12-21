#!/usr/bin/env bash
set -euo pipefail

# Thiết lập skill và plugin Claude Code cho một role SDLC trước khi invoke claude.
#
# Đọc từ .github/workflows/config/sdlc.config.yml:
#   plugins.<role>   → chuỗi plugin cách bằng khoảng trắng (mcp@<tên>, skill@<tên>, owner/repo, URL…)
#   skills.<role>    → chuỗi tên file skill (không cần .md) cách bằng khoảng trắng
#
# Tham số: <role>
#
# Biến env:
#   SDLC_PLUGIN_ACCEPT_COMMAND   → "p1:sha256,p2:sha256" dùng --accept-command cho
#                                  plugin khai báo command-source (bắt buộc trong Actions
#                                  không có TTY nếu plugin đó yêu cầu xác nhận lệnh).
#   SDLC_SKIP_PLUGIN_INSTALL=1   → bỏ qua cài plugin (dùng debug).
#   SDLC_SKIP_SKILL_CHECK=1      → bỏ qua kiểm tra skill (dùng debug).
#
# Chạy trong GitHub Actions (không TTY) nên plugin luôn cài với --yes.
# Skill chỉ kiểm tra sự tồn tại file .md trong .github/workflows/skills/ (không cài từ
# marketplace qua script này; nếu muốn skill từ marketplace, hãy cài qua block plugins
# hoặc tải file .md về skills/ rồi liệt kê trong skills.<role>).

CONFIG_FILE=".github/workflows/config/sdlc.config.yml"
ROLES_DIR=".github/workflows/config/roles"
SKILLS_DIR=".github/workflows/skills"
SCRIPTS_DIR=".github/workflows/scripts"
ROLE="${1:?Usage: claude-setup.sh <role>}"

# ---- Helper: lấy giá trị block <key>.<role> từ YAML (không cần thư viện YAML) ----
_role_block() {
  local key="$1" role="$2"
  grep -E "^  ${role}:" "$CONFIG_FILE" 2>/dev/null \
    | sed -E "s/^[[:space:]]*[^:]+:[[:space:]]*//; s/^\"//; s/\"$//; s/^[[:space:]]*//; s/[[:space:]]*$//" \
    | tr -d '\r' || true
}

# ---- Cài plugin ----
_install_plugins() {
  local plugin_list
  plugin_list=$(_role_block "plugins" "$ROLE")
  if [[ -z "$plugin_list" ]]; then
    return 0
  fi

  if [[ "${SDLC_SKIP_PLUGIN_INSTALL:-}" == "1" ]]; then
    echo "::group::Bỏ qua cài plugin cho role ${ROLE} (SDLC_SKIP_PLUGIN_INSTALL=1)"
    echo "::endgroup::"
    return 0
  fi

  # Xây dựng map accept-command từ env SDLC_PLUGIN_ACCEPT_COMMAND ("p1:s1,p2:s2").
  declare -A ACCEPT=()
  if [[ -n "${SDLC_PLUGIN_ACCEPT_COMMAND:-}" ]]; then
    IFS=',' read -ra PAIRS <<< "$SDLC_PLUGIN_ACCEPT_COMMAND"
    for pair in "${PAIRS[@]}"; do
      [[ "$pair" == *:* ]] || continue
      ACCEPT["${pair%%:*}"]="${pair#*:}"
    done
  fi

  echo "::group::Cài plugin Claude cho role ${ROLE}: ${plugin_list}"
  local rc=0 plugin
  for plugin in $plugin_list; do
    echo "Đang cài plugin: ${plugin}"
    if [[ -n "${ACCEPT[$plugin]:-}" ]]; then
      if ! claude plugin install --yes --accept-command "${ACCEPT[$plugin]}" "$plugin"; then
        echo "::error::Không cài được plugin ${plugin} cho role ${ROLE}" >&2
        rc=1
      fi
    else
      if ! claude plugin install --yes "$plugin"; then
        echo "::error::Không cài được plugin ${plugin} cho role ${ROLE}" >&2
        rc=1
      fi
    fi
  done
  echo "::endgroup::"
  return "$rc"
}

# ---- Kiểm tra skill (local file .md) ----
_check_skills() {
  local skill_list
  skill_list=$(_role_block "skills" "$ROLE")
  if [[ -z "$skill_list" ]]; then
    return 0
  fi

  if [[ "${SDLC_SKIP_SKILL_CHECK:-}" == "1" ]]; then
    echo "::group::Bỏ qua kiểm tra skill cho role ${ROLE} (SDLC_SKIP_SKILL_CHECK=1)"
    echo "::endgroup::"
    return 0
  fi

  echo "::group::Kiểm tra skill cho role ${ROLE}: ${skill_list}"
  local rc=0 skill skill_file
  for skill in $skill_list; do
    skill_file="${SKILLS_DIR}/${skill}.md"
    if [[ -f "$skill_file" ]]; then
      echo "OK: skill '${skill}' tồn tại tại ${skill_file}"
    else
      echo "::warning::Skill '${skill}' không tìm thấy tại ${skill_file} (bỏ qua)" >&2
      rc=1
    fi
  done
  echo "::endgroup::"
  return "$rc"
}

_install_plugins
_check_skills
