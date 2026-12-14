# highschool-equation

Repo: https://github.com/lyai-internal/highschool-equation · Web: https://vung.daydemy.com

Bộ tool cho LLM giải phương trình một ẩn cho học sinh cấp 2 Việt Nam, với
structured output để verify, eval, hiển thị và giảng bài.

Viết bằng TypeScript strict, không phụ thuộc runtime nào: lõi số hữu tỉ
chính xác bằng BigInt, parser biểu thức, đa thức và phân tích nhân tử tự
viết trong `src/`. Chạy được ở Node và trình duyệt.

Nguyên tắc: không hộp đen giải hộ toàn bộ, không vi mô hoá từng phép
tính. Đơn vị tool là một thao tác học sinh làm trên giấy; phần số học xấu
và tìm nghiệm giao cho máy tính chính xác, còn chọn chiến lược, giải
thích và giảng bài là việc của LLM. Bậc cao chỉ giải chính xác các dạng
đơn giản hoá được bằng kiến thức cấp 2; dạng không đơn giản hoá được báo
giải một phần, không bịa bước.

## 6 tool lõi

1. `parse_equation` — đọc và chuẩn hoá đề: bậc, loại bài, hệ số, điều
   kiện xác định. Hiểu ký hiệu học sinh gõ: `x²`, dấu phẩy thập phân,
   `sqrt(...)`, `|...|`. Thập phân được hiểu chính xác, `0,3 = 3/10`.
   Điều kiện mẫu khác 0 không bị mất khi biểu thức rút gọn được, ví dụ
   `(3x-3)/(x-1)` vẫn giữ điều kiện `x - 1 != 0`.
2. `transform_equation` — một thao tác biến đổi có tên: khai triển, thu
   gọn, chuyển vế, chia hệ số chung, đặt nhân tử chung, hoàn thành bình
   phương, đặt ẩn phụ kèm điều kiện, khử mẫu, bình phương hai vế, chia
   trường hợp trị tuyệt đối, cộng/nhân hai vế. Trả phương trình mới kèm
   quan hệ tương đương hay hệ quả và điều kiện phát sinh.
3. `factor_polynomial` — phân tích nhân tử trên số hữu tỉ theo mức gợi ý
   `candidates` / `one_factor` / `full`, kèm ứng viên nghiệm hữu tỉ và
   bội của nghiệm. Tìm được cả thừa số bậc hai nguyên của bậc 4 hồi quy.
4. `solve_low_degree` — giải chính xác bậc 1, bậc 2 (gồm Δ, Δ', Viète,
   nghiệm kép, vô nghiệm, vô số nghiệm) và dạng luỹ thừa thuần như
   `x^3 = 5`, `x^4 = 16`.
5. `verify` — kiểm chứng tương đương hai phương trình, phân tích nhân tử
   đúng hay sai, thay nghiệm vào phương trình gốc để loại nghiệm ngoại
   lai, và điều kiện xác định. Thay nghiệm đa thức bằng số học căn thức
   chính xác, không xấp xỉ.
6. `simplify_exact` — rút gọn chính xác biểu thức số và căn thức, ví dụ
   `sqrt(72)/2 = 3*sqrt(2)`.

Mọi tool nhận và trả JSON-serializable; lỗi trả dạng
`{ ok: false, error: { code, message_vi } }` để LLM đọc và tự sửa.
Điểm vào duy nhất: `callTool(name, args)`. Danh mục tool kèm mô tả và
JSON schema tham số nằm ở `TOOLS`, dùng trực tiếp cho function calling.

## Structured output và system prompt

- `SOLUTION_OUTPUT_SCHEMA`: schema JSON cho lời giải gồm `problem`,
  `plan`, `steps`, `solution`, `verification`, `teaching`, `status`.
  Nghiệm bị loại vẫn liệt kê kèm lý do để giảng nghiệm ngoại lai.
- `validateOutput(data)`: kiểm tra cấu trúc và tính nhất quán, ví dụ
  `solved_exact` bắt buộc đã verify bước và nghiệm.
- `SYSTEM_PROMPT_V1`: luật dùng tool cho LLM, gồm parse trước, không tự
  tính Δ hay tìm nghiệm hữu tỉ, tối đa 8 lần gọi tool, bắt buộc verify
  trước kết luận, không giải được thì báo một phần, chỉ trả JSON.

Thiết kế đầy đủ ở [docs/DESIGN.md](docs/DESIGN.md), trạng thái MVP1 ở
[docs/MVP1.md](docs/MVP1.md).

## Chạy thử

Cần Node 22 trở lên (chạy TypeScript trực tiếp, không cần build).

```bash
npm install
node src/cli.ts parse "x² - 2x = 3"
node src/cli.ts factor "x^4 - 5x^3 - 24x^2 + 152x - 160"
node src/cli.ts solve "8x^2 - 73x + 19 = 0"
node src/cli.ts simplify "sqrt(72)/2"
```

Dùng trong code:

```ts
import { callTool, TOOLS, SYSTEM_PROMPT_V1 } from "./src/index.ts";

const result = callTool("solve_low_degree",
                        { equation: "8x^2 - 73x + 19 = 0" });
```

## Test

```bash
npm test
npm run typecheck
```

- `tests/tools.test.ts`: unit test từng tool, ca biên, đầu vào nguy hiểm,
  nghiệm ngoại lai, điều kiện xác định không bị rút gọn mất, schema
  validator.
- `tests/oracle.test.ts`: chuỗi tool viết tay (oracle chain) giải toàn bộ
  bộ đề eval giữ ngoài repo, đọc qua biến môi trường `HSE_EVAL_CASES`
  hoặc thư mục anh em `../inkling-math-eval/cases`; không có dữ liệu thì
  tự bỏ qua. Đây là kiểm tra cổng đo: chuỗi oracle phải đạt 100% thì mới
  kết luận được về LLM.
