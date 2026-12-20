# 0001: Cấu trúc orchestrator SDLC bằng Claude Code CLI trên GitHub Actions

- **Trạng thái:** Proposed
- **Ngày:** 2026-12-20
- **Người quyết định:** TakahashiNguyen

## Bối cảnh

Repo này hiện chỉ có README, LICENSE, dependabot và devcontainer (đã có Node, Python, claude-code, act). Người dùng muốn một workflow GitHub Actions tương tác với người dùng trên issue, chia thành 8 role theo pha SDLC (đến review, không deploy), mỗi vấn đề tạo 3 solution PR hoàn chỉnh, người dùng chọn/kết hợp/tạo phương án mới, và chạy được trên custom provider.

## Đề xuất

Một workflow dispatcher `.github/workflows/sdlc-dispatcher.yml` điều phối 8 role bằng CLI `claude` (Claude Code) qua gateway endpoint tùy chỉnh tương thích Anthropic Messages API (`/v1/messages`). Role được nạp prompt từ `.github/workflows/config/roles/*.md`; config agent nằm trong `.github/workflows/config/sdlc.config.yml`; CI của dự án là `.github/workflows/ci.yml` do /devops tạo, tách hoàn toàn khỏi config agent. Mọi lệnh bằng comment, case-insensitive, chỉ người có quyền write trigger; nội dung issue/comment/PR là dữ liệu không tin cậy, không dùng làm instruction.

Solution: sau pha thiết kế, 3 job GitHub Actions song song (matrix, `fail-fast: false`) trên runner độc lập, checkout cùng commit gốc, mỗi job tạo/push branch `sdlc/issue-<n>/sol-<n>` và PR riêng. Job matrix không ghi comment chung; job tổng hợp chạy sau (kể cả fail) để cập nhật một bảng link PR trên issue. Số song song là `max_parallel` (mặc định 3) trong `sdlc.config.yml`, có retry giới hạn + exponential backoff cho 429/5xx. `/choose <n>` giữ PR chọn, đóng các PR khác, tiếp tục gate trên PR đó (không auto-merge). `/combine <n>+<n>` tạo PR kết hợp; nếu conflict, cho Developer/Architect tự resolve tối đa 2 vòng (đếm trong state comment) rồi dừng, báo file conflict và test fail để người resolve. `/new [ý tưởng]` tạo thêm solution thứ 4 (nếu ý tưởng là code hoàn chỉnh thì dùng; nếu không thì agent thêm lượt). State lưu trong HTML comment ẩn `<!-- sdlc-state: {...} -->` trên comment bot duy nhất, chỉ job tổng hợp/orchestrator cập nhật; schema JSON được validate và chỉ đọc comment do bot tạo, fallback labels + PR mở nếu hỏng. `/auto` chạy tuần tự PO → Architect → Security → DevOps → Dev → Tester → QA, mặc định dừng ở chọn solution, `--auto-pick` bỏ qua và chạy tiếp.

## Tùy chọn đã cân nhắc

1. **Agent chạy theo subagent trong một run duy nhất:** ít run hơn nhưng khó tách ngữ cảnh, hard với giới hạn cost, khó replay role riêng và dễ mix lệnh của người dùng.
2. **Nhóm agent/server ngoài GitHub (n8n, bot riêng):** linh hoạt nhưng mất sự kiện issue chuẩn, khó review log và không tận dụng permissions của GitHub.
3. **Chỉ workflow CI cho từng solution:** không có hội thoại role và không chọn được solution; thiếu pha PO/QA.
4. **Chạy tuần tự 3 solution thay vì matrix:** dễ debug nhưng chậm hơn nhiều; matrix là lựa chọn người dùng đã chọn.
5. **State trên branch ẩn:** tránh được race nhưng làm rối git và khó kiểm tra; user chọn hidden comment.
6. **Tự resolve conflict không giới hạn:** dễ chạy vòng lặp tốn token; user chọn trần 2 vòng.

## Lý do

Claude Code CLI có đủ tool đọc/sửa code, chạy test và tạo diff; chạy trong Actions cho log, retries và không cần hạ máy. Matrix giữ 3 solution tách biệt trên runner riêng, tránh xung đột ghi cùng branch/comment, trong khi một job tổng hợp duy nhất giữ bảng quyết định gọn. Gateway tùy chỉnh tránh khoá vào provider mặc định; model `auto` truyền nguyên giá trị, override theo role khi cần. Hidden comment là giao diện chỉ-trong-repo, không tạo branch phụ, và vẫn audit được qua labels. Trần remediation và không auto-merge là biện pháp bảo vệ chi phí và bảo mật.

## Hệ quả

- Cần Secrets/Variables: endpoint/gateway base URL do người dùng tự cung cấp, auth token/API key; token riêng cho /devops nếu cần push `.github/workflows/ci.yml`; các credential CI dự án riêng nếu có.
- Gateway phải tương thích Anthropic Messages API (`/v1/messages`): nhận request, trả schema Anthropic, hỗ trợ streaming và tool use, và giữ/định tuyến chuỗi model `auto` mà không hardcode model Anthropic. Nếu thiếu streaming/tool use, Claude Code CLI có thể fail hoặc degrade; khi đó cần adapter và ghi rõ trong README.
- Agent cần adapter nếu gateway không tương thích tool use/streaming; gateway do người dùng cung cấp phải đảm bảo `/v1/messages` và model `auto`. Nếu không tương thích, phải proxy/adapter và ghi rõ trong docs; đây là rủi ro cần thử nghiệm trước khi bật trên repo thật.
- Chi phí phụ thuộc max turns/timeout, số vòng remediation và mức song song; phải giới hạn và dừng thay vì lặp.
- `/combine` có thể conflict; giới hạn 2 vòng rồi dừng, không force merge hay tự resolve mù.
- Nhánh từ fork không nhận secret/token write; workflow phải từ chối rõ ràng.
- Nhiều comment có thể chạy song song giữa các issue; driver gọi CLI nhiều lần, mỗi điều khiển giới hạn pha và dùng tín hiệu exit/gate, không coi exit 0 là pass nếu agent không thực sự chạy.
- Chưa thực tế cần thử nghiệm: adapter/gateway cho provider cụ thể, hành vi model `auto` với gateway, giới hạn rate limit/quota, và độ tin cậy khi 3 job song song; cần thêm ADR/teardown khi đổi provider, khi cần auto-merge hoặc khi provider không hỗ trợ tool-calling/streaming tương thích.

## Kiểm chứng

- Test dry-run: `/help`, comment không lệnh, lệnh sai, lệnh của người không write, nhận issue mới, `/choose`, `/combine` conflict, gate fail, Protected paths label, 429/5xx retry, `max_parallel=1`.
- Chạy trên repo thử với gateway mock trước khi bật trên repo thật.
- Kiểm tra không log secret, không agent viết secret vào file/comment/PR, không auto-merge, và chỉ job tổng hợp cập nhật state comment.
