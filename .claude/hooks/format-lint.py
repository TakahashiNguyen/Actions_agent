#!/usr/bin/env python3
"""Claude Code PostToolUse hook: chạy prettier --write + eslint --fix
đối với file .js/.ts vừa được Edit/Write/MultiEdit.

Nhận payload JSON qua stdin từ Claude Code, trích xuất file_path của tool,
chỉ xử lý khi phần mở rộng là .js hoặc .ts, rồi gọi prettier và eslint
qua npx (không cần binary toàn cục).
"""
import json
import os
import subprocess
import sys

EDIT_TOOLS = ("Write", "Edit", "MultiEdit")


def extract_file_path(payload):
    tool_name = payload.get("tool_name", "")
    tool_input = payload.get("tool_input") or {}
    if tool_name in EDIT_TOOLS:
        return tool_input.get("file_path")
    return None


def is_js_ts(path):
    return path.endswith((".js", ".ts", ".jsx", ".tsx"))


def run(cmd, cwd):
    try:
        result = subprocess.run(
            cmd, cwd=cwd, capture_output=True, text=True, check=False
        )
    except FileNotFoundError:
        print(f"LỖI: không tìm thấy lệnh '{cmd[0]}'", file=sys.stderr)
        return 1
    if result.stdout:
        print(result.stdout, end="")
    if result.stderr:
        print(result.stderr, end="", file=sys.stderr)
    return result.returncode


def resolve_workdir(abs_path):
    """Trả về thư mục chứa node_modules (thường là .github/workflow-src/)
    từ file đang edit; npx cần cwd đó để tìm prettier/eslint."""
    d = os.path.dirname(abs_path)
    while True:
        if os.path.isdir(os.path.join(d, "node_modules")):
            return d
        parent = os.path.dirname(d)
        if parent == d:
            break
        d = parent
    return os.path.dirname(abs_path)


def main():
    raw = sys.stdin.read()
    try:
        payload = json.loads(raw) if raw.strip() else {}
    except json.JSONDecodeError:
        return 0

    file_path = extract_file_path(payload)
    if not file_path or not is_js_ts(file_path):
        return 0

    # Truyền đường dẫn tuyệt đối để prettier/eslint tìm đúng file bất kể cwd.
    abs_path = os.path.abspath(file_path)
    cwd = resolve_workdir(abs_path)
    code = 0
    # Format trước (prettier), sau đó sửa lỗi lint (eslint --fix).
    # eslint --fix cũng tự prettier qua eslint-plugin-prettier, nhưng chạy
    # prettier trước giữ nguyên quy ước format của repo (.prettierrc).
    code = run(["npx", "prettier", "--write", abs_path], cwd) or code
    code = run(["npx", "eslint", "--fix", abs_path], cwd) or code
    return code


if __name__ == "__main__":
    sys.exit(main())
