> **Cập nhật 2026-12-15:** nguyên tắc không hộp đen trong bản đề xuất
> dưới đây đã bị Nam thay thế: hộp đen `solve_equation` giải trọn bài
> và trả vết từng bước, LLM chỉ giảng bài theo vết. Xem docs/MVP1.md.

# Thiết kế bộ tool cho LLM giải phương trình cấp 2

Trạng thái: bản đề xuất để duyệt, chưa cài đặt.
Căn cứ: baseline vanilla 15/12/2026 — test chính 233/240, stress 105/128;
gần như mọi câu sai do suy nghĩ nội bộ lặp và hết token khi tự làm số học
xấu (Δ lớn, rút gọn căn) hoặc tự tìm nghiệm hữu tỉ, không phải sai kiến
thức. Bộ tool vì vậy lấy đúng các việc đó khỏi tay LLM.

## Nguyên tắc

1. **Không hộp đen `solve_equation`.** Nếu một tool trả luôn tập nghiệm,
   LLM chỉ chép lại, các bước giảng bài thành bịa hậu nghiệm, và eval đo
   tool chứ không đo LLM. Bậc cao dạng không đơn giản hoá được cũng không
   có đường lui trung thực.
2. **Không vi mô hoá mọi phép tính.** Tool cộng trừ nhân chia từng bước
   làm số lần gọi bùng nổ và LLM vẫn phải tự lập kế hoạch chi tiết, đúng
   chỗ nó lặp.
3. **Đơn vị tool = một thao tác học sinh làm trên giấy**, trong đó phần
   số học xấu và tìm kiếm nghiệm giao cho máy tính chính xác (số hữu tỉ
   và căn thức chính xác, kiểu sympy), còn chọn chiến lược, giải thích và
   giảng bài là việc của LLM.
4. **Mọi bước biến đổi đều kiểm chứng được.** Tool trả kèm loại quan hệ
   (tương đương / hệ quả kèm điều kiện / chia trường hợp) và điều kiện
   phát sinh. Bước nào LLM tự viết ngoài tool thì phải qua `verify`.
5. **Trung thực về phạm vi.** Dạng bậc cao đơn giản hoá được thì giải
   chính xác; dạng không được thì trả `partial` kèm nghiệm gần đúng ghi
   rõ là gần đúng, không trình bày như lời giải cấp 2.

## Bộ tool lõi đề xuất: 6 tool

### 1. `parse_equation`
Đầu vào: chuỗi phương trình như học sinh gõ (`x² - 2x = 3`, `0,3x - 1,2 = 5`,
`sqrt(x-1) = 2`, `(2x+1)/(x-3) = 4`).
Trả về: dạng chuẩn hoá (LaTeX + biểu thức máy đọc), ẩn, bậc, loại bài
(đa thức / phân thức / căn / trị tuyệt đối), hệ số, điều kiện xác định
sơ bộ, lỗi cú pháp hoặc điểm mơ hồ nếu có.
Việc này chặn lỗi đọc đề và ký hiệu ngay từ đầu. LLM bắt buộc gọi đầu tiên.

### 2. `transform_equation`
Đầu vào: phương trình hiện tại + một thao tác có tên:
`expand` (khai triển), `collect` (thu gọn), `move_all_left` (chuyển vế),
`divide_common` (chia hệ số chung), `factor_common` (đặt nhân tử chung),
`complete_square` (hoàn thành bình phương), `substitute` (đặt ẩn phụ
kèm biểu thức và điều kiện của ẩn phụ), `clear_denominator` (khử mẫu,
kèm điều kiện mẫu khác 0), `square_both_sides` (bình phương hai vế, kèm
điều kiện dấu).
Trả về: phương trình mới, quan hệ với phương trình cũ, điều kiện phát
sinh, và một câu giải thích mẫu bằng tiếng Việt để LLM viết lại.
LLM chọn thao tác; máy làm đại số. Đây là xương sống của lời giải.

### 3. `factor_polynomial`
Đầu vào: đa thức + mức gợi ý (`candidates` / `one_factor` / `full`).
Trả về: phân tích nhân tử trên số hữu tỉ nếu có, kèm phương pháp
(nhân tử chung, hằng đẳng thức, nhóm hạng tử, nhẩm nghiệm hữu tỉ, chia
đa thức) và thương còn lại; nếu không phân tích được trên số hữu tỉ thì
nói rõ, kèm danh sách ứng viên nghiệm hữu tỉ đã thử.
Tool này chữa đúng bệnh lặp khi tìm nghiệm bậc 3/4. Mức gợi ý để chế độ
giảng bài chỉ hé một nhân tử, học sinh tự làm tiếp.

### 4. `solve_low_degree`
Đầu vào: phương trình bậc 1 hoặc bậc 2 (hoặc hệ số).
Trả về: với bậc 2 là Δ (và Δ' khi hệ số b chẵn), kết luận theo dấu Δ,
nghiệm chính xác đã rút gọn căn và phân số, hệ thức Viète nếu cần; với
bậc 1 là nghiệm hoặc kết luận vô nghiệm / vô số nghiệm.
LLM không bao giờ tự tính Δ, tự rút gọn căn, tự chia phân số xấu nữa —
đây là dạng yếu nhất đo được (bậc 2 hệ số lớn đúng 6/16 khi tự làm).

### 5. `verify`
Ba chế độ trong một tool:
- `verify_step`: hai phương trình / biểu thức có tương đương không, hoặc
  một phân tích nhân tử khai triển có khớp không.
- `verify_roots`: thay từng nghiệm ứng viên vào phương trình gốc, báo
  nghiệm nào bị loại và vì sao (ngoại lai, vi phạm điều kiện).
- `domain_conditions`: điều kiện xác định và điều kiện dấu đầy đủ cho
  phân thức, căn, trị tuyệt đối, ẩn phụ.
LLM bắt buộc gọi trước khi kết luận. Cùng một cơ chế này dùng làm scorer
độc lập khi eval, nên điểm eval không phụ thuộc lời tự khai của LLM.

### 6. `simplify_exact`
Đầu vào: một biểu thức số hoặc căn thức. Trả về dạng rút gọn chính xác
và giá trị gần đúng nếu được yêu cầu. Dùng cho các chỗ số học lẻ tẻ
ngoài Δ: rút gọn `sqrt(4721)/16`, cộng phân số, luỹ thừa.
Nếu muốn bộ tool gọn hơn nữa, tool này gộp được vào `transform_equation`,
nhưng tách riêng giúp LLM gọi đúng lúc và eval đếm được tần suất cần máy tính.

## Tool tuỳ chọn, giai đoạn 2

- `detect_structure`: nhận diện trùng phương, hồi quy (hệ số đối xứng),
  ẩn phụ dạng `x^2 + ax`, tổng hai bình phương, hằng đẳng thức; trả gợi ý
  đặt ẩn phụ kèm điều kiện. Chỉ thêm nếu eval cho thấy LLM chọn sai
  chiến lược ở các dạng này; baseline hiện tại các dạng đó đúng 100% nên
  chưa cần.
- `numeric_roots`: nghiệm thực gần đúng kèm khoảng đổi dấu, cho bậc cao
  không đơn giản hoá được. Luôn ghi nhãn gần đúng và ngoài chương trình.
- `sign_table` / dữ liệu đồ thị: khi mở sang bất phương trình và hàm số.
- Render LaTeX và dựng bài giảng: để phía hệ thống làm từ structured
  output, không cho LLM tự chế định dạng hiển thị.

## Phạm vi bậc cao được hỗ trợ chính xác

Chỉ các dạng đơn giản hoá được bằng kiến thức cấp 2: phân tích được trên
số hữu tỉ, trùng phương, hồi quy, đặt ẩn phụ đưa về bậc 2, tổng/hiệu luỹ
thừa, nhân tử lặp. Ngoài các dạng đó: phân tích phần làm được, phần còn
lại báo `partial` và có thể kèm nghiệm gần đúng từ `numeric_roots`.
Không dùng Cardano hay Ferrari trong lời giải cho học sinh.

## Structured output

LLM trả một JSON duy nhất theo schema cố định. Phần hiển thị và giảng bài
dựng từ JSON này, không parse văn bản tự do.

```json
{
  "problem": {
    "input_raw": "x^4 - 5x^3 - 24x^2 + 149x - 164 = -3x - 4",
    "normalized_latex": "x^4 - 5x^3 - 24x^2 + 152x - 160 = 0",
    "variable": "x",
    "degree": 4,
    "type": "polynomial",
    "domain_conditions": []
  },
  "plan": {
    "method": "factor_then_quadratic",
    "rationale_vi": "Thu gọn trước, phân tích nhân tử, thừa số bậc 2 giải bằng Δ."
  },
  "steps": [
    {
      "id": 1,
      "kind": "transform",
      "tool": "transform_equation",
      "before_latex": "x^4 - 5x^3 - 24x^2 + 149x - 164 = -3x - 4",
      "after_latex": "x^4 - 5x^3 - 24x^2 + 152x - 160 = 0",
      "justification_vi": "Chuyển mọi hạng tử sang vế trái và thu gọn.",
      "equivalence": "equivalent",
      "conditions_added": []
    },
    {
      "id": 2,
      "kind": "factor",
      "tool": "factor_polynomial",
      "before_latex": "x^4 - 5x^3 - 24x^2 + 152x - 160 = 0",
      "after_latex": "(x - 4)(x - 5)(x^2 + 4x - 8) = 0",
      "justification_vi": "Nhẩm nghiệm nguyên 4 và 5, chia đa thức được thừa số bậc 2.",
      "equivalence": "equivalent",
      "conditions_added": []
    }
  ],
  "solution": {
    "type": "finite",
    "roots": [
      {"exact": "-2 - 2*sqrt(3)", "latex": "-2-2\\sqrt{3}", "approx": -5.464,
       "multiplicity": 1, "accepted": true, "reject_reason": null},
      {"exact": "4", "latex": "4", "approx": 4.0,
       "multiplicity": 1, "accepted": true, "reject_reason": null}
    ]
  },
  "verification": {
    "all_steps_verified": true,
    "roots_checked_against_original": true,
    "extraneous_removed": []
  },
  "teaching": {
    "key_idea_vi": "Bậc 4 không có công thức cấp 2, phải đưa về tích bằng 0.",
    "common_mistake_vi": "Quên thu gọn hai vế trước khi nhẩm nghiệm.",
    "hint_questions_vi": ["Phương trình đã ở dạng một vế bằng 0 chưa?"]
  },
  "status": "solved_exact"
}
```

Quy tắc schema:

- `steps[].before_latex/after_latex` phải khớp kết quả tool đã gọi;
  LLM chỉ tự viết `justification_vi` và phần `teaching`.
- `solution.type`: `finite` / `empty` / `all_real` / `partial_numeric`.
- `status`: `solved_exact` / `solved_partial` / `unsupported` /
  `needs_clarification`. Không có trường confidence tự khai; độ tin cậy
  thể hiện bằng `verification`.
- Nghiệm bị loại vẫn liệt kê với `accepted: false` và lý do, để giảng
  được nghiệm ngoại lai thay vì giấu đi.

## Luật trong system prompt

1. Gọi `parse_equation` đầu tiên; đề mơ hồ thì hỏi lại, không đoán.
2. Không tự tính Δ, không tự tìm nghiệm hữu tỉ, không tự rút gọn căn,
   không tự khai triển đa thức bậc 3 trở lên. Các việc đó gọi tool.
3. Mỗi bước trong output phải ứng với một lần gọi tool, trừ bước kết luận
   tích bằng 0 và bước thay nghiệm đã qua `verify`.
4. Tối đa 8 lần gọi tool cho một bài; gọi lặp cùng tham số bị hệ thống
   chặn và tính là lỗi vòng lặp khi eval.
5. Trước khi kết luận bắt buộc `verify` nghiệm với phương trình gốc và
   điều kiện xác định.
6. Không phân tích được và không đưa về bậc 2 được thì báo `partial`,
   không bịa bước, không dùng công thức bậc 3/4 tổng quát.
7. Chỉ trả JSON theo schema; phần giảng bài nằm trong `teaching`, không
   viết văn bản ngoài JSON.

## Eval bộ tool

Dùng lại bộ đề đã đóng băng (test 240 + stress 128 + extension 40), so
cặp cùng đề giữa không tool và có tool:

- Đúng tuyệt đối tập nghiệm (điểm chính), tách theo bậc và dạng bài.
- Tỉ lệ `no_final_line` / hết token / vòng lặp gọi tool — bệnh chính
  hiện tại, kỳ vọng về gần 0.
- Schema hợp lệ; bước biến đổi qua được `verify` độc lập; nghiệm ngoại
  lai xử lý đúng; trạng thái `partial` khai đúng chỗ không giải được.
- Chi phí: số lần gọi tool, token, latency trung vị mỗi bài.
- Chất lượng giảng bài: chấm mẫu phân tầng bằng rubric (đúng ý chính,
  không dạy mẹo sai, gợi ý vừa sức), không chấm toàn bộ bằng LLM judge.
- Trước khi kết luận, kiểm tra cổng đo: một chuỗi tool oracle viết tay
  phải đạt 100% bộ chính; nếu không, lỗi ở schema/scorer chứ không phải
  ở ý tưởng bộ tool.

## Quyết định cần chốt

1. Độ hạt của bộ tool: 6 tool lõi như trên, hay gộp thêm, hay tách nhỏ hơn.
2. `factor_polynomial` trả toàn bộ phân tích hay chỉ một nhân tử mỗi lần
   (giảng bài tốt hơn nhưng nhiều vòng gọi hơn).
3. Output chỉ JSON, hay JSON kèm đoạn giảng văn bản tự do ngoài schema.
4. Có cho phép nghiệm gần đúng `numeric_roots` cho bậc cao không đơn
   giản hoá được, hay chỉ báo chưa hỗ trợ.
