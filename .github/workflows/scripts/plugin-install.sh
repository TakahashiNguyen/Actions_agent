#!/usr/bin/env bash
set -euo pipefail

# Cài đặt plugin Claude Code cho một role SDLC trước khi invoke claude.
# Đọc danh sách plugin từ sdlc.config.yml (key plugins.<role>, chuỗi cách bằng khoảng trắng,
# ví dụ dev: "mcp@context7 skill@demo"). Để chuỗi rỗng nếu role không cần plugin.
#
# Tham số: <role>
#
# Biến env:
#   SDLC_SKIP_PLUGIN_INSTALL=1   → bỏ qua (dùng khi debug).
#   SDLC_PLUGIN_ACCEPT_COMMAND   → "p1:sha256,p2:sha256" truyền --accept-command cho
#                                  plugin khai báo command-source (bắt buộc trong non-TTY
#                                  của GitHub Actions khi plugin đó cần xác nhận lệnh).
#
# Chạy trong GitHub Actions (không có TTY) nên luôn dùng --yes. Nếu plugin cần
# --accept-command nhưng env không cung cấp, lệnh sẽ thất bại và báo lỗi rõ ràng.

CONFIG_FILE=".github/workflows/config/sdlc.config.yml"
ROLE="${1:?Usage: plugin-install.sh <role>}"

if [[ "${SDLC_SKIP_PLUGIN_INSTALL:-}" == "1" ]]; then
  exit 0
fi

if [[ ! -f "$CONFIG_FILE" ]]; then
  echo "::warning::Không tìm thấy $CONFIG_FILE, bỏ qua cài plugin." >&2
  exit 0
fi

# Chuỗi plugin cho role (cách bằng khoảng trắng), ví dụ dev: "mcp@context7 skill@demo".
PLUGINS=$(grep -E "^  ${ROLE}:" "$CONFIG_FILE" 2>/dev/null \
  | sed -E 's/^[[:space:]]*[^:]+:[[:space:]]*//; s/^"//; s/"$//; s/^[[:space:]]*//; s/[[:space:]]*$//' || true)
PLUGINS=$(printf '%s' "$PLUGINS" | tr -d '\r')

if [[ -z "$PLUGINS" ]]; then
  exit 0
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

echo "::group::Cài plugin Claude cho role ${ROLE}: ${PLUGINS}"
rc=0
for plugin in $PLUGINS; do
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
exit "$rc"
