# Hop dong state (SDLC state comment)

State duoc luu nhu JSON co cau truc trong mot HTML comment an 1 tren mot comment trang thai cua bot duy nhat:

```html
<!-- sdlc-state: { ... } -->
```

## Schema (JSON)

Doi tuong cap cao:

| key | kieu | nghia |
| --- | ---- | ----- |
| `version` | number | Phi ban schema, vi du `1`. |
| `issue` | number | So issue goc. |
| `phase` | string | Pha SDLC: intake, requirements, design, security, implementation, test, review. |
| `auto_step` | number | Buoc hien tai trong chuoi role `/auto` (1-7). |
| `solutions` | array | Mot entry moi PR phuong an. |
| `selected` | number hoac null | Chi so solution da chon, hoac null neu chua chon. |
| `combined_pr` | number hoac null | So PR ket hop, hoac null. |
| `remediation` | object | Bo dem lam lai moi solution duoc index theo branch/id. |
| `updated_at` | string | Thoi gian cap nhat cuoi cung ISO-8601 UTC. |
| `updated_by` | string | Dinh danh job da thay doi cuoi cung state (orchestrator hoac aggregation job id). |

Moi entry `solutions[]`:

| key | kieu | nghia |
| --- | ---- | ----- |
| `id` | number | Chi so solution, bat dau tu 1. |
| `branch` | string | Nhanh `sdlc/issue-<n>/sol-<id>`. |
| `pr` | number | So PR solution. |
| `status` | string | open / choosing / selected / rejected / combined / failed / gate-fail. |
| `gate` | string | Ket qua gate: pending / pass / fail / not-run. |
| `rounds` | number | So vong lam lai da chi tieu (gioi han boi `remediation_rounds`). |

## Luat

- Chi nhan comment state hop le la comment duoc bot viet va chua marker dung
  `<!-- sdlc-state: ... -->` voi body la doi tuong JSON.
- Moi ghi state phai qua kiem tra JSON (parse va kiem tra truong schema).
  Neu parse that hoac truong bat buoc bi thieu, coi state nhu khong hop le: fallback
  doc tu labels + PR mo tren issue, bao loi state hong cho nguoi, va khong ghi
  cho den khi state duoc sua.
- Chi job orchestrator va job aggregation duoc cap nhat comment state.
  Cac role job khong duoc cham no, de tranh tranh chung giua cac job matrix chay song song.
- Tat ca thoi gian dung `updated_at` dang ISO-8601 UTC va `updated_by` ten job
  da thay doi.
- Mot comment state thay the comment truoc do (cung bot comment duoc sua tai chinh);
  khong bao gio them nhieu comment state cung 1 issue.
