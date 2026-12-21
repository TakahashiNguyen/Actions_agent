#!/usr/bin/env python3
"""Claude Code PostToolUse hook: báo lỗi khi file vừa edit vượt quá 500 dòng.

Nhận payload JSON qua stdin từ Claude Code, trích xuất file_path của tool
Edit/Write/MultiEdit, đếm số dòng và in cảnh báo nếu vượt ngưỡng.
"""
import json
import os
import sys

MAX_LINES = 500
EDIT_TOOLS = ("Write", "Edit", "MultiEdit", "NotebookEdit")


def extract_file_path(payload):
    tool_name = payload.get("tool_name", "")
    tool_input = payload.get("tool_input") or {}
    if tool_name in EDIT_TOOLS:
        return tool_input.get("file_path")
    return None


def count_lines(path):
    try:
        with open(path, "rb") as f:
            return sum(1 for _ in f)
    except OSError:
        return 0


def main():
    raw = sys.stdin.read()
    try:
        payload = json.loads(raw) if raw.strip() else {}
    except json.JSONDecodeError:
        return 0

    file_path = extract_file_path(payload)
    if not file_path:
        return 0

    path = file_path if os.path.isabs(file_path) else os.path.join(os.getcwd(), file_path)
    lines = count_lines(path)
    if lines > MAX_LINES:
        print(
            f"LỖI: file vượt quá {MAX_LINES} dòng: {file_path} ({lines} dòng)",
            file=sys.stderr,
        )
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
