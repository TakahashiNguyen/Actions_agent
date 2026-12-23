#!/usr/bin/env bash
# Vòng lặp chạy từng file hook python trên toàn bộ file ts/tsx
set -uo pipefail
cd "$(dirname "$0")"
ROOT=$(cd ../.. && pwd)
OOP_HOOK="$ROOT/.claude/hooks/oop-check.py"
SIZE_HOOK="$ROOT/.claude/hooks/file-size-check.py"

has_error=0

# Danh sách files cần kiểm tra - dùng array để tránh lỗi split filename có space
# find với parentheses nhóm các -name, sau đó grep -v
mapfile -t files < <(
  find src tests \( -name '*.ts' -o -name '*.tsx' -o -name '*.js' -o -name '*.jsx' \) \
    -not -path '*/node_modules/*' -not -path '*/dist/*' 2>/dev/null
)

echo "=== Đang kiểm tra từng hook ==="

for f in "${files[@]}"; do
  # Bỏ qua nếu file không tồn tại
  [ -f "$f" ] || continue

  # Tạo payload json cho tool hook
  payload="{\"tool_name\":\"Write\",\"tool_input\":{\"file_path\":\"$f\"}}"

  # Chạy OOP check
  if [[ "$f" == *.ts || "$f" == *.tsx ]]; then
    echo "$payload" | python3 "$OOP_HOOK" >/dev/null 2>&1
    if [ $? -ne 0 ]; then
       echo "[OOP Violation] $f" >&2
       has_error=1
    fi
  fi

  # Chạy File Size check
  echo "$payload" | python3 "$SIZE_HOOK" >/dev/null 2>&1
  if [ $? -ne 0 ]; then
     echo "[Size Violation] $f" >&2
     has_error=1
  fi
done

if [ $has_error -eq 1 ]; then
  echo "LỖI: Kiểm tra thất bại. Hãy sửa các vi phạm trên." >&2
  exit 1
else
  echo "OK: Tất cả files tuân thủ hook."
fi
