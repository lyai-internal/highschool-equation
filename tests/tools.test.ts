import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { callTool, validateOutput } from "../src/index.ts";

type Json = Record<string, any>;

function ok(name: string, args: Json): Json {
  const result = callTool(name, args) as Json;
  assert.equal(result.ok, true, JSON.stringify(result));
  JSON.stringify(result); // phải JSON-serializable để đưa cho LLM
  return result;
}

function err(name: string, args: Json): Json {
  const result = callTool(name, args) as Json;
  assert.equal(result.ok, false, JSON.stringify(result));
  assert.ok(result.error.code);
  return result;
}

describe("parse_equation", () => {
  test("ký hiệu mũ trên", () => {
    const r = ok("parse_equation", { equation: "x² - 2x = 3" });
    assert.equal(r.type, "polynomial");
    assert.equal(r.degree, 2);
    assert.deepEqual(r.coefficients, ["1", "-2", "-3"]);
  });

  test("dấu phẩy thập phân là chính xác", () => {
    const r = ok("parse_equation", { equation: "-6,7x - 3,1 = 18,675" });
    assert.deepEqual(r.coefficients, ["-67/10", "-871/40"]);
    assert.ok(r.notes.length > 0);
  });

  test("điều kiện mẫu không bị rút gọn mất", () => {
    // (3x-3)/(x-1) rút gọn thành 3 nhưng điều kiện x != 1 phải còn
    const r = ok("parse_equation", { equation: "(3x-3)/(x-1) = -4" });
    assert.equal(r.type, "rational");
    assert.deepEqual(
      r.domain_conditions.map((c: Json) => c.expression), ["x - 1"]);
    assert.ok(r.normalized.includes("(3*x - 3)/(x - 1)"));
    const cancelled = ok("parse_equation",
                         { equation: "(x-1)^2/(x-1) = 0" });
    assert.equal(cancelled.type, "rational");
    assert.deepEqual(
      cancelled.domain_conditions.map((c: Json) => c.expression),
      ["x - 1"]);
  });

  test("căn và trị tuyệt đối", () => {
    const r = ok("parse_equation", { equation: "sqrt(x-1) = 2" });
    assert.equal(r.type, "radical");
    assert.equal(r.domain_conditions[0].kind, "radicand_nonnegative");
    const a = ok("parse_equation", { equation: "|2x-1| = x+2" });
    assert.equal(a.type, "absolute");
  });

  test("đồng nhất thức và mâu thuẫn", () => {
    const r = ok("parse_equation", { equation: "8x + 6 = 8x + 6" });
    assert.equal(r.degree, null);
    const s = ok("solve_low_degree", { equation: "8x + 6 = 8x + 6" });
    assert.equal(s.solution_type, "all_real");
    const c = ok("parse_equation", { equation: "x + 1 = x + 2" });
    assert.equal(c.degree, 0);
  });

  test("từ chối đầu vào nguy hiểm và ký hiệu lạ", () => {
    err("parse_equation", { equation: "__import__('os') = 1" });
    err("parse_equation", { equation: "sin(x) = 0" });
    err("parse_equation", { equation: "x + y = 1" });
    err("parse_equation", { equation: "x^2 - 1" });
    err("parse_equation", { equation: "" });
    const divZero = err("parse_equation", { equation: "x + 1/0 = 2" });
    assert.equal(divZero.error.code, "divide_by_zero");
  });

  test("ký hiệu √x, ∛x, ×, ÷ và ẩn t nhân ẩn", () => {
    const r = ok("parse_equation", { equation: "√x = 2" });
    assert.equal(r.type, "radical");
    const t = ok("parse_equation", { equation: "2t - 4 = 0" });
    assert.equal(t.variable, "t");
    const mul = ok("parse_equation", { equation: "2×x ÷ 3 = 4" });
    assert.equal(mul.type, "polynomial");
  });
});

describe("transform_equation", () => {
  test("chuyển vế thu gọn", () => {
    const r = ok("transform_equation", {
      equation: "x^4 - 5x^3 - 24x^2 + 149x - 164 = -3x - 4",
      operation: "move_all_left",
    });
    assert.equal(r.after, "x^4 - 5*x^3 - 24*x^2 + 152*x - 160 = 0");
    assert.equal(r.equivalence, "equivalent");
  });

  test("chia hệ số chung và hoàn thành bình phương", () => {
    const r = ok("transform_equation", {
      equation: "2x^2 - 8x + 6 = 0", operation: "divide_common",
    });
    assert.equal(r.after, "x^2 - 4*x + 3 = 0");
    const c = ok("transform_equation", {
      equation: "x^2 - 4x + 3 = 0", operation: "complete_square",
    });
    assert.ok(c.after.includes("(x - 2)^2"));
  });

  test("đặt ẩn phụ trùng phương và x^2+x", () => {
    const r = ok("transform_equation", {
      equation: "x^4 - 5x^2 + 4 = 0", operation: "substitute",
      params: { expression: "x^2", new_variable: "t" },
    });
    assert.equal(r.after, "t^2 - 5*t + 4 = 0");
    assert.equal(r.conditions_added[0].expression, "t >= 0");
    const s = ok("transform_equation", {
      equation: "(x^2+x)^2 - 4(x^2+x) - 12 = 0", operation: "substitute",
      params: { expression: "x^2+x", new_variable: "t" },
    });
    assert.equal(s.after, "t^2 - 4*t - 12 = 0");
    assert.equal(s.conditions_added[0].expression, "t >= -1/4");
  });

  test("đặt ẩn phụ không áp dụng được", () => {
    err("transform_equation", {
      equation: "x^3 + x + 1 = 0", operation: "substitute",
      params: { expression: "x^2", new_variable: "t" },
    });
  });

  test("khử mẫu giữ điều kiện", () => {
    const r = ok("transform_equation", {
      equation: "(3x-3)/(x-1) = -4", operation: "clear_denominator",
    });
    assert.equal(r.equivalence, "equivalent_under_conditions");
    assert.equal(r.conditions_added[0].expression, "x - 1");
  });

  test("bình phương hai vế là hệ quả", () => {
    const r = ok("transform_equation", {
      equation: "sqrt(x+2) = x", operation: "square_both_sides",
    });
    assert.equal(r.equivalence, "implication");
    assert.ok(r.conditions_added.length > 0);
    const negSqrt = ok("transform_equation", {
      equation: "-sqrt(x+2) = x", operation: "square_both_sides",
    });
    assert.equal(negSqrt.conditions_added[0].expression, "x <= 0");
  });

  test("chia trường hợp trị tuyệt đối", () => {
    const r = ok("transform_equation", {
      equation: "|2x-1| = x+2", operation: "abs_cases",
    });
    assert.equal(r.cases.length, 2);
    assert.equal(r.cases[0].equation, "x - 3 = 0");
    assert.equal(r.equivalence, "case_split");
  });

  test("thao tác lạ bị từ chối", () => {
    err("transform_equation", { equation: "x = 1", operation: "teleport" });
  });
});

describe("factor_polynomial", () => {
  test("bậc 4 đầy đủ", () => {
    const r = ok("factor_polynomial", {
      expression: "x^4 - 5x^3 - 24x^2 + 152x - 160",
    });
    assert.equal(r.factorable_over_rationals, true);
    const roots = r.rational_roots.map((x: Json) => x.exact).sort();
    assert.deepEqual(roots, ["4", "5"]);
  });

  test("mức gợi ý", () => {
    const r = ok("factor_polynomial", {
      expression: "x^2 - 5x + 6", hint_level: "candidates",
    });
    assert.ok(r.rational_root_candidates.includes("2"));
    assert.equal(r.factors, undefined);
    const one = ok("factor_polynomial", {
      expression: "x^2 - 5x + 6", hint_level: "one_factor",
    });
    assert.ok(["x - 2", "x - 3"].includes(one.factor.factor));
  });

  test("không phân tích được trên số hữu tỉ", () => {
    assert.equal(ok("factor_polynomial", { expression: "x^2 - 2" })
      .factorable_over_rationals, false);
    assert.equal(ok("factor_polynomial", { expression: "x^3 - 5" })
      .factorable_over_rationals, false);
  });

  test("thừa số bậc hai nguyên của bậc 4 hồi quy", () => {
    const r = ok("factor_polynomial", {
      expression: "x^4 - 11x^3 + 30x^2 - 11x + 1",
    });
    assert.equal(r.factorable_over_rationals, true);
    assert.equal(r.factors.length, 2);
    assert.ok(r.factors.every((f: Json) => f.degree === 2));
  });

  test("bội của nghiệm", () => {
    const r = ok("factor_polynomial", { expression: "x^3 - 3x^2 + 4" });
    const mult = Object.fromEntries(
      r.rational_roots.map((x: Json) => [x.exact, x.multiplicity]));
    assert.deepEqual(mult, { "2": 2, "-1": 1 });
  });
});

describe("solve_low_degree", () => {
  test("Δ lớn xấu", () => {
    const r = ok("solve_low_degree", { equation: "8x^2 - 73x + 19 = 0" });
    assert.equal(r.delta, "4721");
    assert.deepEqual(r.roots.map((x: Json) => x.exact),
                     ["73/16 - sqrt(4721)/16", "73/16 + sqrt(4721)/16"]);
  });

  test("các trường hợp bậc 2", () => {
    assert.equal(ok("solve_low_degree", { equation: "x^2 + 1 = 0" })
      .solution_type, "empty");
    const dbl = ok("solve_low_degree", { equation: "x^2 - 4x + 4 = 0" });
    assert.equal(dbl.roots[0].multiplicity, 2);
    const coeff = ok("solve_low_degree",
                     { coefficients: ["1", "-6", "8"] });
    assert.equal(coeff.delta_prime, "1");
    assert.deepEqual(coeff.vieta, { sum: "6", product: "8" });
  });

  test("bậc 1 suy biến", () => {
    assert.equal(ok("solve_low_degree",
                    { equation: "2(x+1) = 2x + 5" }).solution_type, "empty");
    assert.equal(ok("solve_low_degree",
                    { equation: "2(x+1) = 2x + 2" }).solution_type,
                 "all_real");
  });

  test("luỹ thừa thuần", () => {
    const cube = ok("solve_low_degree", { equation: "x^3 = 5" });
    assert.equal(cube.roots[0].exact, "cbrt(5)");
    const quartic = ok("solve_low_degree", { equation: "x^4 = 16" });
    assert.deepEqual(quartic.roots.map((x: Json) => x.exact), ["-2", "2"]);
    assert.equal(ok("solve_low_degree", { equation: "x^4 = -1" })
      .solution_type, "empty");
  });

  test("bậc quá cao bị từ chối", () => {
    err("solve_low_degree", { equation: "x^3 + x^2 + x + 1 = 0" });
  });
});

describe("verify", () => {
  test("tương đương hai phương trình", () => {
    assert.equal(ok("verify", {
      mode: "step", equation: "2x - 4 = 0", equation_b: "x - 2 = 0",
    }).equivalent, true);
    assert.equal(ok("verify", {
      mode: "step", equation: "x^2 = 4", equation_b: "x = 2",
    }).equivalent, false);
  });

  test("phân tích nhân tử đúng sai", () => {
    assert.equal(ok("verify", {
      mode: "factorization", expression: "x^2 - 5x + 6",
      claimed_factorization: "(x-2)(x-3)",
    }).correct, true);
    assert.equal(ok("verify", {
      mode: "factorization", expression: "x^2 - 5x + 6",
      claimed_factorization: "(x-1)(x-6)",
    }).correct, false);
  });

  test("nghiệm ngoại lai và điều kiện xác định", () => {
    const r = ok("verify", {
      mode: "roots", equation: "(3x-3)/(x-1) = -4", roots: ["1"],
    });
    assert.equal(r.roots[0].accepted, false);
    assert.ok(r.roots[0].reject_reason_vi.includes("mẫu"));
    const s = ok("verify", {
      mode: "roots", equation: "sqrt(x+2) = x", roots: ["2", "-1"],
    });
    assert.deepEqual(s.roots.map((x: Json) => x.accepted), [true, false]);
    const nested = ok("verify", {
      mode: "roots", equation: "x^4 - 12x^2 = -2",
      roots: ["-sqrt(6 - sqrt(34))", "sqrt(6 - sqrt(34))"],
    });
    assert.deepEqual(nested.roots.map((x: Json) => x.accepted),
                     [true, true]);
    const negEvenFrac = ok("verify", {
      mode: "roots", equation: "x^(2/3) = 4", roots: ["-8"],
    });
    assert.equal(negEvenFrac.roots[0].accepted, true);
    const badMode = err("verify", { mode: "roots" });
    assert.equal(badMode.error.code, "bad_params");
  });
});

describe("simplify_exact và registry", () => {
  test("rút gọn căn và phân số", () => {
    assert.equal(ok("simplify_exact", { expression: "sqrt(72)/2" })
      .simplified, "3*sqrt(2)");
    assert.equal(ok("simplify_exact", { expression: "1/3 + 1/6" })
      .simplified, "1/2");
    assert.equal(ok("simplify_exact", { expression: "(1+sqrt(3))/2" })
      .simplified, "1/2 + sqrt(3)/2");
    assert.equal(ok("simplify_exact", { expression: "1/(sqrt(3) + sqrt(2))" })
      .simplified, "-sqrt(2) + sqrt(3)");
  });

  test("tool lạ và tham số sai", () => {
    err("solve_everything", {});
    err("parse_equation", {});
    err("parse_equation", { equation: "x = 1", extra: 1 });
  });
});

describe("validateOutput", () => {
  function validOutput(): Json {
    return {
      problem: { input_raw: "x^2-5x+6=0", normalized_latex: "x^2-5x+6=0",
                 variable: "x", degree: 2, type: "polynomial",
                 domain_conditions: [] },
      plan: { method: "factor", rationale_vi: "Phân tích." },
      steps: [{ id: 1, kind: "factor", tool: "factor_polynomial",
                before_latex: "x^2-5x+6=0", after_latex: "(x-2)(x-3)=0",
                justification_vi: "Phân tích nhân tử.",
                equivalence: "equivalent", conditions_added: [] }],
      solution: { type: "finite", roots: [
        { exact: "2", latex: "2", accepted: true, reject_reason: null },
        { exact: "3", latex: "3", accepted: true, reject_reason: null },
      ] },
      verification: { all_steps_verified: true,
                      roots_checked_against_original: true,
                      extraneous_removed: [] },
      teaching: { key_idea_vi: "Tích bằng 0." },
      status: "solved_exact",
    };
  }

  test("output hợp lệ", () => {
    assert.equal(validateOutput(validOutput()).valid, true);
  });

  test("output mâu thuẫn bị từ chối", () => {
    const a = validOutput();
    a.verification.roots_checked_against_original = false;
    assert.equal(validateOutput(a).valid, false);
    const b = validOutput();
    b.solution.roots[0].accepted = false; // thiếu lý do loại
    assert.equal(validateOutput(b).valid, false);
  });
});
