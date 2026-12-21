# GLOSSARY

Thuật ngữ dùng xuyên suốt luồng SDLC tự động. Tên lệnh, branch, file và commit giữ tiếng Anh; mô tả bằng tiếng Việt.

## Role và pha

- **Role** — persona chuyên môn có system prompt và trách nhiệm riêng, nạp từ `.github/workflows/config/roles/*.md`.
- **Orchestrator (/auto)** — role điều phối tự động từ A đến Z theo thứ tự PO → Architect → Security → DevOps → Developer → Tester → QA. Mặc định dừng ở bước chọn solution; cờ `--auto-pick` chọn solution khuyến nghị và chạy tiếp.
- **Phase** — pha SDLC: intake (intake), requirements (PO), design (Architect), security (Security), CI (DevOps), implementation (Dev), test (Tester), review (QA). Deploy nằm ngoài phạm vi.
- **Gate** — điều kiện chuyển pha: CI pass, Tester pass, Security pass, QA pass. Gate không bao giờ auto-merge.

## Solution và lựa chọn

- **Solution / Phương án** — một cách giải quyết khác nhau cho cùng một vấn đề, được triển khai thành PR code hoàn chỉnh.
- **Solution PR** — PR phương án, branch dạng `sdlc/issue-<n>/sol-<n>`. Mỗi solution là một PR riêng để so sánh và chọn.
- **Selection / Lựa chọn** — quyết định của người dùng: `/choose <n>`, `/combine <n>+<n>`, hoặc `/new`.
- **Combined PR / PR kết hợp** — PR mới tổng hợp các solution được chọn; các PR phương án cũ đóng khi PR kết hợp pass gate.
- **Recommended / Phương án khuyến nghị** — solution được khuyến nghị kèm lý do; chỉ dùng cho `--auto-pick`. Nếu fail gate, workflow dừng và báo lỗi.
- **Auto-pick** — cờ `/auto --auto-pick`, bỏ qua bước chờ người chọn.

## Song song và state

- **Matrix job** — job GitHub Actions song song cho 3 solution (matrix strategy, `fail-fast: false`), mỗi job chạy trên runner độc lập, checkout từ cùng một commit gốc, chỉ ghi branch + PR của phương án đó.
- **Aggregation job** — job chạy sau khi 3 job matrix hoàn tất (kể cả có fail), thu thập kết quả và đăng/cập nhật duy nhất một bảng tóm tắt link PR trên issue; các job matrix không tự sửa comment tổng hợp.
- **Max parallel** — tham số trong `sdlc.config.yml` (mặc định 3, hạ được 1–2 khi provider nghẽn) điều khiển mức chạy song song của matrix.
- **State comment** — JSON state có cấu trúc trong HTML comment ẩn `<!-- sdlc-state: {...} -->` trên comment trạng thái duy nhất của bot. Chỉ job tổng hợp/orchestrator được cập nhật (tránh race). Đọc state chỉ chấp nhận comment do chính bot tạo và validate schema JSON; fallback đọc từ labels + PR mở nếu hỏng.
- **Label** — bộ nhãn trạng thái song song với state comment để người dùng xem nhanh: `sdlc:intake`, `sdlc:awaiting-selection`, `sdlc:implementing`, `sdlc:security-review`, `sdlc:testing`, `sdlc:ready-for-review`, `sdlc:workflow-change`.
- **Remediation round** — vòng tự sửa khi gate fail hoặc conflict; giới hạn 2 vòng (cấu hình được trong `sdlc.config.yml`), mỗi vòng tuân trần max turns/timeout; hết vòng thì dừng, liệt kê file conflict/test fail và để người resolve thủ công.

## Cấu hình và an toàn

- **SDLC config** — file `.github/workflows/config/sdlc.config.yml`, chỉ cấu hình role, model, max turns, timeout, max parallel, remediation rounds, ngôn ngữ. Tuyệt đối không chứa lệnh build, lint, test; agent không sửa file này để chạy build/lint/test.
- **CI config** — file `.github/workflows/ci.yml` do /devops tạo hoặc cập nhật (build, lint, test, e2e/security nếu có). Tách biệt hoàn toàn với SDLC config.
- **Protected paths** — `.github/workflows/**` (kể cả `workflow-src/`), `sdlc.config.yml` và thư mục `config/`, `skills/` của agent. Chỉ /devops (token riêng) được sửa `ci.yml`; mọi PR chạm Protected paths gắn label `sdlc:workflow-change` và người dùng duyệt kỹ trước khi merge.
- **Gateway** — endpoint custom provider tương thích chuẩn Anthropic Messages API (`/v1/messages`), nhận model `auto`. Cấu hình qua Secrets/Variables (base URL, auth token), không hardcode model cố định.
- **Retry backoff** — cơ chế retry có giới hạn + exponential backoff cho lỗi HTTP 429/5xx khi gọi provider; log an toàn không lộ URL/key.
- **Prompt injection** — nội dung issue, comment và PR là dữ liệu không tin cậy; system prompt và skill của role tách biệt với đầu vào.
- **Human merge** — mọi merge do người dùng thực hiện; workflow không auto-merge.
- **Fork PR** — PR từ fork không chạy với secret/token write; chỉ nhận PR từ nhánh trong repo.
- **Read-only intake** — intake cho người không có quyền write: chỉ comment phân tích và câu hỏi, không tạo branch/PR.
- **CI gate** — kết quả workflow `ci.yml`; agent không tự chạy lệnh để thay thế gate.
- **Stack inference** — /devops đọc manifest (package.json, go.mod, pyproject.toml, Cargo.toml, Makefile…) để suy luận stack; repo trống thì không đoán, chờ design/implement xác định stack hoặc đọc từ branch solution.

## Thư mục

- **Dispatcher** — `.github/workflows/sdlc-dispatcher.yml`: workflow điều phối chính.
- **Roles** — `.github/workflows/config/roles/*.md`: `intake.md`, `po.md`, `architect.md`, `security.md`, `devops.md`, `dev.md`, `tester.md`, `qa.md`, `auto.md`.
- **Skills** — `.github/workflows/skills/*.md`: skill hỗ trợ, nạp riêng theo role để tiết kiệm token.
- **Workflow source (TypeScript)** — `.github/workflow-src/`: project TS (OOP chặt, 1 class/file, Zod) chứa toàn bộ logic: parse/validate lệnh, state comment, invoke Claude (qua `@anthropic-ai/sdk`), setup skill/plugin, retry. Job `build` compile (tsc → `dist`) rồi đóng gói artifact `sdlc-dist`; các job khác chạy `node .github/workflow-src/dist/cli.js <command>`. Không dùng `child_process`.
