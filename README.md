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

## Cài skill và plugin cho Claude (theo role)

Mỗi role SDLC được invoke qua `claude-invoke.sh`. Trước khi gọi `claude`, workflow sẽ chạy `claude-setup.sh` để cài plugin và kiểm tra skill được khai báo trong `sdlc.config.yml`.

### Cấu hình trong `sdlc.config.yml`

```yaml
# Plugin cài trước khi invoke claude cho từng role.
# Giá trị là chuỗi plugin cách bằng khoảng trắng (mcp@<tên>, skill@<tên>,
# owner/repo, URL git/https…).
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

4. Workflow sẽ tự động truyền `--accept-command` khi cài (`claude plugin install --yes --accept-command ...`).

### Secrets / Variables cần khai báo trên GitHub

Truy cập Settings → Secrets and variables → Actions (không in giá trị ra log):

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
- `/auto` — chạy toàn luồng, dừng chờ chọn solution
- `/auto --auto-pick` — bỏ qua chờ chọn, chọn phương án khuyến nghị
- `/choose <n>` — giữ PR số n, đóng các PR khác
- `/combine <n>+<m>` — tạo PR kết hợp n và m
- `/new [ý tưởng]` — tạo solution thứ 4
- `/help` — hiển thị bảng lệnh này
