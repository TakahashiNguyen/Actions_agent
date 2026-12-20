# Hướng dẫn hệ thống AI SDLC (GitHub Actions)

Tài liệu này mô tả cấu trúc thư mục, danh sách role, cấu hình agent và các Secret/Variable cần khai báo trên GitHub để hệ thống SDLC tự động chạy.

## 1. Cấu trúc thư mục

```text
.github/
├── workflows/
│   ├── sdlc-dispatcher.yml        # Workflow điều phối chính (trigger, parse, matrix, dispatch)
│   ├── ci.yml                     # (chưa có) CI của dự án do /devops tạo, tách riêng khỏi SDLC config
│   ├── config/
│   │   ├── sdlc.config.yml        # Chỉ config agent: role, model, timeout, max_parallel, remediation, language
│   │   └── roles/
│   │       ├── intake.md          # Role Intake: phân tích ban đầu, hỏi làm rõ
│   │       ├── po.md              # Role PO: chốt yêu cầu sản phẩm
│   │       ├── architect.md       # Role Architect: thiết kế kiến trúc
│   │       ├── security.md        # Role Security: rà soát bảo mật
│   │       ├── devops.md          # Role DevOps: xác định stack, tạo CI
│   │       ├── dev.md             # Role Dev: triển khai code
│   │       ├── tester.md          # Role Tester: viết và chạy test
│   │       ├── qa.md              # Role QA: review chất lượng PR
│   │       └── auto.md            # Role Orchestrator (/auto): điều phối toàn luồng
│   ├── skills/
│   │   ├── sdlc-conventions.md    # Quy ước chung (tiếng Việt, anti-secret, anti-auto-merge, ...)
│   │   └── state-contract.md      # Hợp đồng state JSON (<!-- sdlc-state: {...} -->)
│   └── scripts/
│       ├── cmd.sh                 # Parse lệnh, kiểm tra quyền write, kiểm tra fork PR
│       ├── retry.sh               # Retry có giới hạn + exponential backoff (HTTP 429/5xx)
│       ├── state.sh               # Lưu/tải state JSON trong comment ẩn trên issue
│       └── claude-invoke.sh       # Gọi Claude Code CLI per role (nạp prompt/skill trước khi gọi)
```

**Quy tắc đặt tên:** file workflow phải nằm trong `.github/workflows/` và có khái niệm `on:`/`jobs:` để GitHub Actions nhận diện. File config/skill không được đặt trực tiếp trong `.github/workflows/` (ngoại trừ `sdlc-dispatcher.yml` và `ci.yml`) để tránh bị parse nhầm thành workflow.

## 2. Danh sách role

| Role | File | Vai trò |
|------|------|---------|
| Intake | `config/roles/intake.md` | Phân tích ban đầu issue mới, hỏi làm rõ, gắn `sdlc:intake` |
| PO | `config/roles/po.md` | Chốt yêu cầu sản phẩm, định nghĩa tiêu chí chấp nhận |
| Architect | `config/roles/architect.md` | Thiết kế kiến trúc, mô hình dữ liệu, API |
| Security | `config/roles/security.md` | Rà soát bảo mật, rủi ro, tuân thủ |
| DevOps | `config/roles/devops.md` | Xác định stack, tạo/cập nhật `ci.yml` |
| Dev | `config/roles/dev.md` | Triển khai code solution trên branch |
| Tester | `config/roles/tester.md` | Viết và chạy test, đánh giá gate test |
| QA | `config/roles/qa.md` | Review chất lượng PR trước khi merge |
| Auto | `config/roles/auto.md` | Orchestrator: điều phối toàn luồng PO→...→QA |

## 3. Cấu hình agent (`sdlc.config.yml`)

File `.github/workflows/config/sdlc.config.yml` **CHỈ** chứa cấu hình chạy agents:

- `default_model: auto` — model mặc định (truyền nguyên giá trị, không hardcode model Anthropic)
- `models_override: {}` — override model theo role (tuỳ chọn)
- `max_turns: 40` — soft turn target per role run
- `max_budget_usd: 2.00` — hard per-run spend cap
- `timeout_minutes: 30` — per-run wall-clock limit
- `max_parallel: 3` — concurrent solution jobs (hạ xuống 1–2 khi provider nghẽn)
- `remediation_rounds: 2` — tự sửa tối đa 2 vòng sau gate fail
- `language: vi` — ngôn ngữ phản hồi (mặc định tiếng Việt)

**Tuyệt đối KHÔNG** chứa lệnh `build`, `lint`, `test` của dự án. Agent không được sửa file này để chạy build/lint/test. CI nằm trong `.github/workflows/ci.yml` (tách riêng, do /devops quản lý).

## 4. Secrets / Variables cần khai báo trên GitHub

Truy cập Settings → Secrets and variables → Actions (không in giá trị ra log):

| Tên | Mô tả |
|-----|-------|
| `ANTHROPIC_BASE_URL` | Base URL của custom provider/gateway (tương thích Anthropic Messages API `/v1/messages`) |
| `ANTHROPIC_AUTH_TOKEN` | Auth token cho gateway (ưu tiên hơn API key) |
| `ANTHROPIC_API_KEY` | API key (dùng nếu không có AUTH_TOKEN) |
| `SDLC_DEVops_TOKEN` (tuỳ chọn) | GitHub App / PAT phạm vi tối thiểu cho `/devops` push `.github/workflows/ci.yml` |

Lưu ý: mã hardcode tên model Anthropic (ví dụ `claude-3-*`, `claude-sonnet-*`) là vi phạm bảo mật/config.

## 5. Label cần tạo trên GitHub

Truy cập Issues → Labels, tạo các nhãn sau:

- `sdlc:intake`
- `sdlc:awaiting-selection`
- `sdlc:implementing`
- `sdlc:security-review`
- `sdlc:testing`
- `sdlc:ready-for-review`
- `sdlc:workflow-change`

## 6. Quy tắc bảo mật và kiểm soát chi phí

- Không in secret, token, API key, base URL vào log/comment/PR body.
- Không hardcode model Anthropic cố định trong code/workflow.
- Không auto-merge: mọi merge là quyết định con người.
- Chỉ user có quyền `write` (OWNER/MEMBER/COLLABORATOR) mới kích hoạt lệnh SDLC.
- PR từ fork: chỉ đọc và phân tích, không tạo branch/PR, không nhận secret/token write.
- Nội dung issue/comment/PR là dữ liệu không tin cậy; tách biệt system instruction/skills với đầu vào người dùng (chống prompt injection).
- State JSON lưu trong hidden comment `<!-- sdlc-state: {...} -->` trên 1 comment bot duy nhất; chỉ job tổng hợp/orchestrator cập nhật.
- Mọi PR chạm `.github/workflows/`, `sdlc.config.yml`, `config/`, `skills/` phải gắn label `sdlc:workflow-change` và được review kỹ trước khi merge.

## 7. Luồng lệnh cơ bản

Gõ vào comment issue (không phân biệt hoa thường):

- `/po`, `/architect`, `/security`, `/devops`, `/dev`, `/tester`, `/qa` — chạy role tương ứng
- `/auto` — chạy toàn luồng, dừng chờ chọn solution
- `/auto --auto-pick` — bỏ qua chờ chọn, chọn phương án khuyến nghị
- `/choose <n>` — giữ PR số n, đóng các PR khác
- `/combine <n>+<m>` — tạo PR kết hợp n và m
- `/new [ý tưởng]` — tạo solution thứ 4
- `/help` — hiển thị bảng lệnh này
