#!/usr/bin/env python3
"""Claude Code PostToolUse hook: kiểm tra file .ts/.tsx vừa tạo/sửa theo quy ước OOP.

Quy ước áp dụng:
  1. Một file chỉ chứa TỐI ĐA 1 class top-level ("một file = 1 class duy nhất").
     (File thuần interface/type/const không có class vẫn được phép.)
  2. Cấm module-level function ở top file (function declaration và const arrow),
     phải đưa logic vào method / static method của class.

Nhận payload JSON qua stdin (tool_name + tool_input.file_path), đọc lại file từ
đĩa rồi dò top-level declaration bằng heuristic cột-0: trong repo này (prettier,
indent 2 space) mọi declaration top-level đều bắt đầu ở column 0, mọi thứ bên
trong class/object đều bị indent. Dòng indent -> bỏ qua.

Phạm vi: chỉ file .ts/.tsx, loại trừ file declaration (.d.ts) và file test
(vốn dùng module function/many declares hợp lệ).

Exit code:
  0 -> sạch (hoặc file ngoài phạm vi kiểm tra)
  2 -> vi phạm OOP, stderr được Claude Code đưa về cho model tự sửa lại file
     (không undo được write đã chạy, nên chọn exit 2 thay vì exit 1 để feedback
      thực sự vào context của model).
"""
import json
import os
import re
import sys

EDIT_TOOLS = ("Write", "Edit", "MultiEdit")

# Top-level = dòng bắt đầu ở column 0 (không indent).
# class (kể cả export / default / declare / abstract).
CLASS_RE = re.compile(
    r"^(?:export\s+(?:default\s+)?)?(?:declare\s+)*(?:abstract\s+)?class\s+[A-Za-z_$]"
)
# function declaration: function / async function / function* (+ export / default / declare).
# shortcut: không bắt được anonymous `export default function () {}` (hiếm gặp).
FN_DECL_RE = re.compile(
    r"^(?:export\s+(?:default\s+)?)?(?:declare\s+)*(?:async\s+)?function\s*[A-Za-z_$\*()]"
)
# const module-level arrow / function expression:
#   `const f = (...) => ...`, `const f = async (...) => ...`,
#   `const f = x => ...`, `const f = function () {}`,
#   `const f: (x: T) => U = ...` (annotation có thể chứa `=>`/`=`).
# `.*?` cho annotation: non-greedy, được phép chứa `=`/`=>` trong type annotation;
# regex engine sẽ grow qua các `=` giả trong annotation tới đúng `=` assignment
# đứng trước value-start token ( ( / IDENT => / function ).
# shortcut: chỉ bắt value bắt đầu bằng `(` / `IDENT =>` / `function`;
# không bắt const thuần (vd `const x = 5`, `const obj = {}`) -> đúng, đó là hằng số.
# (Chỉ bắt module-level: dòng indent bên trong class không bị cột-0 heuristic
#  lọc, regex này sẽ bỏ qua vì analyze() chỉ scan dòng top-level.)
FN_CONST_RE = re.compile(
    r"^(?:export\s+)?const\s+[A-Za-z_$][A-Za-z0-9_$]*(?:\s*:\s*.*?\s*)?\s*=\s*"
    r"(?:async\s+)?(?:\(|[A-Za-z_$][A-Za-z0-9_$]*\s*=>|function)"
)


def extract_file_path(payload):
    tool_name = payload.get("tool_name", "")
    tool_input = payload.get("tool_input") or {}
    if tool_name in EDIT_TOOLS:
        return tool_input.get("file_path")
    return None


def is_ts(path):
    return path.endswith((".ts", ".tsx"))


def is_exempt(path):
    # .d.ts (declaration, nhiều declare là bình thường) và file test
    # (module function / many declares hợp lệ) không bị kiểm tra OOP.
    base = os.path.basename(path)
    norm = path.replace(os.sep, "/")
    if base.endswith((".d.ts", ".d.tsx")):
        return True
    if re.search(r"\.(test|spec)\.tsx?$", base):
        return True
    return "/tests/" in norm or "/__tests__/" in norm or norm.startswith("tests/")


def analyze(lines):
    """Trả về (classes, fns): danh sách (line_no, text) của top-level class / function."""
    classes = []
    fns = []
    for i, raw in enumerate(lines, 1):
        # Bỏ qua dòng trống và dòng indent (nội dung bên trong class/object).
        if not raw.strip() or raw[0] in (" ", "\t"):
            continue
        text = raw.strip()
        if CLASS_RE.match(raw):
            classes.append((i, text))
        if FN_DECL_RE.match(raw) or FN_CONST_RE.match(raw):
            fns.append((i, text))
    return classes, fns


def find_repo_root(start_path: str) -> str:
    """Find the repository root by looking for .git directory."""
    current = os.path.abspath(start_path)
    while current != os.path.dirname(current):
        if os.path.isdir(os.path.join(current, ".git")):
            return current
        current = os.path.dirname(current)
    return os.getcwd()


def main():
    raw = sys.stdin.read()
    try:
        payload = json.loads(raw) if raw.strip() else {}
    except json.JSONDecodeError:
        return 0

    file_path = extract_file_path(payload)
    if not file_path or not is_ts(file_path) or is_exempt(file_path):
        return 0

    # Resolve file_path against repo root, not arbitrary cwd
    repo_root = find_repo_root(os.getcwd())
    # If file_path is already absolute, use it; else resolve relative to repo root
    abs_path = file_path if os.path.isabs(file_path) else os.path.join(repo_root, file_path)
    try:
        with open(abs_path, "r", encoding="utf-8") as f:
            lines = f.read().splitlines()
    except OSError:
        return 0  # file chưa tồn tại / không đọc được -> không kiểm tra

    classes, fns = analyze(lines)

    errors = []
    if len(classes) > 1:
        where = ", ".join(f"dòng {n}" for n, _ in classes)
        errors.append(
            f"Một file .ts chỉ được chứa 1 class duy nhất (OOP), nhưng có "
            f"{len(classes)} class top-level ({where}). Hãy tách mỗi class "
            "vào một file riêng."
        )
    if fns:
        where = ", ".join(f"dòng {n} ({txt})" for n, txt in fns)
        errors.append(
            "Cấm module-level function ở top file .ts (OOP): "
            f"{where}. Hãy chuyển chúng vào class dưới dạng method / static method."
        )

    if errors:
        print(f"\nLỖI OOP ({file_path}):\n" + "\n".join(errors), file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
