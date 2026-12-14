# Báo cáo Review Độc lập — highschool-equation (Neon)

Ngày: 2026-12-15
Phạm vi: toàn bộ `src/` và `tests/`, đối chiếu với `docs/RULES.md`, `docs/STYLES.md`, `docs/MVP1.md`.

Trạng thái ban đầu: `npm run typecheck` sạch, `npm test` 46/46 (khớp 479/479 câu eval).

---

## 1. Danh sách lỗi đã phát hiện và sửa

### Lỗi 1: Mất điều kiện xác định khi parser tự triệt tiêu mẫu hoặc căn thức đồng dạng
- **File**: `src/ast.ts` (`Parser`, `parseEquation`, `denominatorsOf`), `src/tools.ts` (`domainConditions`, `parse_equation`, `verify`)
- **Ví dụ**:
  - Đề vào: `x + 1/(x - 1) - 1/(x - 1) = 1`
    - Máy cũ ra: `solved_exact`, `roots: ["1"]` (bỏ qua mẫu `x - 1` vì `makeAdd` triệt tiêu ngay lúc parse).
    - Kết quả đúng: loại nghiệm `x = 1` do vi phạm điều kiện mẫu `x - 1 ≠ 0` → vô nghiệm (`empty`).
  - Đề vào: `x + sqrt(x - 5) - sqrt(x - 5) = 1`
    - Máy cũ ra: `solved_exact`, `roots: ["1"]` (bỏ qua điều kiện `x - 5 >= 0`).
    - Kết quả đúng: loại nghiệm `x = 1` do làm biểu thức dưới căn âm → vô nghiệm (`empty`).
  - Đề vào: `(x - 1)^(-1/2) = 1`
    - Máy cũ ra: `denominatorsOf` chỉ kiểm tra `e.exp.isInteger() && e.exp.sign() < 0`, bỏ sót mũ hữu tỉ âm.
- **Sửa**: Lưu lại toàn bộ `rawDenominators` và `rawRadicands` ngay trong `Parser` trước khi `makeAdd`/`makeMul` rút gọn, gộp vào `domainConditions`; mở rộng `denominatorsOf` cho mọi `e.exp.sign() < 0`.

### Lỗi 2: `transform_equation("abs_cases")` sai và gãy khi trị tuyệt đối có hệ số khác 1 hoặc nằm ở vế phải
- **File**: `src/tools.ts` (`transform_equation`, nhánh `abs_cases`)
- **Ví dụ**:
  - Đề vào: `x + 2 = |2x - 1|`
    - Máy cũ ra: `status: "error"` (`Hiệu hai vế không phải đa thức theo ẩn`), vì dùng `sub(diff, absTerm)` biến `x + 2 - |2x - 1|` thành `x + 2 - 2|2x - 1|`.
    - Kết quả đúng: 2 trường hợp `-x + 3 = 0` và `3x + 1 = 0` → nghiệm `x = 3` và `x = -1/3`.
  - Đề vào: `2|x - 1| = 6`
    - Máy cũ ra: `status: "error"`.
    - Kết quả đúng: nghiệm `x = -2` và `x = 4`.
- **Sửa**: Thay thế cấu trúc nút `abs` trực tiếp trong `diff` bằng `inner` và `-inner` thay vì trừ `absTerm`.

### Lỗi 3: `transform_equation("clear_denominator")` khử mẫu hỏng vì kiểm tra bội chung bằng chuỗi `.includes()`
- **File**: `src/tools.ts` (`transform_equation`, nhánh `clear_denominator`)
- **Ví dụ**:
  - Đề vào: `1/(x + 1) + 1/x = 2`
    - Máy cũ ra: `status: "error"` vì `"x + 1".includes("x")` là `true`, không nhân thêm `x` vào mẫu chung.
    - Kết quả đúng: mẫu chung `x(x + 1)`, quy về `2x^2 - 1 = 0` → nghiệm `-sqrt(2)/2`, `sqrt(2)/2`.
  - Đề vào: `(x - 1)^(-2) = 4`
    - Máy cũ ra: chỉ nhân với `x - 1` thay vì `(x - 1)^2` nên vẫn còn mẫu.
    - Kết quả đúng: nghiệm `1/2`, `3/2`.
- **Sửa**: Tính `polyLcm` đa thức thật sự của mẫu các hạng tử (kèm bội số mũ) bằng `polyGcd`/`polyLcm`; với nhánh phi phân thức so sánh bằng `exprEquals` thay vì `.includes()`.

### Lỗi 4: `transform_equation("square_both_sides")` không bình phương được `c*sqrt(A)` và ghi ngược dấu điều kiện với `-sqrt(A) = B`
- **File**: `src/tools.ts` (`transform_equation`, nhánh `square_both_sides` & thêm `cube_both_sides`)
- **Ví dụ**:
  - Đề vào: `2*sqrt(x + 1) = x + 1`
    - Máy cũ ra: `status: "error"` vì `2*sqrt(x + 1)` có `kind === "mul"`, không mở ra `4*(x + 1)`.
    - Kết quả đúng: `4x + 4 = x^2 + 2x + 1` → nghiệm `-1`, `3`.
  - Đề vào: `-sqrt(x + 2) = x`
    - Máy cũ ra: ghi điều kiện `x >= 0` (ngược dấu, đúng phải là `x <= 0`).
  - Bổ sung thao tác `cube_both_sides` (tương đương trên $\mathbb{R}$) để xử lý phương trình căn bậc ba `cbrt(A) = B`.

### Lỗi 5: `evalNumeric` tính sai dấu luỹ thừa hữu tỉ cơ số âm có tử số chẵn
- **File**: `src/ast.ts` (`evalNumeric`)
- **Ví dụ**:
  - Đề vào: `verify(mode: "roots", equation: "x^(2/3) = 4", roots: ["-8"])`
    - Máy cũ ra: `(-8)^(2/3) = -4`, loại nhầm nghiệm `-8` (dư `-8`).
    - Kết quả đúng: `(-8)^(2/3) = ((-8)^(1/3))^2 = 4`, chấp nhận nghiệm `-8`.
- **Sửa**: Chỉ đảo dấu khi `e.exp.num % 2n !== 0n`.

### Lỗi 6: Nhận diện ẩn `t` sai với nhân ẩn `2t`, `2t^2 - 3t + 1 = 0`
- **File**: `src/ast.ts` (`detectVariable`, `parseEquation`), `src/tools.ts` (`factor_polynomial`, `verify`, `simplify_exact`)
- **Ví dụ**:
  - Đề vào: `2t^2 - 3t + 1 = 0`
    - Máy cũ ra: `parse_error` (`Phương trình chứa ẩn t ngoài ẩn x`) vì `/\bt\b/` không khớp sau chữ số `2` hay `3`.
    - Kết quả đúng: nhận ẩn `t`, nghiệm `1/2`, `1`.
- **Sửa**: Dùng `/(?<![A-Za-z_])t(?![A-Za-z_])/` (không bị chặn bởi chữ số đứng trước, nhưng không khớp `sqrt`/`cbrt`).

### Lỗi 7: `ExactConstant.div` không trục căn thức ở mẫu dạng `a*sqrt(m) + b*sqrt(n)`
- **File**: `src/constant.ts` (`ExactConstant.div`)
- **Ví dụ**:
  - Đề vào: `simplify_exact("1/(sqrt(3) + sqrt(2))")`
    - Máy cũ ra: lỗi `unsupported_simplify` vì đổi dấu cả hai hạng tử căn thành `-sqrt(2) - sqrt(3)`.
    - Kết quả đúng: `-sqrt(2) + sqrt(3)`.
- **Sửa**: Liên hợp chỉ đổi dấu hạng tử thứ hai `terms[1]`.

### Lỗi 8: Lỗi nhỏ ở parser, in biểu thức luỹ thừa và kiểm tra tham số `verify`
- **File**: `src/ast.ts` (`preprocess`, `constantRational`, `exprToString`, `exprToLatex`), `src/tools.ts` (`verify`, `transform_equation`)
- **Ví dụ**:
  - `√x = 2`, `∛x = 2`, `2×x = 4`: máy cũ báo `Ký tự không đọc được: √` → đã hỗ trợ `√x`, `∛x`, `×`, `÷`.
  - `x + 1/0 = 2`: máy cũ ném `Error` nội bộ (`internal_error`) → đã đổi sang `ToolError("divide_by_zero")`.
  - `pow(-2, 2)` / `pow(3/2, 2)`: máy cũ in `-2^2` / `3/2^2` (parse ngược lại sai giá trị) → đã bọc ngoặc `(-2)^2` / `(3/2)^2`.
  - `verify` thiếu tham số theo `mode` trả `ToolError("bad_params")` thay vì lỗi nội bộ; `verify("roots")` bắt `NaN` ở điều kiện xác định; `substitute` bậc 2 bổ sung miền `<= max` khi hệ số `a < 0`.

*(Tiếp tục cập nhật sau đợt sửa `solver.ts` và `roundtrip.ts`.)*

### Lỗi 9: Kết luận sai `all_real` hoặc `finite` khi phương trình phân thức, căn thức, trị tuyệt đối rút gọn thành đồng nhất thức theo điều kiện
- **File**: `src/solver.ts` (`solveEquation`), `src/roundtrip.ts` (`solvePrintedEquation`)
- **Ví dụ**:
  - Đề vào: `|x - 1| = x - 1`
    - Máy cũ ra: `solved_exact`, `type: "finite"`, `roots: ["1"]` (bỏ qua toàn bộ nhánh `x >= 1` cho `0 = 0`, thiếu vô số nghiệm!).
    - Kết quả đúng: tập nghiệm là nửa đường thẳng $[1, +\infty)$; vì schema hiện không biểu diễn khoảng, máy phải báo `status: "unsupported"`, `solution.type: "unknown"` thay vì khẳng định sai là hữu hạn.
  - Đề vào: `(x - 1)/(x - 1) = 1` và `0/(x - 1) = 0`
    - Máy cũ ra: `solved_exact`, `type: "all_real"` ("đúng với mọi số thực", sai vì `x = 1` không xác định!). Ở `roundtrip.ts`, `solvePrintedEquation` thậm chí trả `empty`.
    - Kết quả đúng: `status: "unsupported"`, `solution.type: "unknown"` (tập nghiệm là $\mathbb{R} \setminus \{1\}$, không phải $\mathbb{R}$).
  - Đề vào: `sqrt(x - 1) = sqrt(x - 1)`
    - Máy cũ ra: `solved_exact`, `type: "all_real"` (bỏ qua điều kiện `x >= 1`).
    - Kết quả đúng: `status: "unsupported"`, `solution.type: "unknown"`.
- **Sửa**: Bắt mọi nhánh `all_real` phát sinh dưới điều kiện xác định, bình phương hai vế hoặc chia trường hợp trị tuyệt đối; trả `unsupported` / `unknown` kèm lời giải thích trung thực đúng `docs/RULES.md`.

### Lỗi 10: `solveEquation` không giải được phương trình căn thức chưa cô lập và căn bậc ba
- **File**: `src/solver.ts` (`isolateSingleRadical`, `hasCubeRoot`, `solveEquation`)
- **Ví dụ**:
  - Đề vào: `sqrt(x + 2) - 3 = 0`
    - Máy cũ ra: `status: "error"` vì bình phương thẳng `(sqrt(x + 2) - 3)^2` không khử được căn.
    - Kết quả đúng: cô lập thành `sqrt(x + 2) = 3` → `solved_exact`, `roots: ["7"]`.
  - Đề vào: `cbrt(x + 1) = 2`
    - Máy cũ ra: `status: "error"` vì phân loại là `radical` rồi gọi `square_both_sides` cho căn bậc ba.
    - Kết quả đúng: gọi `cube_both_sides` → `solved_exact`, `roots: ["7"]`.

### Lỗi 11: Trùng phương ẩn `t` bị sập và thừa số luỹ thừa thuần bậc >= 3 bị bỏ sót
- **File**: `src/solver.ts` (`solvePolynomial`), `src/roundtrip.ts` (`rootsOfPolynomial`)
- **Ví dụ**:
  - Đề vào: `t^4 - 5t^2 + 4 = 0`
    - Máy cũ ra: `status: "error"` (`Cần params.expression và new_variable khác ẩn gốc`) vì regex nhận diện trùng phương gắn cứng ẩn `x` và đặt `new_variable: "t"`.
    - Kết quả đúng: đặt ẩn phụ ngược `x = t^2` → `solved_exact`, `roots: ["-2", "-1", "1", "2"]`; đồng thời rút gọn `sqrt(t)` ngay trong bước `back_substitute` khi `t` hữu tỉ.
  - Đề vào: `(x - 1)(x^3 - 5) = 0`
    - Máy cũ ra: `solved_partial`, `roots: ["1"]` (thiếu nghiệm `cbrt(5)` dù `solve_low_degree` giải được `x^3 - 5 = 0`).
    - Kết quả đúng: `solved_exact`, `roots: ["1", "cbrt(5)"]`.

### Lỗi 12: Lỗi trình bày vết lời giải gây hiểu nhầm cho học sinh và lỗi gõ tên trường
- **File**: `src/solver.ts` (`solvePolynomial`, `solveEquation`)
- **Ví dụ**:
  - Đề vào: `2x - 4 = 0` (phương trình bậc nhất)
    - Máy cũ ra: bước `solve_low_degree` ghi `"Áp dụng công thức nghiệm đã học: tính biệt thức, xét dấu, rồi viết nghiệm."` — sai kiến thức vì bậc nhất không có biệt thức Δ.
    - Sửa: dùng `solved.explanation_vi` tương ứng với từng bậc.
  - Bước `solve_low_degree` bậc hai đọc `solved.viete` trong khi `tools.ts` trả `solved.vieta` → `detail.vieta` luôn bị `null`. Đã sửa thành `vieta: solved.vieta ?? null`.
  - Bước `abs_case` đọc `branch.condition_vi` trong khi `tools.ts` trả `branch.label_vi` → mất mô tả nhánh âm/không âm. Đã sửa thành `branch.label_vi`.
  - Với `solved_partial` chưa có nghiệm ứng viên nào, `verification.roots_checked_against_original` trước đó trả `true` (dễ hiểu nhầm đã kiểm chứng). Đã sửa thành `false`.

---

## 2. Các vấn đề nghi ngờ / ghi nhận nhưng không sửa

1. **So sánh dấu bằng số thực dấu phẩy động trong `evalConstant` (`abs`) và `verify("roots")` (`numeric`)** (`src/constant.ts:272`, `src/tools.ts:912-946`):
   - `evalConstant` dùng `inner.toNumber() < 0` cho `Abs(...)`, và `verify("roots")` dùng ngưỡng `1e-12` / `1e-9` cho phương trình không phải đa thức hoặc nghiệm căn lồng nhau. Với số học cấp 2 hiện tại đủ chính xác; đổi sang tính dấu chính xác trên mọi tổ hợp căn lồng nhau vượt phạm vi MVP và tăng độ phức tạp lớn.
2. **Đánh dấu `trust_label` trong `SolutionTrace` đối chiếu `docs/RULES.md` mục 2**:
   - `src/settings.ts` đã định nghĩa đủ 3 nhãn `TRUST_LABEL_VI`, còn `SolutionTrace` ở `src/solver.ts` trả `status` + `verification` chứ chưa gắn sẵn trường `trust_label`. Không tự ý đổi shape của `SolutionTrace` vì đây là hợp đồng JSON đã chốt với prompt/UI; tầng gọi ở web nên ánh xạ `solved_exact && verification.roots_checked_against_original` → `machine_verified`, còn `solved_partial`/`unsupported`/`error` → đi luồng LLM thử giải hoặc `unverified`.
3. **Phương trình chứa nhiều trị tuyệt đối (`|x - 1| + |x - 2| = 3`) hoặc nhiều căn bậc hai (`sqrt(x) + sqrt(x + 1) = 3`)**:
   - Hiện trả lỗi `abs_cases_unsupported` / không khử được căn ở một lần bình phương. Chưa mở rộng để tránh đẻ logic phức tạp ngoài phạm vi hiện tại, nhưng lưu ý về mặt UX: trong `solveEquation`, dạng nhiều trị tuyệt đối nên cân nhắc trả `unsupported` thay vì `error` ở vòng sau nếu muốn phân biệt lỗi cú pháp với dạng chưa hỗ trợ.
4. **Hàm `quadraticRoots` ở `src/tools.ts:117-119`**:
   - Hai nhánh toán tử ba ngôi `a.sign() > 0 ? [center.sub(offset), center.add(offset)] : [center.sub(offset), center.add(offset)]` giống hệt nhau (thừa mã nhưng không sai vì ngay sau đó có `.sort`). Giữ nguyên vì không ảnh hưởng kết quả.

---

## 3. Kết quả kiểm thử cuối

- `npm run typecheck`: **Sạch** (0 lỗi TypeScript strict).
- `npm test`: **55/55 pass** (tăng từ 46/46 nhờ 9 test hồi quy mới trong `tests/solver.test.ts`, `tests/tools.test.ts`, `tests/roundtrip.test.ts`).
- Cổng kiểm chứng vòng tròn (`tests/oracle.test.ts`): **479/479** câu eval qua cổng.
- Hộp đen `solve_equation` (`tests/solver.test.ts`): **479/479** câu eval khớp đáp án lưu.
