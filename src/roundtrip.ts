/** Cổng kiểm chứng vòng tròn cho quy trình sinh đề.
 *
 * Sinh ngược từ nghiệm chỉ đúng tuyệt đối khi đề in ra được đọc lại
 * bằng một đường độc lập và cho đúng tập nghiệm đã chọn. Module này là
 * đường độc lập đó: nó nhận chuỗi đề đúng như học sinh nhìn thấy, giải
 * lại chỉ bằng 6 tool lõi, rồi so bậc, loại bài và toàn bộ tập nghiệm
 * với đáp án lưu kèm. Câu nào không khớp thì bộ đề không được đóng băng.
 *
 * Đây là công cụ kiểm chứng nội bộ của quy trình sinh đề, không nằm
 * trong TOOLS và không đưa cho LLM, để tránh hộp đen giải hộ.
 */
import { evalNumeric, parseExpression } from "./ast.ts";
import { evalConstant } from "./constant.ts";
import { callTool } from "./tools.ts";

type Json = Record<string, any>;

export interface GeneratedCase {
  id?: string;
  equation: string;
  solution_type: string;
  roots: string[];
  degree?: number;
  type?: string;
  canonical?: string;
}

export interface CaseVerdict {
  id: string;
  equation: string;
  ok: boolean;
  failures: string[];
  warnings: string[];
  computed: { solution_type: string; roots: string[] } | null;
}

export interface CaseSetVerdict {
  ok: boolean;
  total: number;
  passed: number;
  failures: CaseVerdict[];
  warnings: CaseVerdict[];
}

function tool(name: string, args: Json): Json {
  const result = callTool(name, args) as Json;
  if (!result.ok) {
    throw new Error(`${name} thất bại: ${result.error?.message_vi}`);
  }
  return result;
}

function approxOf(rootText: string): number {
  const expr = parseExpression(rootText);
  const constant = evalConstant(expr);
  if (constant !== null) return constant.toNumber();
  return evalNumeric(expr, "x", 0);
}

function rootsEqual(a: string, b: string): boolean {
  const ca = evalConstant(parseExpression(a));
  const cb = evalConstant(parseExpression(b));
  if (ca !== null && cb !== null) return ca.equals(cb);
  return Math.abs(approxOf(a) - approxOf(b)) < 1e-9;
}

function dedupeRoots(roots: string[]): string[] {
  const out: string[] = [];
  for (const r of roots) {
    if (!out.some((u) => rootsEqual(u, r))) out.push(r);
  }
  return out;
}

/** Giải phương trình đa thức chỉ bằng tool: đặt ẩn phụ nếu trùng
 *  phương, phân tích nhân tử, giải từng thừa số bậc <= 2. */
function rootsOfPolynomial(equation: string):
  { type: string; roots: string[] } {
  const parsed = tool("parse_equation", { equation });
  const varName = (parsed.variable as string) || "x";
  if (parsed.degree === null || parsed.degree <= 2) {
    const solved = tool("solve_low_degree", { equation });
    return { type: solved.solution_type,
             roots: solved.roots.map((r: Json) => r.exact) };
  }
  const moved = tool("transform_equation",
                     { equation, operation: "move_all_left" });
  const expr = (moved.after as string).split("=")[0]!;
  const powRe = new RegExp(`${varName}\\^(\\d+)`, "g");
  const powers = [...expr.matchAll(powRe)].map((m) => Number(m[1]));
  const linRe1 = new RegExp(`(^|[^0-9a-z^])${varName}(?![0-9a-z^])`);
  const linRe2 = new RegExp(`\\*${varName}(?![0-9a-z^])`);
  const hasLinearTerm = linRe1.test(expr) || linRe2.test(expr);
  if (powers.length > 0 && powers.every((p) => p % 2 === 0) && !hasLinearTerm) {
    const subVar = varName === "x" ? "t" : "x";
    const sub = tool("transform_equation", {
      equation, operation: "substitute",
      params: { expression: `${varName}^2`, new_variable: subVar },
    });
    const tRoots = rootsOfPolynomial(sub.after).roots;
    const roots: string[] = [];
    for (const t of tRoots) {
      const value = approxOf(t);
      if (value > 1e-12) roots.push(`-sqrt(${t})`, `sqrt(${t})`);
      else if (Math.abs(value) <= 1e-12) roots.push("0");
    }
    const uniq = dedupeRoots(roots);
    return { type: uniq.length ? "finite" : "empty", roots: uniq };
  }
  const factored = tool("factor_polynomial", { expression: expr });
  const roots: string[] =
    factored.rational_roots.map((r: Json) => r.exact);
  for (const factor of factored.factors as Json[]) {
    if (factor.degree >= 2) {
      const solved = tool("solve_low_degree",
                          { equation: `${factor.factor} = 0` });
      roots.push(...solved.roots.map((r: Json) => r.exact));
    }
  }
  const uniq = dedupeRoots(roots);
  return { type: uniq.length ? "finite" : "empty", roots: uniq };
}

/** Giải lại đề in ra, gồm phân thức, căn và trị tuyệt đối với đối
 *  chiếu điều kiện để loại nghiệm ngoại lai. */
export function solvePrintedEquation(equation: string):
  { type: string; roots: string[] } {
  const parsed = tool("parse_equation", { equation });
  if (parsed.type === "polynomial") {
    const solved = rootsOfPolynomial(equation);
    if (solved.type === "all_real" &&
        (parsed.domain_conditions ?? []).length > 0) {
      return { type: "unknown", roots: [] };
    }
    if (solved.roots.length > 0 &&
        (parsed.domain_conditions ?? []).length > 0) {
      const checked = tool("verify", {
        mode: "roots", equation, roots: solved.roots,
      });
      const accepted = (checked.roots as Json[])
        .filter((r) => r.accepted)
        .map((r) => r.root as string);
      const uniq = dedupeRoots(accepted);
      return { type: uniq.length ? "finite" : "empty", roots: uniq };
    }
    return solved;
  }
  let roots: string[];
  if (parsed.type === "rational") {
    const cleared = tool("transform_equation", {
      equation, operation: "clear_denominator",
    });
    const polyRes = rootsOfPolynomial(cleared.after);
    if (polyRes.type === "all_real") return { type: "unknown", roots: [] };
    roots = polyRes.roots;
  } else if (parsed.type === "radical") {
    const squared = tool("transform_equation", {
      equation, operation: "square_both_sides",
    });
    const polyRes = rootsOfPolynomial(squared.after);
    if (polyRes.type === "all_real") return { type: "unknown", roots: [] };
    roots = polyRes.roots;
  } else if (parsed.type === "absolute") {
    const split = tool("transform_equation", {
      equation, operation: "abs_cases",
    });
    roots = [];
    for (const branch of split.cases as Json[]) {
      const branchRes = rootsOfPolynomial(branch.equation);
      if (branchRes.type === "all_real") return { type: "unknown", roots: [] };
      roots.push(...branchRes.roots);
    }
  } else {
    throw new Error(`Loại bài ngoài phạm vi kiểm chứng: ${parsed.type}`);
  }
  const checked = tool("verify", { mode: "roots", equation, roots });
  const accepted = (checked.roots as Json[])
    .filter((r) => r.accepted)
    .map((r) => r.root as string);
  const uniq = dedupeRoots(accepted);
  return { type: uniq.length ? "finite" : "empty", roots: uniq };
}

/** Kiểm chứng một câu đề đã in ra so với đáp án lưu kèm. */
export function verifyGeneratedCase(c: GeneratedCase): CaseVerdict {
  const failures: string[] = [];
  let computed: CaseVerdict["computed"] = null;
  try {
    const parsed = tool("parse_equation", { equation: c.equation });
    if (c.type !== undefined && parsed.type !== c.type) {
      failures.push(`Loại bài in ra là ${parsed.type}, ` +
                    `đáp án lưu là ${c.type}.`);
    }
    if (c.degree !== undefined && parsed.type === "polynomial" &&
        parsed.degree !== null && parsed.degree !== c.degree &&
        c.solution_type === "finite") {
      failures.push(`Bậc in ra là ${parsed.degree}, ` +
                    `đáp án lưu là ${c.degree}.`);
    }
    const solved = solvePrintedEquation(c.equation);
    computed = { solution_type: solved.type, roots: solved.roots };
    if (solved.type !== c.solution_type) {
      failures.push(`Loại tập nghiệm in ra là ${solved.type}, ` +
                    `đáp án lưu là ${c.solution_type}.`);
    }
    if (solved.roots.length !== c.roots.length) {
      failures.push(`Số nghiệm in ra là ${solved.roots.length} ` +
        `[${solved.roots.join("; ")}], đáp án lưu là ${c.roots.length} ` +
        `[${c.roots.join("; ")}].`);
    } else {
      for (const expected of c.roots) {
        if (!solved.roots.some((r) => rootsEqual(r, expected))) {
          failures.push(`Nghiệm lưu ${expected} không phải nghiệm của ` +
                        "đề in ra.");
        }
      }
      for (const got of solved.roots) {
        if (!c.roots.some((r) => rootsEqual(r, got))) {
          failures.push(`Đề in ra có nghiệm ${got} không nằm trong ` +
                        "đáp án lưu.");
        }
      }
    }
    // mọi nghiệm lưu phải thay vào đề in ra được, kể cả điều kiện xác định
    if (c.roots.length > 0) {
      const checked = tool("verify", {
        mode: "roots", equation: c.equation, roots: c.roots,
      });
      for (const r of checked.roots as Json[]) {
        if (!r.accepted) {
          failures.push(`Nghiệm lưu ${r.root} bị loại khi thay vào đề ` +
                        `in ra: ${r.reject_reason_vi}`);
        }
      }
    }
  } catch (err) {
    failures.push(err instanceof Error ? err.message : String(err));
  }
  return {
    id: c.id ?? "(không id)",
    equation: c.equation,
    ok: failures.length === 0,
    failures,
    warnings: [],
    computed,
  };
}

/** Kiểm chứng cả bộ đề, gồm trùng lặp theo canonical và đề chuẩn hoá. */
export function verifyCaseSet(cases: GeneratedCase[]): CaseSetVerdict {
  const verdicts = cases.map(verifyGeneratedCase);
  const seenCanonical = new Map<string, string>();
  const seenEquation = new Map<string, string>();
  cases.forEach((c, i) => {
    const verdict = verdicts[i]!;
    if (c.canonical !== undefined) {
      const prev = seenCanonical.get(c.canonical);
      if (prev !== undefined) {
        // Trùng canonical không làm câu đề sai, nhưng làm khoá chống
        // trùng/chống rò rỉ mất độ phân giải: cảnh báo để sửa bộ sinh.
        verdict.warnings.push(`Trùng canonical với câu ${prev}.`);
      } else {
        seenCanonical.set(c.canonical, verdict.id);
      }
    }
    const parsed = callTool("parse_equation",
                            { equation: c.equation }) as Json;
    if (parsed.ok) {
      const key = parsed.normalized as string;
      const prev = seenEquation.get(key);
      if (prev !== undefined && prev !== verdict.id) {
        verdict.ok = false;
        verdict.failures.push(`Trùng đề chuẩn hoá với câu ${prev}.`);
      } else {
        seenEquation.set(key, verdict.id);
      }
    }
  });
  const failures = verdicts.filter((v) => !v.ok);
  return {
    ok: failures.length === 0,
    total: cases.length,
    passed: cases.length - failures.length,
    failures,
    warnings: verdicts.filter((v) => v.warnings.length > 0),
  };
}
