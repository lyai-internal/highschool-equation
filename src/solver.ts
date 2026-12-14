/** Bộ giải hộp đen: máy giải trọn bài và trả vết lời giải từng bước.
 *
 * Kiến trúc chốt 2026-12-15: bộ giải chịu trách nhiệm đúng sai, LLM chỉ
 * diễn giải vết lời giải cho học sinh. Mỗi bước trong vết ứng với một
 * thao tác học sinh làm trên giấy và đã qua kiểm chứng nội bộ; LLM viết
 * lời giảng gắn theo id bước, không tự sinh số hay phương trình mới.
 * Hệ thống hiển thị phương trình từ vết, không lấy từ văn bản LLM.
 */
import {
  type Expr, containsRadical, equationToString, evalNumeric, makeAdd, neg,
  parseEquation, parseExpression, radicandsOf, sub,
} from "./ast.ts";
import { ExactConstant, evalConstant } from "./constant.ts";
import { evalNumeric as evalNum, sortRoots } from "./numeric.ts";
import { callTool, type ToolDefinition } from "./tools.ts";

type Json = Record<string, any>;

export interface TraceStep {
  id: number;
  kind: string;
  title_vi: string;
  before: string | null;
  after: string | null;
  conditions: string[];
  justification_vi: string;
  detail: Json;
}

export interface SolutionTrace {
  ok: boolean;
  status: "solved_exact" | "solved_partial" | "unsupported" | "error";
  problem: Json;
  plan_vi: string;
  steps: TraceStep[];
  solution: {
    type: string;
    roots: string[];
    rejected: { root: string; reason_vi: string }[];
  };
  verification: {
    roots_checked_against_original: boolean;
    all_accepted: boolean;
  };
  error?: { code: string; message_vi: string };
}

function tool(name: string, args: Json): Json {
  const result = callTool(name, args) as Json;
  if (!result.ok) {
    throw new Error(result.error?.message_vi ?? `${name} thất bại`);
  }
  return result;
}

class TraceBuilder {
  steps: TraceStep[] = [];
  add(kind: string, title_vi: string, before: string | null,
      after: string | null, justification_vi: string,
      conditions: string[] = [], detail: Json = {}): void {
    this.steps.push({
      id: this.steps.length + 1, kind, title_vi, before, after,
      conditions, justification_vi, detail,
    });
  }
}

function approxOf(rootText: string): number {
  const expr = parseExpression(rootText);
  const constant = evalConstant(expr);
  return constant !== null ? constant.toNumber()
    : evalNumeric(expr, "x", 0);
}

function rootsEqual(a: string, b: string): boolean {
  const ca = evalConstant(parseExpression(a));
  const cb = evalConstant(parseExpression(b));
  if (ca !== null && cb !== null) return ca.equals(cb);
  return Math.abs(approxOf(a) - approxOf(b)) < 1e-9;
}

function dedupe(roots: string[]): string[] {
  const out: string[] = [];
  for (const r of roots) {
    if (!out.some((u) => rootsEqual(u, r))) out.push(r);
  }
  return out;
}

interface PartialResult {
  type: string;
  roots: string[];
  complete: boolean;
}

function hasCubeRoot(e: Expr, varName: string): boolean {
  switch (e.kind) {
    case "pow":
      return (e.exp.den === 3n && containsRadical(e, varName)) ||
        hasCubeRoot(e.base, varName);
    case "add": return e.terms.some((t) => hasCubeRoot(t, varName));
    case "mul": return e.factors.some((f) => hasCubeRoot(f, varName));
    case "abs": return hasCubeRoot(e.arg, varName);
    default: return false;
  }
}

/** Nếu phương trình có đúng một hạng tử chứa căn đứng lẫn với các hạng tử
 *  không chứa căn (vd: sqrt(x+2) - 3 = 0), cô lập căn thức sang một vế. */
function isolateSingleRadical(equation: string): string | null {
  const { lhs, rhs, variable: varName } = parseEquation(equation);
  const lhsHasAddRad = lhs.kind === "add" && containsRadical(lhs, varName);
  const rhsHasAddRad = rhs.kind === "add" && containsRadical(rhs, varName);
  if (!lhsHasAddRad && !rhsHasAddRad) return null;
  const diff = sub(lhs, rhs);
  const terms = diff.kind === "add" ? diff.terms : [diff];
  const radTerms = terms.filter((t) => containsRadical(t, varName));
  const otherTerms = terms.filter((t) => !containsRadical(t, varName));
  if (radTerms.length !== 1 || otherTerms.length === 0) return null;
  let radSide = radTerms[0]!;
  let otherSide = makeAdd(otherTerms.map((t) => neg(t)));
  if (radSide.kind === "mul" && radSide.factors[0]?.kind === "num" &&
      radSide.factors[0].value.sign() < 0) {
    radSide = neg(radSide);
    otherSide = neg(otherSide);
  }
  return equationToString(radSide, otherSide);
}

/** Giải phương trình đa thức, ghi vết từng bước. */
function solvePolynomial(equation: string, trace: TraceBuilder):
  PartialResult {
  const parsed = tool("parse_equation", { equation });
  const varName = (parsed.variable as string) || "x";
  if (parsed.degree === null || parsed.degree <= 2) {
    const solved = tool("solve_low_degree", { equation });
    trace.add("solve_low_degree",
      parsed.degree === 2 ? "Giải phương trình bậc hai"
        : "Giải phương trình bậc nhất hoặc suy biến",
      equation, null,
      solved.explanation_vi ??
        (parsed.degree === 2
          ? "Áp dụng công thức nghiệm đã học: tính biệt thức, xét dấu, rồi viết nghiệm."
          : "Chuyển vế và giải phương trình bậc nhất."),
      [], { variable: solved.variable ?? varName,
            delta: solved.delta ?? null,
            delta_prime: solved.delta_prime ?? null,
            vieta: solved.vieta ?? null,
            roots: solved.roots });
    return { type: solved.solution_type,
             roots: solved.roots.map((r: Json) => r.exact),
             complete: true };
  }
  // Dạng luỹ thừa thuần x^n = a giải trực tiếp bằng căn bậc n.
  const pure = callTool("solve_low_degree", { equation }) as Json;
  if (pure.ok) {
    trace.add("solve_low_degree", "Giải dạng luỹ thừa thuần", equation,
      null, "Đưa về x^n = a rồi lấy căn bậc n hai vế.",
      [], { roots: pure.roots });
    return { type: pure.solution_type,
             roots: pure.roots.map((r: Json) => r.exact),
             complete: true };
  }
  const moved = tool("transform_equation",
                     { equation, operation: "move_all_left" });
  const expr = (moved.after as string).split("=")[0]!;
  if (moved.after !== equation) {
    trace.add("move_all_left", "Chuyển vế và thu gọn", equation,
              moved.after,
              "Chuyển mọi hạng tử về một vế, vế còn lại bằng 0.");
  }
  const powRe = new RegExp(`${varName}\\^(\\d+)`, "g");
  const powers = [...expr.matchAll(powRe)].map((m) => Number(m[1]));
  const linRe1 = new RegExp(`(^|[^0-9a-z^])${varName}(?![0-9a-z^])`);
  const linRe2 = new RegExp(`\\*${varName}(?![0-9a-z^])`);
  const hasLinearTerm = linRe1.test(expr) || linRe2.test(expr);
  if (powers.length > 0 && powers.every((p) => p % 2 === 0) && !hasLinearTerm) {
    const subVar = varName === "x" ? "t" : "x";
    const sub = tool("transform_equation", {
      equation: moved.after, operation: "substitute",
      params: { expression: `${varName}^2`, new_variable: subVar },
    });
    trace.add("substitute", `Đặt ẩn phụ ${subVar} = ${varName}^2`,
      moved.after, sub.after,
      `Phương trình chỉ chứa luỹ thừa chẵn của ${varName} nên đặt ` +
      `${subVar} = ${varName}^2 để đưa về phương trình bậc thấp hơn theo ${subVar}.`,
      (sub.conditions_added ?? []).map((c: Json) => c.text_vi ?? c.expression));
    const tResult = solvePolynomial(sub.after, trace);
    const roots: string[] = [];
    for (const t of tResult.roots) {
      const tConst = evalConstant(parseExpression(t));
      const tRat = tConst?.rationalValue() ?? null;
      if (tRat !== null) {
        if (tRat.sign() > 0) {
          const r = ExactConstant.sqrtOf(tRat);
          roots.push(r.neg().toString(), r.toString());
        } else if (tRat.isZero()) {
          roots.push("0");
        }
      } else {
        const value = approxOf(t);
        if (value > 1e-12) roots.push(`-sqrt(${t})`, `sqrt(${t})`);
        else if (Math.abs(value) <= 1e-12) roots.push("0");
      }
    }
    const uniq = dedupe(roots);
    trace.add("back_substitute", `Trở về ẩn ${varName}`, null, null,
      `Với mỗi ${subVar} không âm, ${varName} = ±√${subVar}; ${subVar} âm bị loại vì ${varName}^2 không âm.`,
      [], { t_roots: tResult.roots, roots: uniq });
    return { type: uniq.length ? "finite" : "empty", roots: uniq,
             complete: tResult.complete };
  }
  const factored = tool("factor_polynomial", { expression: expr });
  trace.add("factor", "Phân tích thành nhân tử", moved.after,
    factored.factored_latex ? `${factored.factored_latex} = 0` : null,
    factored.note_vi ||
      "Tìm nghiệm hữu tỉ theo định lý nghiệm hữu tỉ, chia đa thức " +
      "để tách từng nhân tử.",
    [], { factors: factored.factors,
          rational_roots: factored.rational_roots,
          remainder_degree: factored.remainder_degree,
          methods: factored.methods });
  const roots: string[] =
    factored.rational_roots.map((r: Json) => r.exact);
  let complete = true;
  for (const factor of factored.factors as Json[]) {
    if (factor.degree === 2) {
      const sub = solvePolynomial(`${factor.factor} = 0`, trace);
      roots.push(...sub.roots);
    } else if (factor.degree >= 3) {
      const pureFactor = callTool("solve_low_degree",
        { equation: `${factor.factor} = 0` }) as Json;
      if (pureFactor.ok) {
        trace.add("solve_low_degree", "Giải thừa số dạng luỹ thừa thuần",
          `${factor.factor} = 0`, null,
          pureFactor.explanation_vi ??
            "Đưa về dạng luỹ thừa thuần rồi lấy căn bậc tương ứng hai vế.",
          [], { roots: pureFactor.roots });
        roots.push(...pureFactor.roots.map((r: Json) => r.exact));
      } else {
        complete = false;
        trace.add("unsupported_factor",
          "Thừa số bậc cao chưa đơn giản hoá được",
          `${factor.factor} = 0`, null,
          "Thừa số này không phân tích thêm được bằng kiến thức cấp 2, " +
          "nên phần nghiệm của nó chưa giải chính xác được.");
      }
    }
  }
  const uniq = dedupe(roots);
  // Chỉ nói "tích bằng 0" khi thật sự đã tách được thành nhiều thừa số
  // hoặc đã lấy được nghiệm hữu tỉ; một thừa số bậc cao nguyên khối
  // không áp dụng được bước này.
  if ((factored.factors as Json[]).length > 1 || uniq.length > 0) {
    trace.add("product_zero", "Tích bằng 0", null, null,
      "Tích của các thừa số bằng 0 khi và chỉ khi ít nhất một thừa số " +
      "bằng 0, nên nghiệm là hợp nghiệm của từng thừa số.",
      [], { roots: uniq });
  }
  return { type: uniq.length ? "finite" : "empty", roots: uniq,
           complete };
}

/** Giải trọn một phương trình và trả vết lời giải đã kiểm chứng. */
export function solveEquation(equation: string): SolutionTrace {
  const trace = new TraceBuilder();
  let parsed: Json;
  try {
    parsed = tool("parse_equation", { equation });
  } catch (err) {
    return {
      ok: false, status: "error",
      problem: { equation }, plan_vi: "", steps: [],
      solution: { type: "unknown", roots: [], rejected: [] },
      verification: { roots_checked_against_original: false,
                      all_accepted: false },
      error: { code: "parse_error",
               message_vi: err instanceof Error ? err.message
                 : String(err) },
    };
  }
  const TYPE_VI: Record<string, string> = {
    polynomial: "đa thức", rational: "phân thức",
    radical: "chứa căn", absolute: "chứa trị tuyệt đối",
  };
  trace.add("parse", "Đọc đề và xác định dạng bài", equation,
            parsed.normalized,
            `Đây là phương trình ${TYPE_VI[parsed.type] ?? parsed.type}` +
            // Chỉ phương trình đa thức mới gọi bậc; phân thức/căn/trị
            // tuyệt đối không gọi bậc theo tử số (Chi báo 15/12).
            (parsed.type === "polynomial" && parsed.degree !== null
              ? `, bậc ${parsed.degree}.` : "."),
            (parsed.domain_conditions ?? []).map((c: Json) =>
              c.kind === "denominator_nonzero"
                ? `${c.expression} != 0`
                : c.kind === "radicand_nonnegative"
                  ? `${c.expression} >= 0`
                  : (c.text_vi ?? c.expression ?? String(c))),
            { type: parsed.type, degree: parsed.degree,
              coefficients: parsed.coefficients ?? null });
  let result: PartialResult;
  let plan_vi: string;
  let hasInfiniteConditionalSet = false;
  try {
    if (parsed.type === "polynomial") {
      plan_vi = "Thu gọn, phân tích nhân tử hoặc đặt ẩn phụ, rồi giải " +
                "từng thừa số bậc thấp.";
      result = solvePolynomial(equation, trace);
      if (result.type === "all_real" &&
          (parsed.domain_conditions ?? []).length > 0) {
        hasInfiniteConditionalSet = true;
      }
    } else if (parsed.type === "rational") {
      plan_vi = "Đặt điều kiện mẫu khác 0, khử mẫu, giải phương trình " +
                "thu được rồi đối chiếu điều kiện.";
      const cleared = tool("transform_equation", {
        equation, operation: "clear_denominator",
      });
      trace.add("clear_denominator", "Khử mẫu", equation, cleared.after,
        "Nhân hai vế với mẫu chung; phép biến đổi chỉ tương đương " +
        "dưới điều kiện mẫu khác 0.",
        (cleared.conditions_added ?? []).map((c: Json) => c.text_vi ?? c.expression));
      result = solvePolynomial(cleared.after, trace);
      if (result.type === "all_real") hasInfiniteConditionalSet = true;
    } else if (parsed.type === "radical") {
      const isolated = isolateSingleRadical(equation);
      const workEq = isolated ?? equation;
      if (isolated !== null) {
        trace.add("isolate_radical", "Cô lập căn thức về một vế", equation,
          isolated, "Chuyển các hạng tử không chứa căn sang vế còn lại.");
      }
      const parsedWork = parseEquation(workEq);
      const hasEvenRad =
        radicandsOf(parsedWork.lhs, parsedWork.variable).length > 0 ||
        radicandsOf(parsedWork.rhs, parsedWork.variable).length > 0;
      const hasCube =
        hasCubeRoot(parsedWork.lhs, parsedWork.variable) ||
        hasCubeRoot(parsedWork.rhs, parsedWork.variable);
      if (hasCube && !hasEvenRad) {
        plan_vi = "Cô lập căn bậc ba, lập phương hai vế (phép biến đổi " +
                  "tương đương trên tập số thực) rồi giải phương trình thu được.";
        const cubed = tool("transform_equation", {
          equation: workEq, operation: "cube_both_sides",
        });
        trace.add("cube_both_sides", "Lập phương hai vế", workEq,
          cubed.after,
          "Lập phương hai vế là phép biến đổi tương đương trên tập số thực.");
        result = solvePolynomial(cubed.after, trace);
        if (result.type === "all_real" &&
            (parsed.domain_conditions ?? []).length > 0) {
          hasInfiniteConditionalSet = true;
        }
      } else {
        plan_vi = "Đặt điều kiện biểu thức dưới căn không âm, bình " +
                  "phương hai vế, giải rồi thay lại để loại nghiệm " +
                  "ngoại lai.";
        const squared = tool("transform_equation", {
          equation: workEq, operation: "square_both_sides",
        });
        trace.add("square_both_sides", "Bình phương hai vế", workEq,
          squared.after,
          "Bình phương hai vế là phép suy ra, không phải tương đương, " +
          "nên nghiệm tìm được phải thay lại vào đề gốc.",
          (squared.conditions_added ?? []).map((c: Json) => c.text_vi ?? c.expression));
        result = solvePolynomial(squared.after, trace);
        if (result.type === "all_real") hasInfiniteConditionalSet = true;
      }
    } else if (parsed.type === "absolute") {
      plan_vi = "Chia trường hợp theo dấu của biểu thức trong trị " +
                "tuyệt đối, giải từng trường hợp rồi đối chiếu.";
      const split = tool("transform_equation", {
        equation, operation: "abs_cases",
      });
      const roots: string[] = [];
      let complete = true;
      for (const branch of split.cases as Json[]) {
        trace.add("abs_case", "Trường hợp trị tuyệt đối", equation,
          branch.equation,
          branch.label_vi ??
            "Xét dấu của biểu thức trong trị tuyệt đối.",
          branch.condition ? [branch.condition] : []);
        const sub = solvePolynomial(branch.equation, trace);
        if (sub.type === "all_real") {
          hasInfiniteConditionalSet = true;
          complete = false;
        }
        // Đối chiếu điều kiện của trường hợp ngay tại trường hợp đó:
        // nghiệm không thỏa điều kiện dấu thì loại và nói rõ, không để
        // học sinh thấy nghiệm của trường hợp này lọt sang trường hợp
        // kia (vd |2x+1|=0, trường hợp 2x+1<0 cho x=-1/2).
        const condM = String(branch.condition ?? "").match(
          /^(.+?)\s*(>=|<=|>|<)\s*(.+)$/);
        for (const root of sub.roots) {
          const rv = evalNum(root);
          const lv = condM && rv !== null ? evalNum(condM[1]!, rv) : null;
          const rhsV = condM ? evalNum(condM[3]!) : null;
          const okCond = !condM || lv === null || rhsV === null ||
            (condM[2] === ">=" ? lv >= rhsV - 1e-9
              : condM[2] === "<=" ? lv <= rhsV + 1e-9
              : condM[2] === ">" ? lv > rhsV
              : lv < rhsV);
          if (okCond) {
            roots.push(root);
          } else {
            trace.add("abs_case_reject",
              "Loại nghiệm không thỏa điều kiện trường hợp",
              branch.equation, null,
              `Nghiệm x = ${root} không thỏa điều kiện ` +
              `${branch.condition} của trường hợp này nên loại ở ` +
              `trường hợp này` +
              (roots.includes(root)
                ? " (nghiệm này đã được nhận ở trường hợp kia)."
                : "."));
          }
        }
        complete = complete && sub.complete;
      }
      const uniq = dedupe(roots);
      result = { type: uniq.length ? "finite" : "empty", roots: uniq,
                 complete };
    } else {
      return {
        ok: true, status: "unsupported",
        problem: { equation, type: parsed.type, degree: parsed.degree },
        plan_vi: "Dạng bài ngoài phạm vi cấp 2 hiện hỗ trợ.",
        steps: trace.steps,
        solution: { type: "unknown", roots: [], rejected: [] },
        verification: { roots_checked_against_original: false,
                        all_accepted: false },
      };
    }
  } catch (err) {
    return {
      ok: false, status: "error",
      problem: { equation, type: parsed.type, degree: parsed.degree },
      plan_vi: "", steps: trace.steps,
      solution: { type: "unknown", roots: [], rejected: [] },
      verification: { roots_checked_against_original: false,
                      all_accepted: false },
      error: { code: "solve_error",
               message_vi: err instanceof Error ? err.message
                 : String(err) },
    };
  }
  if (hasInfiniteConditionalSet) {
    trace.add("conclude", "Tập nghiệm vô hạn theo điều kiện", null, null,
      "Phương trình rút gọn thành đồng nhất thức trên một miền điều kiện " +
      "(tập nghiệm là khoảng hoặc tập số thực trừ các điểm loại trừ, " +
      "không phải tập nghiệm hữu hạn hay toàn bộ tập số thực).");
    return {
      ok: true,
      status: "unsupported",
      problem: { equation, normalized: parsed.normalized,
                 type: parsed.type, degree: parsed.degree },
      plan_vi,
      steps: trace.steps,
      solution: { type: "unknown", roots: [], rejected: [] },
      verification: {
        roots_checked_against_original: false,
        all_accepted: false,
      },
    };
  }
  // Đối chiếu mọi nghiệm ứng viên với đề gốc.
  let accepted = result.roots;
  const rejected: { root: string; reason_vi: string }[] = [];
  if (result.roots.length > 0) {
    const checked = tool("verify", {
      mode: "roots", equation, roots: result.roots,
    });
    accepted = [];
    for (const r of checked.roots as Json[]) {
      if (r.accepted) accepted.push(r.root);
      else rejected.push({
        root: r.root,
        reason_vi: r.reject_reason_vi ??
          "Không thỏa mãn phương trình gốc.",
      });
    }
    // Ghi rõ thay từng nghiệm: vết phải tự chứa số liệu để model giảng
    // không phải tự sinh số, và chỉ nói "phương trình gốc" — với bài
    // lời văn, nghiệm còn phải đối chiếu điều kiện của đề bài riêng.
    const subs = (checked.roots as Json[]).map((r) =>
      `x = ${r.root}: ${r.accepted
        ? "thỏa mãn phương trình gốc"
        : "không thỏa mãn, loại"}`).join("; ");
    trace.add("verify_roots", "Thay nghiệm vào phương trình gốc",
      equation, null,
      `Thay lần lượt từng nghiệm ứng viên vào phương trình gốc — ${subs}.` +
      (rejected.length
        ? " Nghiệm không thỏa mãn thì loại, không giữ trong tập nghiệm."
        : " Mọi nghiệm tìm được đều thỏa mãn phương trình gốc."),
      [], { accepted, rejected });
  }
  accepted = sortRoots(accepted);
  const type = result.type === "all_real" ? "all_real"
    : accepted.length ? "finite"
    : result.complete ? "empty" : "unknown";
  trace.add("conclude", "Kết luận tập nghiệm", null,
    type === "all_real" ? "S = ℝ"
      : type === "empty" ? "S = ∅"
      : type === "unknown" ? null
      : `S = {${accepted.join("; ")}}`,
    type === "all_real" ? "Phương trình đúng với mọi số thực."
      : type === "empty" ? "Phương trình không có nghiệm thực."
      : type === "unknown"
        ? "Chưa giải trọn được bằng kiến thức cấp 2, không kết luận " +
          "tập nghiệm."
        : `Tập nghiệm gồm ${accepted.length} nghiệm đã đối chiếu.`,
    [], { roots: accepted });
  return {
    ok: true,
    status: result.complete ? "solved_exact" : "solved_partial",
    problem: { equation, normalized: parsed.normalized,
               type: parsed.type, degree: parsed.degree },
    plan_vi,
    steps: trace.steps,
    solution: { type, roots: accepted, rejected },
    verification: {
      roots_checked_against_original: result.roots.length > 0 ||
        (result.complete && type !== "finite"),
      all_accepted: rejected.length === 0,
    },
  };
}

export const SOLVE_EQUATION_TOOL: ToolDefinition = {
  description:
    "Giải trọn một phương trình một ẩn bằng kiến thức cấp 2 và trả vết " +
    "lời giải từng bước đã kiểm chứng: mỗi bước có id, phương trình " +
    "trước/sau, điều kiện và lý do. LLM chỉ diễn giải vết này cho học " +
    "sinh, không tự tính toán hay sinh số mới. Bậc cao chỉ giải chính " +
    "xác dạng đơn giản hoá được; không được thì trạng thái " +
    "solved_partial hoặc unsupported.",
  parameters: {
    type: "object", required: ["equation"],
    properties: { equation: { type: "string" } },
  },
  function: (args: { equation: string }) =>
    solveEquation(args.equation) as unknown as Json,
};

/** Kiểm tra lời giảng của LLM không chứa số lạ ngoài vết lời giải.
 *  Số thứ tự bước và số đếm nhỏ được phép. Trả danh sách số lạ để hệ
 *  thống yêu cầu viết lại thay vì hiển thị lời giảng sai số. */
export function checkExplanation(
  trace: SolutionTrace, explanation: string,
): { ok: boolean; foreign_numbers: string[] } {
  const allowed = new Set<string>();
  const collect = (value: unknown): void => {
    if (typeof value === "number") allowed.add(String(value));
    else if (typeof value === "string") {
      for (const m of value.matchAll(/\d+(?:[.,]\d+)?/g)) {
        allowed.add(m[0].replace(",", "."));
        allowed.add(m[0]);
      }
    } else if (Array.isArray(value)) value.forEach(collect);
    else if (value && typeof value === "object") {
      Object.values(value).forEach(collect);
    }
  };
  collect(trace);
  for (let i = 0; i <= trace.steps.length + 2; i++) {
    allowed.add(String(i));
  }
  const foreign: string[] = [];
  for (const m of explanation.matchAll(/\d+(?:[.,]\d+)?/g)) {
    const token = m[0];
    if (!allowed.has(token) && !allowed.has(token.replace(",", "."))) {
      if (!foreign.includes(token)) foreign.push(token);
    }
  }
  return { ok: foreign.length === 0, foreign_numbers: foreign };
}
