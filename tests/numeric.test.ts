import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  solveEquation, sortRoots, verifyNumericRoot,
} from "../src/index.ts";

describe("kiểm chứng số cho bài ngoài phạm vi (Chi vòng a/b 15/12)", () => {
  test("2^x = 8: nghiệm 3 qua kiểm chứng thay số", () => {
    assert.equal(verifyNumericRoot("2^x = 8", "3"), true);
    assert.equal(verifyNumericRoot("2^x = 8", "2"), false);
  });

  test("sin(x) = 0: nghiệm 0 qua, nghiệm 1 không qua", () => {
    assert.equal(verifyNumericRoot("sin(x) = 0", "0"), true);
    assert.equal(verifyNumericRoot("sin(x) = 0", "1"), false);
  });

  test("nghiệm dạng căn/phân số thay số được", () => {
    assert.equal(verifyNumericRoot("x^2 = 2", "sqrt(2)"), true);
    assert.equal(verifyNumericRoot("2x = 1", "1/2"), true);
    assert.equal(verifyNumericRoot("x^3 + x + 1 = 0",
      "cbrt((-9+sqrt(93))/18)+cbrt((-9-sqrt(93))/18)"), true);
  });

  test("sắp xếp nghiệm tăng dần", () => {
    assert.deepEqual(sortRoots(["3", "2", "1"]), ["1", "2", "3"]);
    assert.deepEqual(sortRoots(["8", "-2"]), ["-2", "8"]);
    const trace = solveEquation("(x-3)(x-1)(x-2) = 0");
    assert.deepEqual(trace.solution.roots, ["1", "2", "3"]);
  });

  test("phân thức không bị gọi là phương trình bậc", () => {
    const trace = solveEquation("(3x-3)/(x-1) = -4");
    const parse = trace.steps[0]!;
    assert.match(parse.justification_vi, /phân thức/);
    assert.doesNotMatch(parse.justification_vi, /bậc/);
    assert.deepEqual(parse.conditions, ["x - 1 != 0"]);
  });

  test("|2x+1|=0: trường hợp âm loại nghiệm không thỏa điều kiện", () => {
    const trace = solveEquation("|2x+1|=0");
    assert.deepEqual(trace.solution.roots, ["-1/2"]);
    assert.ok(trace.steps.some((s) => s.kind === "abs_case_reject"));
  });
});
