# MVP1 — trạng thái

Định nghĩa làm việc của MVP1: 6 tool lõi chạy được và test kỹ ở local,
schema structured output và validator, system prompt v1. Chưa đẩy code
lên GitHub; repo `nam1981/highschool-equation` đang private và trống,
đẩy lần đầu khi MVP1 được duyệt.

## Đã xong

1. Lõi TypeScript strict, không phụ thuộc runtime:
   - `src/rational.ts` — số hữu tỉ chính xác bằng BigInt, tách thừa số
     chính phương/lập phương để rút gọn căn.
   - `src/ast.ts` — parser biểu thức một ẩn (ký hiệu học sinh gõ, nhân
     ẩn, trị tuyệt đối, căn), in chuỗi và LaTeX, lấy mẫu số và biểu thức
     dưới căn từ biểu thức gốc.
   - `src/poly.ts` — đa thức hệ số hữu tỉ, chia đa thức, ứng viên nghiệm
     hữu tỉ, phân tích nhân tử trên số hữu tỉ gồm thừa số bậc hai nguyên
     của bậc 4 hồi quy.
   - `src/constant.ts` — hằng số chính xác dạng tổng `a`, `a*sqrt(m)`,
     `a*cbrt(m)` để nghiệm và phép thay nghiệm không xấp xỉ.
2. 6 tool lõi trong `src/tools.ts` với registry `TOOLS` và điểm vào
   `callTool`, lỗi trả cấu trúc để LLM tự sửa.
3. `src/schema.ts` — schema structured output và `validateOutput`.
4. `src/prompt.ts` — system prompt v1.
5. `src/cli.ts` — thử nhanh từng tool từ dòng lệnh.

## Kiểm chứng

- `npm run typecheck`: TypeScript strict, sạch.
- `npm test`: 32 test đạt, gồm unit test từng tool và oracle chain.
- Oracle chain: chuỗi tool viết tay giải đúng 479/479 case của bộ đề
  eval giữ ngoài repo (test 240, extension 40, stress 128, dev 71).
  Đây là kiểm tra cổng đo trước khi đo LLM dùng tool.
- Quá trình test đã bắt và sửa các lỗi thật: điều kiện mẫu bị rút gọn
  mất, `-x^2` parse thành `(-x)^2`, hệ số phân số không nhận là đa
  thức, thừa số bậc hai đối xứng của bậc 4 hồi quy, đa thức 0 làm vỡ
  việc lấy bậc.

## Chưa làm, ngoài MVP1

1. Nối LLM thật vào vòng gọi tool và eval so cặp có tool/không tool trên
   bộ đề đóng băng.
2. `detect_structure` nhận diện trùng phương/hồi quy/ẩn phụ, chỉ thêm
   nếu eval cho thấy LLM chọn sai chiến lược.
3. Nghiệm gần đúng cho bậc cao không đơn giản hoá được.
4. Bài toán đố, tham số m, bất phương trình.
5. Đẩy code lên GitHub lần đầu sau khi MVP1 được duyệt. Lưu ý GitHub App
   chưa được cấp quyền vào repo mới; lúc đẩy cần anh chọn repo trong
   trang cài đặt của App, hoặc đẩy bằng đường khác anh chốt.


## Cổng kiểm chứng vòng tròn (thêm 2026-12-15)

`src/roundtrip.ts` kiểm chứng đề đã in ra bằng đường độc lập: giải lại
chỉ bằng 6 tool lõi và so loại bài, bậc, toàn bộ tập nghiệm với đáp án
lưu kèm. Đây là công cụ nội bộ của quy trình sinh đề, không nằm trong
`TOOLS` đưa cho LLM. Chạy bằng
`node src/cli.ts verify-cases <file.jsonl> [...]`, mã thoát khác 0 nếu
có câu không qua. Bộ đề eval hiện tại đạt 479/479. Cổng này phát hiện
thêm 2 lỗi tool đã sửa: đánh giá số học luỹ thừa nguyên tại cơ số âm,
và parser gộp `(x-1)^2/(x-1)` làm mất điều kiện mẫu.


## Hộp đen solve_equation (chốt lại 2026-12-15)

Nam chốt đổi kiến trúc: hộp đen giải hộ được thì quá tốt, LLM chỉ đóng
vai trò giải thích cho học sinh mà không sợ nhầm lẫn. Nguyên tắc cũ
"không làm hộp đen" bị thay thế. `src/solver.ts` giải trọn bài bằng 6
tool lõi và trả vết lời giải từng bước đã kiểm chứng: mỗi bước có id,
phương trình trước/sau, điều kiện, lý do, và nghiệm bị loại kèm lý do.
LLM theo `SYSTEM_PROMPT_V2` gọi `solve_equation` đúng một lần, chỉ viết
lời giảng gắn theo id bước, không tự sinh số; hệ thống hiển thị phương
trình và kết luận từ vết, không lấy từ văn bản LLM.
`checkExplanation` bắt số lạ trong lời giảng để yêu cầu viết lại.
Hộp đen khớp đáp án lưu trên 479/479 câu eval; dạng không đơn giản hoá
được báo `solved_partial`/`unsupported`, không bịa bước. Eval từ nay đo
độ trung thành của lời giảng so với vết, không đo khả năng giải của LLM.
