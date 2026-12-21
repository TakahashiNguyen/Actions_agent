# Actions_agent

Hệ thống AI SDLC tự động trên GitHub Actions (không auto-merge, không deploy).

## Cấu trúc thư mục liên quan đến SDLC

- `.github/workflows/sdlc-dispatcher.yml` — workflow điều phối chính.
- `.github/workflows/config/sdlc.config.yml` — config agent (role, model, max_turns, timeout, max_parallel, remediation_rounds, ngôn ngữ). Chỉ chứa cấu hình chạy agent, KHÔNG chứa lệnh build/lint/test.
- `.github/workflows/config/roles/*.md` — 9 role prompt: intake, po, architect, security, devops, dev, tester, qa, auto.
- `.github/workflows/skills/*.md` — skill hỗ trợ agent.
- `.github/workflows/scripts/` — cmd.sh, retry.sh, state.sh (parse lệnh/quyền, validate & cập nhật state comment, retry/backoff).
- `.github/workflows/ci.yml` — CI workflow của dự án (do /devops tạo/cập nhật, tách riêng khỏi config agent).

## Secrets / Variables cần khai báo trên GitHub UI (chỉ liệt kê tên, không in giá trị)

- `ANTHROPIC_BASE_URL` — base URL của custom provider/gateway (ví dụ endpoint tương thích Anthropic Messages API `/v1/messages`).
- `ANTHROPIC_AUTH_TOKEN` hoặc `ANTHROPIC_API_KEY` — auth token / API key cho gateway.
- Token riêng cho `/devops` (GitHub App / PAT phạm vi tối thiểu) để push `.github/workflows/ci.yml`; các role khác bị khóa sửa các file protected path.

> Các giá trị trên cần được nhập thủ công trong Settings → Secrets and variables → Actions của repository trên GitHub UI.

## Label cần tạo trên GitHub UI

Tạo 7 nhãn sau trong repository:

- `sdlc:intake`
- `sdlc:awaiting-selection`
- `sdlc:implementing`
- `sdlc:security-review`
- `sdlc:testing`
- `sdlc:ready-for-review`
- `sdlc:workflow-change`

> Các nhãn trên cần được tạo thủ công trong Settings → Labels của repository trên GitHub UI.

## Quy tắc bảo mật

- Không in giá trị thật của secret, token, API key, base URL vào log, comment hoặc PR body.
- Tất cả GitHub Action bên thứ ba đã được pin về commit SHA đầy đủ.
- Mọi merge là do người dùng thực hiện; không có auto-merge.
