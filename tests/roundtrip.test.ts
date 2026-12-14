import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { verifyCaseSet, verifyGeneratedCase } from "../src/index.ts";

describe("cổng kiểm chứng vòng tròn", () => {
  test("câu sinh ngược đúng thì qua cổng", () => {
    const verdict = verifyGeneratedCase({
      id: "OK-1",
      equation: "x^4 - 5x^3 - 24x^2 + 152x - 160 = 0",
      solution_type: "finite",
      roots: ["-2 - 2*sqrt(3)", "-2 + 2*sqrt(3)", "4", "5"],
      degree: 4,
    });
    assert.equal(verdict.ok, true, JSON.stringify(verdict.failures));
  });

  test("bắt lỗi in tròn như ca STR-D1-020", () => {
    // Nghiệm chọn trước -13/4, đề in ra làm tròn 18,675 thành 18,68.
    const verdict = verifyGeneratedCase({
      id: "ERR-ROUND",
      equation: "-6,7x - 3,1 = 18,68",
      solution_type: "finite",
      roots: ["-13/4"],
      degree: 1,
    });
    assert.equal(verdict.ok, false);
    assert.ok(verdict.failures.length > 0);
    // bản in đúng thì qua
    const fixed = verifyGeneratedCase({
      id: "OK-DEC",
      equation: "-6,7x - 3,1 = 18,675",
      solution_type: "finite",
      roots: ["-13/4"],
      degree: 1,
    });
    assert.equal(fixed.ok, true, JSON.stringify(fixed.failures));
  });

  test("bắt nghiệm bị điều kiện xác định loại", () => {
    const verdict = verifyGeneratedCase({
      id: "ERR-DOMAIN",
      equation: "(x-1)^2/(x-1) = 0",
      solution_type: "finite",
      roots: ["1"],
    });
    assert.equal(verdict.ok, false);
  });

  test("bắt tập nghiệm lưu thiếu nghiệm thật", () => {
    const verdict = verifyGeneratedCase({
      id: "ERR-MISSING",
      equation: "(x-2)(x-3)(x^2-2) = 0",
      solution_type: "finite",
      roots: ["2", "3"],
      degree: 4,
    });
    assert.equal(verdict.ok, false);
    assert.ok(verdict.failures.length > 0);
  });

  test("bắt loại tập nghiệm sai và bậc sụp", () => {
    const verdict = verifyGeneratedCase({
      id: "ERR-TYPE",
      equation: "x + 1 = x + 2",
      solution_type: "finite",
      roots: ["0"],
      degree: 1,
    });
    assert.equal(verdict.ok, false);
  });

  test("bắt trùng lặp trong bộ đề", () => {
    const verdict = verifyCaseSet([
      { id: "A", equation: "x^2 - 5x + 6 = 0", solution_type: "finite",
        roots: ["2", "3"], canonical: "k1" },
      { id: "B", equation: "2x^2 - 10x + 12 = 0",
        solution_type: "finite", roots: ["2", "3"], canonical: "k1" },
    ]);
    // trùng canonical là cảnh báo về khoá chống rò rỉ, câu đề vẫn đúng
    assert.equal(verdict.ok, true);
    assert.equal(verdict.passed, 2);
    assert.equal(verdict.warnings.length, 1);
  });

  test("bắt đồng nhất thức có điều kiện không bị nhầm là vô nghiệm hay hữu hạn", () => {
    const ratId = verifyGeneratedCase({
      id: "ERR-RAT-ID",
      equation: "(x - 1)/(x - 1) = 1",
      solution_type: "empty",
      roots: [],
    });
    assert.equal(ratId.ok, false);
    const absId = verifyGeneratedCase({
      id: "ERR-ABS-ID",
      equation: "|x - 1| = x - 1",
      solution_type: "finite",
      roots: ["1"],
    });
    assert.equal(absId.ok, false);
  });
});
