# Hợp đồng state (SDLC state comment)

State được lưu như JSON có cấu trúc trong một HTML comment ẩn một trên một comment trạng thái của bot duy nhất:

```html
<!-- sdlc-state: { ... } -->
```

## Schema (JSON)

Đối tượng cấp cao:

| key | kieu | nghia |
| --- | ---- | ----- |
| `version` | number | Phi bản schema, ví dụ `1`. |
| `issue` | number | Số issue gốc. |
| `phase` | string | Phase SDLC: intake, requirements, design, security, implementation, test, review. |
| `auto_step` | number | Bước hiện tại trong chuỗi role `/auto` (1-7). |
| `solutions` | array | Một entry mới PR phương án.
| `selected` | number hoặc null | Chỉ số solution đã chọn, hoặc null nếu chưa chọn. |
| `combined_pr` | number hoặc null | Số PR kết hợp, hoặc null. |
| `remediation` | object | Bộ làm lại mỗi solution được index theo branch/id. |
| `updated_at` | string | Thời gian cập nhật cuối cùng ISO-8601 UTC. |
| `updated_by` | string | Định danh job đã thay đổi cuối cùng state (orchestrator hoặc aggregation job id). |

Moi entry `solutions[]`:

| key | kieu | nghia |
| --- | ---- | ----- |
| `id` | number | Chỉ số solution, bắt đầu từ 1. |
| `branch` | string | Nhánh `sdlc/issue-<n>/sol-<id>`. |
| `pr` | number | Số PR solution. |
| `status` | string | open / choosing / selected / rejected / combined / failed / gate-fail. |
| `gate` | string | Kết quả gate: pending / pass / fail / not-run. |
| `rounds` | number | Số vòng làm lại đã chỉ tiêu (giới hạn bởi `remediation_rounds`). |

## Luat

- Chỉ nhận comment state hợp lệ là comment được bot viết và chứa marker đúng
  `<!-- sdlc-state: ... -->` với body là đối tượng JSON.
- Mọi ghi state phải qua kiểm tra JSON (parse và kiểm tra trường schema).
  Nếu parse thất hoặc trường bắt buộc bị thiếu, coi state như không hợp lệ: fallback
  đọc từ labels + PR mở trên issue, báo lỗi state hỏng cho người, và không ghi
  cho đến khi state được sửa.
- Chỉ job orchestrator và job aggregation được cập nhật comment state.
  Các role job không được chạm nó, để tránh xung đột giữa các job matrix chạy song song.
- Tất cả thời gian dùng `updated_at` dạng ISO-8601 UTC và `updated_by` tên job
  đã thay đổi.
- Một comment state thay thế comment trước đó (cùng bot comment được sửa tại chính);
  không bao giờ thêm nhiều comment state cùng 1 issue.
