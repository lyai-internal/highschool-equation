import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  callTool, checkExplanation, solveEquation, verifyCaseSet,
  type GeneratedCase,
} from "../src/index.ts";

describe("hộp đen solve_equation", () => {
  test("bậc 4 phân tích nhân tử, vết đủ bước", () => {
    const trace = solveEquation("x^4 - 5x^3 - 24x^2 + 152x - 160 = 0");
    assert.equal(trace.status, "solved_exact");
    assert.deepEqual([...trace.solution.roots].sort(),
      ["-2 - 2*sqrt(3)", "-2 + 2*sqrt(3)", "4", "5"].sort());
    assert.ok(trace.steps.some((s) => s.kind === "factor"));
    assert.ok(trace.steps.some((s) => s.kind === "verify_roots"));
    assert.equal(trace.steps.at(-1)?.kind, "conclude");
    // id bước liên tục từ 1
    assert.deepEqual(trace.steps.map((s) => s.id),
      trace.steps.map((_, i) => i + 1));
  });

  test("căn thức loại nghiệm ngoại lai trong vết", () => {
    const trace = solveEquation("sqrt(x+2) = x");
    assert.deepEqual(trace.solution.roots, ["2"]);
    assert.equal(trace.solution.rejected.length, 1);
    assert.equal(trace.solution.rejected[0]?.root, "-1");
  });

  test("phân thức giữ điều kiện mẫu", () => {
    const trace = solveEquation("(x-1)^2/(x-1) = 0");
    assert.equal(trace.solution.type, "empty");
    assert.equal(trace.solution.rejected[0]?.root, "1");
  });

  test("trùng phương đặt ẩn phụ", () => {
    const trace = solveEquation("x^4 - 12x^2 = -2");
    assert.equal(trace.status, "solved_exact");
    assert.equal(trace.solution.roots.length, 4);
    assert.ok(trace.steps.some((s) => s.kind === "substitute"));
  });

  test("bậc 3 không đơn giản hoá được thì báo partial, không bịa", () => {
    const trace = solveEquation("x^3 + x + 1 = 0");
    assert.equal(trace.status, "solved_partial");
    assert.deepEqual(trace.solution.roots, []);
    // Không được báo vô nghiệm khi chưa giải trọn: x^3 + x + 1 có
    // nghiệm thực, chỉ là ngoài dạng đơn giản hoá được.
    assert.equal(trace.solution.type, "unknown");
  });

  test("gọi qua callTool như LLM", () => {
    const result = callTool("solve_equation",
                            { equation: "8x^2 - 73x + 19 = 0" });
    assert.equal(result.status, "solved_exact");
  });

  test("lời giảng chứa số lạ bị bắt", () => {
    const trace = solveEquation("x^2 - 5x + 6 = 0");
    const good = checkExplanation(trace,
      "Biệt thức bằng 1 nên phương trình có 2 nghiệm phân biệt.");
    assert.equal(good.ok, true, JSON.stringify(good));
    const bad = checkExplanation(trace,
      "Biệt thức bằng 25 nên nghiệm là 7 và 8.");
    assert.equal(bad.ok, false);
    assert.ok(bad.foreign_numbers.includes("25"));
  });

  test("trị tuyệt đối ở vế phải và có hệ số khác 1", () => {
    const rhsAbs = solveEquation("x + 2 = |2x - 1|");
    assert.equal(rhsAbs.status, "solved_exact");
    assert.deepEqual([...rhsAbs.solution.roots].sort(), ["-1/3", "3"].sort());
    const scaled = solveEquation("2|x - 1| = 6");
    assert.equal(scaled.status, "solved_exact");
    assert.deepEqual([...scaled.solution.roots].sort(), ["-2", "4"].sort());
    const caseStep = rhsAbs.steps.find((s) => s.kind === "abs_case");
    assert.ok(caseStep?.justification_vi.includes("trường hợp"));
  });

  test("đồng nhất thức dưới điều kiện không bị báo sai là all_real hay finite", () => {
    const absId = solveEquation("|x - 1| = x - 1");
    assert.equal(absId.status, "unsupported");
    assert.equal(absId.solution.type, "unknown");
    const ratId = solveEquation("(x - 1)/(x - 1) = 1");
    assert.equal(ratId.status, "unsupported");
    assert.equal(ratId.solution.type, "unknown");
    const radId = solveEquation("sqrt(x - 1) = sqrt(x - 1)");
    assert.equal(radId.status, "unsupported");
    assert.equal(radId.solution.type, "unknown");
    const zeroRat = solveEquation("0/(x - 1) = 0");
    assert.equal(zeroRat.status, "unsupported");
    assert.equal(zeroRat.solution.type, "unknown");
  });

  test("giữ điều kiện xác định dù hạng tử tự triệt tiêu khi parse", () => {
    const ratCancel = solveEquation("x + 1/(x - 1) - 1/(x - 1) = 1");
    assert.equal(ratCancel.status, "solved_exact");
    assert.equal(ratCancel.solution.type, "empty");
    assert.equal(ratCancel.solution.rejected[0]?.root, "1");
    const radCancel = solveEquation("x + sqrt(x - 5) - sqrt(x - 5) = 1");
    assert.equal(radCancel.status, "solved_exact");
    assert.equal(radCancel.solution.type, "empty");
    assert.equal(radCancel.solution.rejected[0]?.root, "1");
  });

  test("phân thức nhiều mẫu và mũ âm bậc 2 khử mẫu đúng", () => {
    const twoDen = solveEquation("1/(x + 1) + 1/x = 2");
    assert.equal(twoDen.status, "solved_exact");
    assert.deepEqual([...twoDen.solution.roots].sort(),
      ["-sqrt(2)/2", "sqrt(2)/2"].sort());
    const negPow = solveEquation("(x - 1)^(-2) = 4");
    assert.equal(negPow.status, "solved_exact");
    assert.deepEqual([...negPow.solution.roots].sort(), ["1/2", "3/2"].sort());
  });

  test("căn thức có hệ số, chưa cô lập, và căn bậc ba", () => {
    const scaled = solveEquation("2*sqrt(x + 1) = x + 1");
    assert.equal(scaled.status, "solved_exact");
    assert.deepEqual([...scaled.solution.roots].sort(), ["-1", "3"].sort());
    const unisolated = solveEquation("sqrt(x + 2) - 3 = 0");
    assert.equal(unisolated.status, "solved_exact");
    assert.deepEqual(unisolated.solution.roots, ["7"]);
    const cubeRoot = solveEquation("cbrt(x + 1) = 2");
    assert.equal(cubeRoot.status, "solved_exact");
    assert.deepEqual(cubeRoot.solution.roots, ["7"]);
    const unicodeSqrt = solveEquation("√x = 2");
    assert.equal(unicodeSqrt.status, "solved_exact");
    assert.deepEqual(unicodeSqrt.solution.roots, ["4"]);
  });

  test("ẩn t với nhân ẩn, trùng phương ẩn t, và thừa số luỹ thừa thuần bậc 3", () => {
    const quadT = solveEquation("2t^2 - 3t + 1 = 0");
    assert.equal(quadT.status, "solved_exact");
    assert.deepEqual([...quadT.solution.roots].sort(), ["1/2", "1"].sort());
    const biqT = solveEquation("t^4 - 5t^2 + 4 = 0");
    assert.equal(biqT.status, "solved_exact");
    assert.deepEqual([...biqT.solution.roots].sort(),
      ["-2", "-1", "1", "2"].sort());
    const pureFactor = solveEquation("(x - 1)(x^3 - 5) = 0");
    assert.equal(pureFactor.status, "solved_exact");
    assert.deepEqual([...pureFactor.solution.roots].sort(),
      ["1", "cbrt(5)"].sort());
  });

  test("vết phương trình bậc 1 không nhắc biệt thức và bậc 2 có trường vieta", () => {
    const lin = solveEquation("2x - 4 = 0");
    const linStep = lin.steps.find((s) => s.kind === "solve_low_degree");
    assert.ok(linStep && !linStep.justification_vi.includes("biệt thức"));
    const quad = solveEquation("x^2 - 5x + 6 = 0");
    const quadStep = quad.steps.find((s) => s.kind === "solve_low_degree");
    assert.deepEqual(quadStep?.detail.vieta, { sum: "5", product: "6" });
    assert.equal(quadStep?.detail.variable, "x");
  });

  test("Viète của bước ẩn phụ mang ẩn t, không phải x (Chi 15/12/2026)", () => {
    const trace = solveEquation("x^4 - 5x^2 + 4 = 0");
    const step = trace.steps.find((s) => s.detail.vieta);
    assert.equal(step?.detail.variable, "t");
    assert.deepEqual(step?.detail.vieta, { sum: "5", product: "4" });
  });
});

const CASES_DIR = process.env.HSE_EVAL_CASES ??
  join(dirname(fileURLToPath(import.meta.url)), "..", "..",
       "inkling-math-eval", "cases");

test("hộp đen giải đúng toàn bộ bộ đề eval",
     { skip: !existsSync(CASES_DIR) }, () => {
       const cases = ["test", "extension", "stress", "dev"]
         .flatMap((split) => {
           const path = join(CASES_DIR, `${split}.jsonl`);
           return existsSync(path)
             ? readFileSync(path, "utf-8").split("\n")
                 .filter((ln) => ln.trim())
                 .map((ln) => JSON.parse(ln) as GeneratedCase)
             : [];
         });
       // Dùng chính cổng vòng tròn để so nghiệm hộp đen với đáp án lưu:
       // thay nghiệm hộp đen vào vị trí đáp án rồi kiểm chứng đề in ra.
       const relabelled = cases.map((c) => {
         const trace = solveEquation(c.equation);
         return { ...c, solution_type: trace.solution.type,
                  roots: trace.solution.roots };
       });
       const verdict = verifyCaseSet(relabelled);
       console.log(`Hộp đen: ${verdict.passed}/${verdict.total} câu ` +
                   "khớp đáp án lưu");
       for (const failure of verdict.failures.slice(0, 10)) {
         console.log("FAIL", failure.id, failure.equation,
                     failure.failures.join(" "));
       }
       assert.equal(verdict.ok, true);
     });

describe("hồi quy vòng test Chi 15/12/2026", () => {
  test("vô nghiệm kết luận S = ∅, điều kiện có quan hệ, tên dạng tiếng Việt", () => {
    const trace = solveEquation("(3x - 3)/(x - 1) = -4");
    assert.equal(trace.solution.type, "empty");
    assert.equal(trace.steps.at(-1)?.after, "S = ∅");
    assert.ok(trace.steps[0]?.conditions.includes("x - 1 != 0"));
    assert.match(trace.steps[0]?.justification_vi ?? "", /phân thức/);
    const rad = solveEquation("sqrt(x + 2) = x");
    assert.ok(rad.steps[0]?.conditions.includes("x + 2 >= 0"));
  });

  test("bậc hai hiện a, b, c, giá trị Δ và công thức nghiệm", () => {
    const trace = solveEquation("8x^2 - 73x + 19 = 0");
    const step = trace.steps.find((s) => s.kind === "solve_low_degree");
    assert.match(step?.justification_vi ?? "", /Δ = b\^2 - 4ac/);
    assert.match(step?.justification_vi ?? "", /= 4721/);
    assert.match(step?.justification_vi ?? "", /73\/16/);
  });

  test("vết kiểm chứng nói phương trình gốc, ghi thay từng nghiệm", () => {
    // Bài lời văn x(x+3)=40: -8 thỏa phương trình nhưng bị loại bởi
    // điều kiện đề bài, nên vết không được nói "thỏa mãn đề gốc".
    const trace = solveEquation("x(x+3) = 40");
    const verify = trace.steps.find((s) => s.kind === "verify_roots");
    assert.match(verify?.justification_vi ?? "", /x = -8: thỏa mãn/);
    assert.match(verify?.justification_vi ?? "", /x = 5: thỏa mãn/);
    assert.doesNotMatch(verify?.justification_vi ?? "", /thỏa mãn đề gốc/);
    const rad = solveEquation("sqrt(x + 2) = x");
    const rverify = rad.steps.find((s) => s.kind === "verify_roots");
    assert.match(rverify?.justification_vi ?? "", /x = -1: không thỏa mãn, loại/);
    assert.ok(rad.steps.some((s) => s.kind === "square_both_sides"));
  });

  test("bậc ba không phân tích được thì không có bước tích bằng 0", () => {
    const trace = solveEquation("x^3 + x + 1 = 0");
    assert.equal(trace.status, "solved_partial");
    assert.ok(!trace.steps.some((s) => s.kind === "product_zero"));
  });
});

describe("danh sách hồi quy Chi đề xuất 15/12/2026 (mức solver)", () => {
  // Ca 14-15 trong danh sách của Chi là validation giao diện
  // (test123 !!! và đề trống), kiểm ở vòng test trình duyệt.
  const cases: Array<[string, string, string[]]> = [
    ["x^2-5x+6=0", "finite", ["2", "3"]],
    ["x^2-4=0", "finite", ["-2", "2"]],
    ["x^4-5x^2+4=0", "finite", ["-2", "-1", "1", "2"]],
    ["(3x-3)/(x-1)=-4", "empty", []],
    ["(x^2-4)/(x-2)=5", "finite", ["3"]],
    ["sqrt(x+2)=x", "finite", ["2"]],
    ["sqrt(x-1)=2", "finite", ["5"]],
    ["|2x+1|=5", "finite", ["-3", "2"]],
    ["2x+4=0", "finite", ["-2"]],
    ["0x=5", "empty", []],
    ["x^2+1=0", "empty", []],
    // Ku bổ sung khi review: đồng nhất thức, trị tuyệt đối/căn vô
    // nghiệm, nghiệm kép.
    ["2(x+1)=2x+2", "all_real", []],
    ["0x=0", "all_real", []],
    ["|x|=-1", "empty", []],
    ["sqrt(x)=-1", "empty", []],
    ["x^2-2x+1=0", "finite", ["1"]],
  ];
  for (const [eq, type, roots] of cases) {
    test(`${eq} -> ${type} ${JSON.stringify(roots)}`, () => {
      const trace = solveEquation(eq);
      assert.equal(trace.status, "solved_exact");
      assert.equal(trace.solution.type, type);
      assert.deepEqual([...trace.solution.roots].sort(),
        [...roots].sort());
      assert.equal(
        trace.verification.roots_checked_against_original, true);
    });
  }

  test("8x^2-73x+19=0 chứa sqrt(4721), x^3+x+1=0 chưa kết luận", () => {
    const quad = solveEquation("8x^2-73x+19=0");
    assert.ok(quad.solution.roots.every((r) => r.includes("sqrt(4721)")));
    const cubic = solveEquation("x^3+x+1=0");
    assert.equal(cubic.status, "solved_partial");
    assert.equal(cubic.solution.type, "unknown");
    assert.deepEqual(cubic.solution.roots, []);
  });
});
