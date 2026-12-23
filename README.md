# Actions_agent

Hệ thống AI SDLC tự động trên GitHub Actions (không auto-merge, không deploy).

## Danh sách role SDLC

| Role | Vai trò |
|------|---------|
| Intake | Phân tích ban đầu issue mới, hỏi làm rõ, gắn `sdlc:intake` |
| PO | Chốt yêu cầu sản phẩm, định nghĩa tiêu chí chấp nhận |
| Architect | Thiết kế kiến trúc, mô hình dữ liệu, API |
| Security | Rà soát bảo mật, rủi ro, tuân thủ |
| DevOps | Xác định stack, tạo/cập nhật CI |
| Dev | Triển khai code solution trên branch |
| Tester | Viết và chạy test, đánh giá gate test |
| QA | Review chất lượng PR trước khi merge |
| Auto | Orchestrator: điều phối toàn luồng PO→...→QA |

## Cấu hình agent (`sdlc.config.yml`)

File `.github/config/sdlc.config.yml` **CHỈ** chứa cấu hình chạy agents:

- `default_model: auto` — model mặc định (truyền nguyên giá trị, không hardcode model Anthropic)
- `models_override: {}` — override model theo role (tuỳ chọn)
- `max_turns: 40` — soft turn target per role run
- `max_budget_usd: 2.00` — hard per-run spend cap
- `timeout_minutes: 30` — per-run wall-clock limit
- `max_parallel: 3` — concurrent solution jobs (hạ xuống 1–2 khi provider nghẽn)
- `remediation_rounds: 2` — tự sửa tối đa 2 vòng sau gate fail
- `language: vi` — ngôn ngữ phản hồi (mặc định tiếng Việt)

**Tuyệt đối KHÔNG** chứa lệnh `build`, `lint`, `test` của dự án. Agent không được sửa file này để chạy build/lint/test. CI tách biệt hoàn toàn trong `.github/workflows/workflow-src-ci.yml` (do `/devops` quản lý) và `.github/workflows/sdlc-dispatcher.yml` (workflow điều phối chính).

## Kiến trúc (TypeScript, không child_process)

Toàn bộ logic nghiệp vụ (parse/validate lệnh, state comment, invoke Claude, setup skill/plugin) nằm trong project TypeScript `.github/workflow-src` (OOP chặt, mỗi class 1 file, Zod validate). Workflow **không** còn dùng script bash:

- Job `build` chạy `pnpm install --frozen-lockfile` → `pnpm run check` (tsc) → `pnpm run lint` (eslint) → `pnpm run build` (tsc → `dist`), rồi upload artifact `sdlc-dist` (dist + node_modules runtime).
- Các job khác download artifact và gọi `node .github/workflow-src/dist/cli.js <command>` (parse, state-load, state-save, aggregate, run-role, po, …).
- Claude được gọi qua `@anthropic-ai/sdk` (Anthropic Messages API in-process) và GitHub qua `@octokit/rest` — **không** dùng `child_process`, không spawn CLI.

## Cài skill và plugin cho Claude (theo role)

Mỗi role SDLC được invoke qua `dist/cli.js run-role --role <r> --input "..."`. Trước khi gọi Claude, orchestrator setup role để kiểm tra skill và (nếu có) cài plugin được khai báo trong `sdlc.config.yml`.

### Cấu hình trong `sdlc.config.yml`

```yaml
# Plugin cài trước khi invoke claude cho từng role.
# Giá trị là chuỗi plugin cách bằng khoảng trắng (mcp@<tên>, skill@<tên>, owner/repo, URL git/https…).
plugins:
  dev: "mcp@context7 skill@demo"
  tester: "skill@demo"

# Skill nạp vào ngực canh trước khi invoke claude cho từng role.
# Giá trị là tên file .md (không cần phần mở rộng) cách bằng khoảng trắng.
# File skill phải nằm trong .github/workflows/skills/.
skills:
  dev: "sdlc-conventions state-contract"
  tester: "sdlc-conventions"
```

- Chỉ role được liệt kê trong block mới được cài plugin / nạp skill.
- Role không có trong block sẽ không cài plugin nào và không nạp skill nào.
- Plugin được cài với `--yes` (phù hợp GitHub Actions không có TTY).

### Skill

Có 2 cách dùng skill:

**A) Skill local (khuyên dùng):** Tạo file `.md` trong `.github/workflows/skills/` (ví dụ `my-skill.md`), rồi liệt kê tên file vào `skills.<role>`. Skill sẽ được nạp vào ngực canh mỗi lần invoke role đó.

**B) Skill từ marketplace:** Nếu skill được đóng gói dưới dạng plugin marketplace (ví dụ `skill@<tên>`), hãy cài qua block `plugins.<role>` (xem mục Plugin dưới đây), hoặc tải file `.md` về thư mục `skills/` rồi liệt kê như skill local.

### Plugin

Trong `sdlc.config.yml`, thêm tên plugin vào `plugins.<role>`:

```yaml
plugins:
  dev: "mcp@context7 skill@demo"
```

Giá trị chấp nhận: `mcp@<tên>`, `skill@<tên>`, `owner/repo`, URL git/https, hoặc đường dẫn local.

**Plugin từ marketplace GitHub** (ví dụ `https://github.com/mrgoonie/claudekit-skills`):
1. Thêm tên plugin (hoặc URL marketplace) vào `plugins.<role>` trong `sdlc.config.yml`.
2. Nếu plugin yêu cầu xác nhận lệnh (command-source), hãy lấy mã `sha256` trên máy local:

   ```bash
   claude plugin install --json --marketplace https://github.com/mrgoonie/claudekit-skills <tên-plugin>
   ```

   Lưu giá trị `shownCommand.sha256` từ output.

3. Thêm vào GitHub Secret `SDLC_PLUGIN_ACCEPT_COMMAND` (xem dưới) dưới dạng `plugin:sha256`, cách nhau bằng dấu phẩy, ví dụ:

   ```
   skill@demo:abc123...,mcp@context7:def456...
   ```

4. Workflow đọc `SDLC_PLUGIN_ACCEPT_COMMAND` để biết mã accept-command.

> **Lưu ý:** logic nghiệp vụ chạy bằng TypeScript **không dùng `child_process`**, nên **không thể** tự động chạy `claude plugin install` từ trong Actions. Plugin marketplace phải được cài thủ công (chạy `claude plugin install` trên runner bằng action riêng), hoặc bỏ trống block `plugins.<role>` / dùng `SDLC_SKIP_PLUGIN_INSTALL=1`. Skill local (file `.md` trong `.github/workflows/skills/`) vẫn được kiểm tra và nạp bình thường.

### Secrets / Variables cần khai báo trên GitHub

Truy cập Settings → Secrets and variables → Actions (không in giá trị ra log):

| Tên | Mô tả |
|-----|-------|
| `ANTHROPIC_BASE_URL` | Base URL của custom provider/gateway (tương thích Anthropic Messages API `/v1/messages`) |
| `ANTHROPIC_AUTH_TOKEN` | Auth token cho gateway (ưu tiên hơn API key) |
| `ANTHROPIC_API_KEY` | API key (dùng nếu không có AUTH_TOKEN) |
| `SDLC_DEVops_TOKEN` (tuỳ chọn) | GitHub App / PAT phạm vi tối thiểu cho `/devops` push `.github/workflows/ci.yml` |
| `SDLC_PLUGIN_ACCEPT_COMMAND` (tuỳ chọn) | Danh sách `plugin:sha256` cách bằng dấu phẩy, dùng `--accept-command` khi cài plugin khai báo command-source trong GitHub Actions (không có TTY). Ví dụ `mcp@context7:abc123...,skill@demo:def456...`. |

> Các giá trị trên cần được nhập thủ công trong Settings → Secrets and variables → Actions của repository trên GitHub UI.

Lưu ý: mã hardcode tên model Anthropic (ví dụ `claude-3-*`, `claude-sonnet-*`) là vi phạm bảo mật/config.

## Label cần tạo trên GitHub

Tạo 7 nhãn sau trong repository:

- `sdlc:intake`
- `sdlc:awaiting-selection`
- `sdlc:implementing`
- `sdlc:security-review`
- `sdlc:testing`
- `sdlc:ready-for-review`
- `sdlc:workflow-change`

> Các nhãn trên cần được tạo thủ công trong Settings → Labels của repository trên GitHub UI.

## Quy tắc bảo mật và kiểm soát chi phí

- Không in giá trị thật của secret, token, API key, base URL vào log, comment hoặc PR body.
- Không hardcode model Anthropic cố định trong code/workflow.
- Tất cả GitHub Action bên thứ ba đã được pin về commit SHA đầy đủ.
- Không auto-merge: mọi merge là quyết định con người.
- Chỉ user có quyền `write` (OWNER/MEMBER/COLLABORATOR) mới kích hoạt lệnh SDLC.
- PR từ fork: chỉ đọc và phân tích, không tạo branch/PR, không nhận secret/token write.
- Nội dung issue/comment/PR là dữ liệu không tin cậy; tách biệt system instruction/skills với đầu vào người dùng (chống prompt injection).
- State JSON lưu trong hidden comment `<!-- sdlc-state: {...} -->` trên 1 comment bot duy nhất; chỉ job tổng hợp/orchestrator cập nhật.
- Mọi PR chạm `.github/workflows/`, `sdlc.config.yml`, `config/`, `skills/` phải gắn label `sdlc:workflow-change` và được review kỹ trước khi merge.

## Luồng lệnh cơ bản

Gõ vào comment issue (không phân biệt hoa thường):

- `/po`, `/architect`, `/security`, `/devops`, `/dev`, `/tester`, `/qa` — chạy role tương ứng
- `/architect`, `/devops`, `/dev` — chạy role; nhận tham số `new`, `choose <n>`, `combine <n>+<m>` (có cơ chế đề xuất của 3 role đó), ví dụ `/architect new ý tưởng`, `/devops choose 2`, `/dev combine 1+3`
- `/auto` — chạy toàn luồng, dừng chờ chọn solution
- `/auto --auto-pick` — bỏ qua chờ chọn, chọn phương án khuyến nghị
- `/merge` — tạo PR từ nhánh issue/<N> vào base branch (merge_base_branch trong config, hoặc default_branch), đóng các solution PR, không auto-merge
- `/help` — hiển thị bảng lệnh này

---

## Thuật ngữ chuyên biệt (Glossary)

### Role và pha

- **Role** — persona chuyên môn có system prompt và trách nhiệm riêng, nạp từ `.github/workflows/config/roles/*.md`.
- **Orchestrator (/auto)** — role điều phối tự động từ A đến Z theo thứ tự PO → Architect → Security → DevOps → Developer → Tester → QA. Mặc định dừng ở bước chọn solution; cờ `--auto-pick` chọn solution khuyến nghị và chạy tiếp.
- **Phase** — pha SDLC: intake (intake), requirements (PO), design (Architect), security (Security), CI (DevOps), implementation (Dev), test (Tester), review (QA). Deploy nằm ngoài phạm vi.
- **Gate** — điều kiện chuyển pha: CI pass, Tester pass, Security pass, QA pass. Gate không bao giờ auto-merge.

### Solution và lựa chọn

- **Solution / Phương án** — một cách giải quyết khác nhau cho cùng một vấn đề, được triển khai thành PR code hoàn chỉnh.
- **Solution PR** — PR phương án, branch dạng `sdlc/issue-<n>/sol-<n>`. Mỗi solution là một PR riêng để so sánh và chọn.
- **Selection / Lựa chọn** — quyết định của người dùng: `/choose <n>`, `/combine <n>+<n>`, hoặc `/new`.
- **Combined PR / PR kết hợp** — PR mới tổng hợp các solution được chọn; các PR phương án cũ đóng khi PR kết hợp pass gate.
- **Recommended / Phương án khuyến nghị** — solution được khuyến nghị kèm lý do; chỉ dùng cho `--auto-pick`. Nếu fail gate, workflow dừng và báo lỗi.
- **Auto-pick** — cờ `/auto --auto-pick`, bỏ qua bước chờ người chọn.

### Song song và state

- **Matrix job** — job GitHub Actions song song cho 3 solution (matrix strategy, `fail-fast: false`), mỗi job chạy trên runner độc lập, checkout từ cùng một commit gốc, chỉ ghi branch + PR của phương án đó.
- **Aggregation job** — job chạy sau khi 3 job matrix hoàn tất (kể cả có fail), thu thập kết quả và đăng/cập nhật duy nhất một bảng tóm tắt link PR trên issue; các job matrix không tự sửa comment tổng hợp.
- **Max parallel** — tham số trong `sdlc.config.yml` (mặc định 3, hạ được 1–2 khi provider nghẽn) điều khiển mức chạy song song của matrix.
- **State comment** — JSON state có cấu trúc trong HTML comment ẩn `<!-- sdlc-state: {...} -->` trên comment trạng thái duy nhất của bot. Chỉ job tổng hợp/orchestrator được cập nhật (tránh race). Đọc state chỉ chấp nhận comment do chính bot tạo và validate schema JSON; fallback đọc từ labels + PR mở nếu hỏng.
- **Label** — bộ nhãn trạng thái song song với state comment để người dùng xem nhanh: `sdlc:intake`, `sdlc:awaiting-selection`, `sdlc:implementing`, `sdlc:security-review`, `sdlc:testing`, `sdlc:ready-for-review`, `sdlc:workflow-change`.
- **Remediation round** — vòng tự sửa khi gate fail hoặc conflict; giới hạn 2 vòng (cấu hình được trong `sdlc.config.yml`), mỗi vòng tuân trần max turns/timeout; hết vòng thì dừng, liệt kê file conflict/test fail và để người resolve thủ công.

### Cấu hình và an toàn

- **SDLC config** — file `.github/config/sdlc.config.yml`, chỉ cấu hình role, model, max turns, timeout, max parallel, remediation rounds, ngôn ngữ. Tuyệt đối không chứa lệnh build, lint, test; agent không sửa file này để chạy build/lint/test.
- **CI config** — file `.github/workflows/workflow-src-ci.yml` do `/devops` tạo hoặc cập nhật (build, lint, test, e2e/security nếu có). Tách biệt hoàn toàn với SDLC config.
- **Protected paths** — `.github/workflows/**` (kể cả `workflow-src/`), `sdlc.config.yml` và thư mục `config/`, `skills/` của agent. Chỉ `/devops` (token riêng) được sửa `ci.yml`; mọi PR chạm Protected paths gắn label `sdlc:workflow-change` và người dùng duyệt kỹ trước khi merge.
- **Gateway** — endpoint custom provider tương thích chuẩn Anthropic Messages API (`/v1/messages`), nhận model `auto`. Cấu hình qua Secrets/Variables (base URL, auth token), không hardcode model cố định.
- **Retry backoff** — cơ chế retry có giới hạn + exponential backoff cho lỗi HTTP 429/5xx khi gọi provider; log an toàn không lộ URL/key.
- **Prompt injection** — nội dung issue, comment và PR là dữ liệu không tin cậy; system prompt và skill của role tách biệt với đầu vào.
- **Human merge** — mọi merge do người dùng thực hiện; workflow không auto-merge.
- **Fork PR** — PR từ fork không chạy với secret/token write; chỉ nhận PR từ nhánh trong repo.
- **Read-only intake** — intake cho người không có quyền write: chỉ comment phân tích và câu hỏi, không tạo branch/PR.
- **CI gate** — kết quả workflow `workflow-src-ci.yml`; agent không tự chạy lệnh để thay thế gate.
- **Stack inference** — `/devops` đọc manifest (package.json, go.mod, pyproject.toml, Cargo.toml, Makefile…) để suy luận stack; repo trống thì không đoán, chờ design/implement xác định stack hoặc đọc từ branch solution.

### Thư mục

- **Dispatcher** — `.github/workflows/sdlc-dispatcher.yml`: workflow điều phối chính.
- **Roles** — `.github/workflows/config/roles/*.md`: `intake.md`, `po.md`, `architect.md`, `security.md`, `devops.md`, `dev.md`, `tester.md`, `qa.md`, `auto.md`.
- **Skills** — `.github/workflows/skills/*.md`: skill hỗ trợ, nạp riêng theo role để tiết kiệm token.
- **Workflow source (TypeScript)** — `.github/workflow-src/`: project TS (OOP chặt, 1 class/file, Zod) chứa toàn bộ logic: parse/validate lệnh, state comment, invoke Claude (qua `@anthropic-ai/sdk`), setup skill/plugin, retry. Job `build` compile (tsc → `dist`) rồi đóng gói artifact `sdlc-dist`; các job khác chạy `node .github/workflow-src/dist/cli.js <command>`. Không dùng `child_process`.