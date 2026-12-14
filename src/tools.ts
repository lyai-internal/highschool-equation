/** 6 tool lõi cho LLM giải phương trình cấp 2.
 *
 * Mọi tool nhận tham số JSON và trả object JSON-serializable. Lỗi trả
 * dạng { ok: false, error: { code, message_vi } } để LLM đọc và tự sửa.
 */
import {
  type Expr, ToolError, containsAbs, containsRadical, denominatorsOf,
  detectVariable, equationToLatex, equationToString, evalNumeric, exprEquals,
  exprToLatex, exprToString, freeVariables, makeAdd, makeMul, neg, num,
  parseEquation, parseExpression, radicandsOf, sub, variable,
} from "./ast.ts";
import { ExactConstant, evalConstant } from "./constant.ts";
import {
  Poly, exprToPoly, exprToRationalFunction, factorOverRationals,
  rationalRootCandidates,
} from "./poly.ts";
import { ONE, Rational, ZERO } from "./rational.ts";

type Json = Record<string, unknown>;

function ok(fields: Json): Json {
  return { ok: true, ...fields };
}

interface DomainCondition {
  kind: string;
  expression: string;
  latex: string;
  text_vi: string;
}

function domainConditions(
  lhs: Expr, rhs: Expr, varName: string,
  rawDenominators: Expr[] = [], rawRadicands: Expr[] = [],
): DomainCondition[] {
  const conds: DomainCondition[] = [];
  const seen = new Set<string>();
  const allDenoms = [
    ...denominatorsOf(lhs, varName),
    ...denominatorsOf(rhs, varName),
    ...rawDenominators,
  ];
  for (const den of allDenoms) {
    const denPoly = exprToPoly(den, varName);
    const factors = denPoly && denPoly.degree() >= 1
      ? factorOverRationals(denPoly).factors
          .filter((f) => f.poly.degree() >= 1)
          .map((f) => f.poly.toExpr(varName))
      : [den];
    for (const factor of factors) {
      const key = `den:${exprToString(factor)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      conds.push({
        kind: "denominator_nonzero",
        expression: exprToString(factor),
        latex: `${exprToLatex(factor)} \\ne 0`,
        text_vi: `Mẫu ${exprToString(factor)} phải khác 0.`,
      });
    }
  }
  const allRads = [
    ...radicandsOf(lhs, varName),
    ...radicandsOf(rhs, varName),
    ...rawRadicands,
  ];
  for (const rad of allRads) {
    const key = `rad:${exprToString(rad)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    conds.push({
      kind: "radicand_nonnegative",
      expression: exprToString(rad),
      latex: `${exprToLatex(rad)} \\ge 0`,
      text_vi: `Biểu thức dưới căn ${exprToString(rad)} phải không âm.`,
    });
  }
  return conds;
}

type EquationType = "polynomial" | "rational" | "radical" | "absolute" | "other";

function classify(lhs: Expr, rhs: Expr, varName: string):
  { type: EquationType; degree: number | null; poly: Poly | null } {
  const diff = sub(lhs, rhs);
  const hasAbs = containsAbs(lhs) || containsAbs(rhs);
  const hasRadical = containsRadical(lhs, varName) ||
    containsRadical(rhs, varName);
  const rationalFn = exprToRationalFunction(diff, varName);
  const isRational = denominatorsOf(lhs, varName).length > 0 ||
    denominatorsOf(rhs, varName).length > 0;
  const poly = exprToPoly(diff, varName);
  let type: EquationType;
  if (hasAbs) type = "absolute";
  else if (hasRadical) type = "radical";
  else if (isRational) type = "rational";
  else if (poly !== null) type = "polynomial";
  else type = "other";
  let degree: number | null = null;
  if (poly !== null && !poly.isZero()) degree = poly.degree();
  else if (rationalFn !== null && !rationalFn.numerator.isZero()) {
    degree = rationalFn.numerator.degree();
  }
  return { type, degree, poly };
}

function rootDict(root: ExactConstant, multiplicity = 1): Json {
  return {
    exact: root.toString(),
    latex: root.toLatex(),
    approx: Math.round(root.toNumber() * 1e10) / 1e10,
    multiplicity,
  };
}

/** Nghiệm thực của a x^2 + b x + c = 0, a khác 0. */
function quadraticRoots(a: Rational, b: Rational, c: Rational):
  { delta: Rational; roots: ExactConstant[] } {
  const delta = b.mul(b).sub(Rational.of(4).mul(a).mul(c));
  if (delta.sign() < 0) return { delta, roots: [] };
  const twoA = Rational.of(2).mul(a);
  if (delta.isZero()) {
    return { delta, roots: [ExactConstant.rational(b.neg().div(twoA))] };
  }
  const sqrtDelta = ExactConstant.sqrtOf(delta);
  const center = ExactConstant.rational(b.neg().div(twoA));
  const offset = sqrtDelta.scale(ONE.div(twoA.abs()));
  const roots = a.sign() > 0
    ? [center.sub(offset), center.add(offset)]
    : [center.sub(offset), center.add(offset)];
  return { delta, roots: roots.sort((x, y) => x.toNumber() - y.toNumber()) };
}

/** Nghiệm thực của x^n = value với value hữu tỉ, nếu viết được gọn. */
function purePowerRoots(n: number, value: Rational): ExactConstant[] | null {
  if (n % 2 === 0 && value.sign() < 0) return [];
  if (value.isZero()) return [ExactConstant.rational(ZERO)];
  if (n === 1) return [ExactConstant.rational(value)];
  if (n === 2) {
    const r = ExactConstant.sqrtOf(value);
    return [r.neg(), r];
  }
  if (n === 3) return [ExactConstant.cbrtOf(value)];
  if (n === 4 && value.sign() > 0) {
    const inner = ExactConstant.sqrtOf(value);
    const innerRat = inner.rationalValue();
    if (innerRat !== null) {
      const r = ExactConstant.sqrtOf(innerRat);
      return [r.neg(), r];
    }
    return null;
  }
  return null;
}

// ------------------------------------------------------------------ 1 parse

export function parse_equation(args: { equation: string }): Json {
  const {
    lhs, rhs, variable: varName, notes, rawDenominators, rawRadicands,
  } = parseEquation(args.equation);
  const { type, degree, poly } = classify(lhs, rhs, varName);
  let dispLhs = lhs;
  let dispRhs = rhs;
  if (type === "polynomial") {
    const lp = exprToPoly(lhs, varName);
    const rp = exprToPoly(rhs, varName);
    if (lp && rp) {
      dispLhs = lp.toExpr(varName);
      dispRhs = rp.toExpr(varName);
    }
  }
  return ok({
    input_raw: args.equation,
    variable: varName,
    normalized: equationToString(dispLhs, dispRhs),
    normalized_latex: equationToLatex(dispLhs, dispRhs),
    difference: type === "polynomial" && poly !== null
      ? `${exprToString(poly.toExpr(varName))} = 0` : null,
    type,
    degree,
    coefficients: type === "polynomial" && poly !== null && !poly.isZero()
      ? poly.descending().map((c) => c.toString()) : null,
    domain_conditions: domainConditions(
      lhs, rhs, varName, rawDenominators, rawRadicands),
    notes,
  });
}

// -------------------------------------------------------------- 2 transform

function polyOrError(expr: Expr, varName: string, what: string): Poly {
  const poly = exprToPoly(expr, varName);
  if (poly === null) {
    throw new ToolError("not_polynomial", `${what} không phải đa thức theo ẩn.`);
  }
  return poly;
}

/** Tìm Q sao cho poly = Q(subExpr) bằng hệ tuyến tính hệ số hữu tỉ. */
function substitutePoly(poly: Poly, subPoly: Poly): Poly {
  const degP = poly.degree();
  const degS = subPoly.degree();
  if (degS < 1 || degP % degS !== 0) {
    throw new ToolError("substitution_not_applicable",
                        "Không đặt ẩn phụ này được cho phương trình.");
  }
  const n = degP / degS;
  // ẩn c0..cn, phương trình hệ số của sum ci * sub^i - poly = 0
  const powers: Poly[] = [Poly.constant(ONE)];
  for (let i = 1; i <= n; i++) powers.push(powers[i - 1]!.mul(subPoly));
  const rows: Rational[][] = [];
  for (let k = 0; k <= degP; k++) {
    rows.push([...powers.map((p) => p.coeff(k)), poly.coeff(k)]);
  }
  const solution = solveLinearSystem(rows, n + 1);
  if (solution === null) {
    throw new ToolError("substitution_not_applicable",
                        "Phương trình không biểu diễn được qua ẩn phụ này.");
  }
  return new Poly(solution);
}

function solveLinearSystem(rows: Rational[][], unknowns: number): Rational[] | null {
  const matrix = rows.map((r) => [...r]);
  const pivotCols: number[] = [];
  let row = 0;
  for (let col = 0; col < unknowns && row < matrix.length; col++) {
    const pivot = matrix.findIndex((r, i) => i >= row && !r[col]!.isZero());
    if (pivot === -1) continue;
    [matrix[row], matrix[pivot]] = [matrix[pivot]!, matrix[row]!];
    const pivotValue = matrix[row]![col]!;
    matrix[row] = matrix[row]!.map((v) => v.div(pivotValue));
    for (let i = 0; i < matrix.length; i++) {
      if (i !== row && !matrix[i]![col]!.isZero()) {
        const factor = matrix[i]![col]!;
        matrix[i] = matrix[i]!.map((v, j) => v.sub(factor.mul(matrix[row]![j]!)));
      }
    }
    pivotCols.push(col);
    row++;
  }
  for (const r of matrix) {
    if (r.slice(0, unknowns).every((v) => v.isZero()) &&
        !r[unknowns]!.isZero()) {
      return null;
    }
  }
  if (pivotCols.length < unknowns) return null;
  const solution = Array.from({ length: unknowns }, () => ZERO);
  pivotCols.forEach((col, i) => {
    solution[col] = matrix[i]![unknowns]!;
  });
  return solution;
}

export function transform_equation(args: {
  equation: string;
  operation: string;
  params?: Record<string, string>;
}): Json {
  const params = args.params ?? {};
  const {
    lhs, rhs, variable: varName, rawDenominators, rawRadicands,
  } = parseEquation(args.equation);
  const beforeLatex = equationToLatex(lhs, rhs);
  const diff = sub(lhs, rhs);
  let newLhs: Expr;
  let newRhs: Expr = num(ZERO);
  let equivalence = "equivalent";
  let conditions: DomainCondition[] = [];
  let explanation = "";

  switch (args.operation) {
    case "expand": {
      const lp = exprToPoly(lhs, varName);
      const rp = exprToPoly(rhs, varName);
      newLhs = lp ? lp.toExpr(varName) : lhs;
      newRhs = rp ? rp.toExpr(varName) : rhs;
      explanation = "Khai triển hai vế.";
      break;
    }
    case "move_all_left": {
      const poly = polyOrError(diff, varName, "Hiệu hai vế");
      newLhs = poly.toExpr(varName);
      explanation = "Chuyển mọi hạng tử sang vế trái và thu gọn.";
      break;
    }
    case "collect": {
      const lp = exprToPoly(lhs, varName);
      const rp = exprToPoly(rhs, varName);
      newLhs = lp ? lp.toExpr(varName) : lhs;
      newRhs = rp ? rp.toExpr(varName) : rhs;
      explanation = "Thu gọn các hạng tử đồng dạng.";
      break;
    }
    case "divide_common": {
      const poly = polyOrError(diff, varName, "Hiệu hai vế");
      const content = poly.content();
      if (content.isZero() || content.equals(ONE)) {
        throw new ToolError("no_common_factor",
                            "Không có hệ số chung khác 1 để chia.");
      }
      newLhs = poly.scale(ONE.div(content)).toExpr(varName);
      explanation = `Chia hai vế cho hệ số chung ${content.toString()}.`;
      break;
    }
    case "factor_common": {
      const poly = polyOrError(diff, varName, "Hiệu hai vế");
      newLhs = factoredExpr(poly, varName);
      explanation = "Đặt nhân tử chung và phân tích thành nhân tử.";
      break;
    }
    case "complete_square": {
      const poly = polyOrError(diff, varName, "Hiệu hai vế");
      if (poly.degree() !== 2) {
        throw new ToolError("not_quadratic",
                            "Hoàn thành bình phương chỉ áp dụng cho bậc 2.");
      }
      const [a, b, c] = poly.descending() as [Rational, Rational, Rational];
      const shift = b.div(Rational.of(2).mul(a));
      const inner = makeAdd([variable(varName), num(shift)]);
      newLhs = makeMul([num(a), { kind: "pow", base: inner, exp: Rational.of(2) }]);
      newRhs = num(b.mul(b).div(Rational.of(4).mul(a)).sub(c));
      explanation = "Hoàn thành bình phương vế trái.";
      break;
    }
    case "substitute": {
      const subText = params.expression;
      const newName = params.new_variable ?? "t";
      if (!subText || (newName !== "x" && newName !== "t") ||
          newName === varName) {
        throw new ToolError("bad_params",
                            "Cần params.expression và new_variable khác ẩn gốc.");
      }
      const subExpr = parseExpression(subText, varName);
      const subPoly = polyOrError(subExpr, varName, "Biểu thức ẩn phụ");
      const poly = polyOrError(diff, varName, "Hiệu hai vế");
      const q = substitutePoly(poly, subPoly);
      newLhs = q.toExpr(newName);
      if (subPoly.degree() === 2) {
        const [a2, b2, c2] = subPoly.descending() as
          [Rational, Rational, Rational];
        const extremum = c2.sub(b2.mul(b2).div(Rational.of(4).mul(a2)));
        if (a2.sign() > 0) {
          conditions = [{
            kind: "substitution_range",
            expression: `${newName} >= ${extremum.toString()}`,
            latex: `${newName} \\ge ${extremum.toLatex()}`,
            text_vi: `Ẩn phụ ${newName} = ${subText} luôn >= ${extremum.toString()}.`,
          }];
        } else if (a2.sign() < 0) {
          conditions = [{
            kind: "substitution_range",
            expression: `${newName} <= ${extremum.toString()}`,
            latex: `${newName} \\le ${extremum.toLatex()}`,
            text_vi: `Ẩn phụ ${newName} = ${subText} luôn <= ${extremum.toString()}.`,
          }];
        }
      }
      return ok({
        operation: args.operation,
        before_latex: beforeLatex,
        after: `${exprToString(newLhs)} = 0`,
        after_latex: equationToLatex(newLhs, num(ZERO)),
        variable: newName,
        substitution: {
          new_variable: newName,
          expression: subText,
          expression_latex: exprToLatex(subExpr),
        },
        equivalence,
        conditions_added: conditions,
        explanation_vi: `Đặt ${newName} = ${subText}.`,
      });
    }
    case "clear_denominator": {
      const denoms = [...denominatorsOf(lhs, varName),
                      ...denominatorsOf(rhs, varName)];
      if (denoms.length === 0) {
        throw new ToolError("no_denominator",
                            "Phương trình không có mẫu chứa ẩn.");
      }
      const termDens: Poly[] = [];
      let allRationalTerms = true;
      const collectTermDens = (side: Expr): void => {
        const parts = side.kind === "add" ? side.terms : [side];
        for (const p of parts) {
          const rf = exprToRationalFunction(p, varName);
          if (rf === null) {
            allRationalTerms = false;
            return;
          }
          if (rf.denominator.degree() >= 1) {
            termDens.push(rf.denominator.primitiveInteger().poly);
          }
        }
      };
      collectTermDens(lhs);
      collectTermDens(rhs);
      let lcm: Expr;
      if (allRationalTerms && termDens.length > 0) {
        let lcmPoly = termDens[0]!;
        for (const d of termDens.slice(1)) {
          lcmPoly = polyLcm(lcmPoly, d);
        }
        lcm = lcmPoly.toExpr(varName);
      } else {
        const unique: Expr[] = [];
        for (const d of denoms) {
          if (!unique.some((u) => exprEquals(u, d))) unique.push(d);
        }
        lcm = unique.length === 1 ? unique[0]! : makeMul(unique);
      }
      const expandSide = (side: Expr): Expr => {
        const product = makeMul([side, lcm]);
        const rf = exprToRationalFunction(product, varName);
        if (rf !== null && rf.denominator.degree() <= 0) {
          return rf.numerator.scale(ONE.div(rf.denominator.coeff(0)))
            .toExpr(varName);
        }
        if (rf !== null && rf.denominator.degree() > 0) {
          // Sau khi nhân mẫu chung, tử phải chia hết cho mẫu còn lại;
          // rút gọn tại đây là an toàn vì điều kiện mẫu đã giữ riêng.
          const { quotient, remainder } =
            rf.numerator.divmod(rf.denominator);
          if (remainder.isZero()) return quotient.toExpr(varName);
        }
        const poly = exprToPoly(product, varName);
        return poly ? poly.toExpr(varName) : product;
      };
      newLhs = expandSide(lhs);
      newRhs = expandSide(rhs);
      conditions = domainConditions(
        lhs, rhs, varName, rawDenominators, rawRadicands);
      equivalence = "equivalent_under_conditions";
      explanation = "Khử mẫu, giữ điều kiện mẫu khác 0.";
      break;
    }
    case "square_both_sides": {
      const square = (side: Expr): Expr => {
        const squared: Expr = { kind: "pow", base: side, exp: Rational.of(2) };
        const poly = exprToPoly(squared, varName);
        if (poly) return poly.toExpr(varName);
        // sqrt(A)^2 = A
        if (side.kind === "pow" && side.exp.equals(new Rational(1n, 2n))) {
          const inner = exprToPoly(side.base, varName);
          return inner ? inner.toExpr(varName) : side.base;
        }
        // (c * sqrt(A))^2 = c^2 * A
        if (side.kind === "mul") {
          const prod = makeMul(side.factors.map((f) => square(f)));
          const prodPoly = exprToPoly(prod, varName);
          return prodPoly ? prodPoly.toExpr(varName) : prod;
        }
        return squared;
      };
      const isNegativeSqrt = (e: Expr): boolean =>
        e.kind === "mul" && e.factors.length === 2 &&
        e.factors[0]!.kind === "num" && e.factors[0]!.value.sign() < 0 &&
        e.factors[1]!.kind === "pow" &&
        e.factors[1]!.exp.equals(new Rational(1n, 2n));
      newLhs = square(lhs);
      newRhs = square(rhs);
      for (const [side, other] of [[lhs, rhs], [rhs, lhs]] as const) {
        if (containsRadical(side, varName)) {
          if (isNegativeSqrt(side)) {
            conditions.push({
              kind: "sign_condition",
              expression: `${exprToString(other)} <= 0`,
              latex: `${exprToLatex(other)} \\le 0`,
              text_vi: "Vế còn lại phải không dương do vế chứa căn mang dấu âm; " +
                       "nghiệm phải đối chiếu điều kiện này.",
            });
          } else {
            conditions.push({
              kind: "sign_condition",
              expression: `${exprToString(other)} >= 0`,
              latex: `${exprToLatex(other)} \\ge 0`,
              text_vi: "Vế không chứa căn phải không âm, nghiệm phải đối " +
                       "chiếu điều kiện này.",
            });
          }
        }
      }
      equivalence = "implication";
      explanation = "Bình phương hai vế; nghiệm tìm được phải đối chiếu " +
                    "điều kiện để loại nghiệm ngoại lai.";
      break;
    }
    case "cube_both_sides": {
      const cube = (side: Expr): Expr => {
        const cubed: Expr = { kind: "pow", base: side, exp: Rational.of(3) };
        const poly = exprToPoly(cubed, varName);
        if (poly) return poly.toExpr(varName);
        if (side.kind === "pow" && side.exp.equals(new Rational(1n, 3n))) {
          const inner = exprToPoly(side.base, varName);
          return inner ? inner.toExpr(varName) : side.base;
        }
        if (side.kind === "mul") {
          const prod = makeMul(side.factors.map((f) => cube(f)));
          const prodPoly = exprToPoly(prod, varName);
          return prodPoly ? prodPoly.toExpr(varName) : prod;
        }
        return cubed;
      };
      newLhs = cube(lhs);
      newRhs = cube(rhs);
      equivalence = "equivalent";
      explanation = "Lập phương hai vế (phép biến đổi tương đương trên tập số thực).";
      break;
    }
    case "abs_cases": {
      const absTerms: Expr[] = [];
      const collectAbs = (e: Expr): void => {
        if (e.kind === "abs") absTerms.push(e);
        else if (e.kind === "add") e.terms.forEach(collectAbs);
        else if (e.kind === "mul") e.factors.forEach(collectAbs);
        else if (e.kind === "pow") collectAbs(e.base);
      };
      collectAbs(diff);
      if (absTerms.length !== 1) {
        throw new ToolError("abs_cases_unsupported",
                            "Chỉ hỗ trợ đúng một biểu thức trị tuyệt đối.");
      }
      const absTerm = absTerms[0]!;
      const inner = absTerm.kind === "abs" ? absTerm.arg : absTerm;
      const replaceAbs = (e: Expr, replacement: Expr): Expr => {
        switch (e.kind) {
          case "abs": return replacement;
          case "add": return makeAdd(e.terms.map((t) => replaceAbs(t, replacement)));
          case "mul": return makeMul(e.factors.map((f) => replaceAbs(f, replacement)));
          case "pow": return { kind: "pow", base: replaceAbs(e.base, replacement), exp: e.exp };
          default: return e;
        }
      };
      const cases = [1, -1].map((sign) => {
        const caseExpr = replaceAbs(diff, sign === 1 ? inner : neg(inner));
        const casePoly = exprToPoly(caseExpr, varName);
        const rendered = casePoly ? casePoly.toExpr(varName) : caseExpr;
        return {
          equation: `${exprToString(rendered)} = 0`,
          equation_latex: equationToLatex(rendered, num(ZERO)),
          condition: `${exprToString(inner)} ${sign === 1 ? ">=" : "<"} 0`,
          condition_latex: `${exprToLatex(inner)} ${sign === 1 ? "\\ge" : "<"} 0`,
          label_vi: sign === 1
            ? "trường hợp biểu thức trong dấu trị tuyệt đối không âm"
            : "trường hợp biểu thức trong dấu trị tuyệt đối âm",
        };
      });
      return ok({
        operation: args.operation,
        before_latex: beforeLatex,
        cases,
        equivalence: "case_split",
        conditions_added: [],
        explanation_vi: "Chia hai trường hợp theo dấu của biểu thức " +
                        "trong dấu trị tuyệt đối.",
      });
    }
    case "add_both_sides":
    case "multiply_both_sides": {
      const exprText = params.expression;
      if (!exprText) {
        throw new ToolError("bad_params", "Cần params.expression.");
      }
      const e = parseExpression(exprText, varName);
      if (args.operation === "add_both_sides") {
        newLhs = makeAdd([lhs, e]);
        newRhs = makeAdd([rhs, e]);
        explanation = `Cộng ${exprText} vào hai vế.`;
      } else {
        const constValue = evalConstant(e)?.rationalValue() ?? null;
        if (constValue !== null && constValue.isZero()) {
          throw new ToolError("multiply_by_zero", "Không nhân hai vế với 0.");
        }
        newLhs = makeMul([lhs, e]);
        newRhs = makeMul([rhs, e]);
        if (freeVariables(e).has(varName)) {
          equivalence = "implication";
          conditions = [{
            kind: "multiplier_nonzero",
            expression: `${exprToString(e)} != 0`,
            latex: `${exprToLatex(e)} \\ne 0`,
            text_vi: "Nhân hai vế với biểu thức chứa ẩn có thể sinh " +
                     "nghiệm ngoại lai.",
          }];
        }
        explanation = `Nhân hai vế với ${exprText}.`;
      }
      const lp = exprToPoly(newLhs, varName);
      const rp = exprToPoly(newRhs, varName);
      if (lp) newLhs = lp.toExpr(varName);
      if (rp) newRhs = rp.toExpr(varName);
      break;
    }
    default:
      throw new ToolError("unknown_operation",
                          `Thao tác chưa hỗ trợ: ${args.operation}`);
  }

  return ok({
    operation: args.operation,
    before_latex: beforeLatex,
    after: equationToString(newLhs, newRhs),
    after_latex: equationToLatex(newLhs, newRhs),
    variable: varName,
    equivalence,
    conditions_added: conditions,
    explanation_vi: explanation,
  });
}

function polyGcd(a: Poly, b: Poly): Poly {
  let x = a;
  let y = b;
  while (!y.isZero()) {
    const { remainder } = x.divmod(y);
    x = y;
    y = remainder;
  }
  return x.isZero() ? Poly.constant(ONE) : x.primitiveInteger().poly;
}

function polyLcm(a: Poly, b: Poly): Poly {
  if (a.isZero() || b.isZero()) return Poly.zero();
  const g = polyGcd(a, b);
  return a.divmod(g).quotient.mul(b).primitiveInteger().poly;
}

function factoredExpr(poly: Poly, varName: string): Expr {
  const { content, factors } = factorOverRationals(poly);
  const parts: Expr[] = [];
  if (!content.equals(ONE)) parts.push(num(content));
  for (const f of factors) {
    const factorExpr = f.poly.toExpr(varName);
    parts.push(f.multiplicity === 1 ? factorExpr
      : { kind: "pow", base: factorExpr, exp: Rational.of(f.multiplicity) });
  }
  return parts.length === 0 ? num(ZERO) : makeMul(parts);
}

// ----------------------------------------------------------------- 3 factor

export function factor_polynomial(args: {
  expression: string;
  hint_level?: string;
}): Json {
  const hint = args.hint_level ?? "full";
  if (!["candidates", "one_factor", "full"].includes(hint)) {
    throw new ToolError("bad_hint_level",
                        "hint_level phải là candidates, one_factor hoặc full.");
  }
  let poly: Poly;
  let varName: string;
  if (args.expression.includes("=")) {
    const parsed = parseEquation(args.expression);
    varName = parsed.variable;
    poly = polyOrError(sub(parsed.lhs, parsed.rhs), varName, "Hiệu hai vế");
  } else {
    varName = detectVariable(args.expression);
    poly = polyOrError(parseExpression(args.expression, varName), varName,
                       "Biểu thức");
  }
  const degree = Math.max(poly.degree(), 0);
  const candidates = rationalRootCandidates(poly);
  const base: Json = {
    variable: varName,
    degree,
    expression: exprToString(poly.toExpr(varName)),
    expression_latex: exprToLatex(poly.toExpr(varName)),
    rational_root_candidates: candidates.map((c) => c.toString()),
  };
  if (hint === "candidates") {
    return ok({
      ...base, hint_level: hint,
      note_vi: "Ứng viên nghiệm hữu tỉ dạng p/q, p là ước của hệ số tự " +
               "do, q là ước của hệ số đầu.",
    });
  }
  const { content, factors, remainderDegree } = factorOverRationals(poly);
  const factorDicts = factors.map((f) => ({
    factor: exprToString(f.poly.toExpr(varName)),
    factor_latex: exprToLatex(f.poly.toExpr(varName)),
    degree: f.poly.degree(),
    multiplicity: f.multiplicity,
  }));
  const factorable = factors.length > 1 ||
    (factors.length === 1 && factors[0]!.poly.degree() < degree) ||
    !content.equals(ONE);
  const rationalRoots: Json[] = [];
  for (const f of factors) {
    if (f.poly.degree() === 1) {
      const root = f.poly.coeff(0).neg().div(f.poly.coeff(1));
      rationalRoots.push(rootDict(ExactConstant.rational(root),
                                  f.multiplicity));
    }
  }
  const methods: string[] = [];
  if (!content.equals(ONE) && !content.equals(Rational.of(-1))) {
    methods.push("common_factor");
  }
  if (factors.some((f) => f.poly.degree() === 1)) {
    methods.push("rational_root");
  }
  if (degree >= 3 && factorable) methods.push("factor_into_lower_degree");

  if (hint === "one_factor") {
    if (!factorable) {
      return ok({
        ...base, hint_level: hint, factorable_over_rationals: false,
        factor: null,
        note_vi: "Không phân tích được thành nhân tử bậc thấp hơn trên " +
                 "số hữu tỉ.",
      });
    }
    const first = factorDicts[0]!;
    const firstPoly = factors[0]!.poly;
    let quotient = poly;
    for (let i = 0; i < factors[0]!.multiplicity; i++) {
      quotient = quotient.divmod(firstPoly).quotient;
    }
    return ok({
      ...base, hint_level: hint, factorable_over_rationals: true,
      factor: first,
      quotient: exprToString(quotient.toExpr(varName)),
      quotient_latex: exprToLatex(quotient.toExpr(varName)),
      methods,
    });
  }
  return ok({
    ...base,
    hint_level: hint,
    factorable_over_rationals: factorable,
    content: content.toString(),
    factors: factorDicts,
    factored_latex: exprToLatex(factoredExpr(poly, varName)),
    rational_roots: rationalRoots,
    remainder_degree: remainderDegree,
    methods,
    note_vi: factorable ? ""
      : "Không phân tích được thành nhân tử bậc thấp hơn trên số hữu tỉ; " +
        "cân nhắc Δ, đặt ẩn phụ, hoặc báo giải một phần.",
  });
}

// ----------------------------------------------------------- 4 solve low deg

export function solve_low_degree(args: {
  equation?: string;
  coefficients?: string[];
}): Json {
  let coeffs: [Rational, Rational, Rational];
  let varName = "x";
  if (args.coefficients !== undefined) {
    if (![2, 3].includes(args.coefficients.length)) {
      throw new ToolError("bad_coefficients",
                          "coefficients cần 2 số (bậc 1) hoặc 3 số (bậc 2).");
    }
    const parsed = args.coefficients.map((c) => {
      const value = evalConstant(parseExpression(c))?.rationalValue();
      if (value === null || value === undefined) {
        throw new ToolError("bad_coefficients",
                            `Hệ số không phải số hữu tỉ: ${c}`);
      }
      return value;
    });
    coeffs = parsed.length === 2
      ? [ZERO, parsed[0]!, parsed[1]!]
      : [parsed[0]!, parsed[1]!, parsed[2]!];
  } else if (args.equation !== undefined) {
    const parsed = parseEquation(args.equation);
    varName = parsed.variable;
    const poly = polyOrError(sub(parsed.lhs, parsed.rhs), varName,
                             "Hiệu hai vế");
    if (poly.degree() > 2) {
      // dạng luỹ thừa thuần a*x^n + c = 0 vẫn là kiến thức cấp 2
      const terms = poly.coeffs
        .map((c, i) => [i, c] as const)
        .filter(([, c]) => !c.isZero());
      if (terms.every(([i]) => i === poly.degree() || i === 0)) {
        const n = poly.degree();
        const value = poly.coeff(0).neg().div(poly.leading());
        const roots = purePowerRoots(n, value);
        if (roots !== null) {
          return ok({
            variable: varName, degree: n,
            solution_type: roots.length === 0 ? "empty" : "finite",
            roots: roots.map((r) =>
              rootDict(r, value.isZero() ? n : 1)),
            delta: null,
            explanation_vi: "Phương trình luỹ thừa thuần, lấy căn bậc " +
                            "tương ứng hai vế.",
          });
        }
      }
      throw new ToolError("degree_too_high",
                          "solve_low_degree chỉ giải bậc 1, bậc 2 và dạng " +
                          "luỹ thừa thuần; bậc cao hơn hãy phân tích nhân " +
                          "tử hoặc đặt ẩn phụ trước.");
    }
    const desc = poly.descending();
    while (desc.length < 3) desc.unshift(ZERO);
    coeffs = [desc[0]!, desc[1]!, desc[2]!];
  } else {
    throw new ToolError("bad_params", "Cần equation hoặc coefficients.");
  }

  const [a, b, c] = coeffs;
  if (a.isZero() && b.isZero()) {
    const stype = c.isZero() ? "all_real" : "empty";
    return ok({
      variable: varName, degree: 0, solution_type: stype, roots: [],
      delta: null,
      explanation_vi: `Phương trình thu gọn thành ${c.toString()} = 0 nên ` +
        (stype === "all_real" ? "mọi số thực đều là nghiệm." : "vô nghiệm."),
    });
  }
  if (a.isZero()) {
    const root = c.neg().div(b);
    return ok({
      variable: varName, degree: 1, solution_type: "finite",
      roots: [rootDict(ExactConstant.rational(root))], delta: null,
      explanation_vi: `Chuyển vế: ${b.toString()}${varName} = ` +
        `${c.neg().toString()}, chia hai vế cho ${b.toString()} được ` +
        `${varName} = ${root.toString()}.`,
    });
  }
  const { delta, roots } = quadraticRoots(a, b, c);
  const deltaPrime = b.den === 1n && b.num % 2n === 0n
    ? (() => {
        const bp = b.div(Rational.of(2));
        return bp.mul(bp).sub(a.mul(c));
      })()
    : null;
  const result: Json = {
    variable: varName, degree: 2,
    coefficients: coeffs.map((v) => v.toString()),
    delta: delta.toString(),
    delta_latex: delta.toLatex(),
    delta_prime: deltaPrime?.toString() ?? null,
    vieta: { sum: b.neg().div(a).toString(),
             product: c.div(a).toString() },
  };
  const deltaText =
    `a = ${a.toString()}, b = ${b.toString()}, c = ${c.toString()}; ` +
    `Δ = b^2 - 4ac = (${b.toString()})^2 - 4·(${a.toString()})·` +
    `(${c.toString()}) = ${delta.toString()}.`;
  if (delta.sign() < 0) {
    return ok({ ...result, solution_type: "empty", roots: [],
                explanation_vi: `${deltaText} Δ < 0 nên phương trình ` +
                  "vô nghiệm thực." });
  }
  if (delta.isZero()) {
    return ok({ ...result, solution_type: "finite",
                roots: [rootDict(roots[0]!, 2)],
                explanation_vi: `${deltaText} Δ = 0 nên phương trình có ` +
                  `nghiệm kép ${varName} = -b/(2a) = ${roots[0]!.toString()}.` });
  }
  return ok({
    ...result, solution_type: "finite",
    roots: roots.map((r) => rootDict(r)),
    explanation_vi: `${deltaText} Δ > 0 nên phương trình có hai nghiệm ` +
      `phân biệt ${varName} = (-b ± √Δ)/(2a), tức ` +
      roots.map((r) => `${varName} = ${r.toString()}`).join(" và ") + ".",
  });
}

// ----------------------------------------------------------------- 5 verify

/** Tập nghiệm thực của đa thức bậc <= 4 dạng đơn giản hoá được,
 *  hoặc null nếu ngoài phạm vi. Dùng nội bộ cho verify. */
function polynomialRoots(poly: Poly): ExactConstant[] | null {
  if (poly.isZero()) return null;
  if (poly.degree() === 0) return [];
  if (poly.degree() <= 2) {
    const desc = poly.descending();
    while (desc.length < 3) desc.unshift(ZERO);
    if (desc[0]!.isZero()) {
      return [ExactConstant.rational(desc[2]!.neg().div(desc[1]!))];
    }
    return quadraticRoots(desc[0]!, desc[1]!, desc[2]!).roots;
  }
  // trùng phương
  if (poly.coeffs.every((c, i) => i % 2 === 0 || c.isZero())) {
    const q = new Poly(poly.coeffs.filter((_, i) => i % 2 === 0));
    const tRoots = polynomialRoots(q);
    if (tRoots === null) return null;
    const roots: ExactConstant[] = [];
    for (const t of tRoots) {
      const value = t.rationalValue();
      if (value === null) return null;
      const pair = purePowerRoots(2, value);
      if (pair === null) return null;
      roots.push(...pair);
    }
    return dedupeRoots(roots);
  }
  const { factors, remainderDegree } = factorOverRationals(poly);
  if (remainderDegree >= 3) {
    // thừa số còn lại chỉ chấp nhận luỹ thừa thuần
    const rest = factors[factors.length - 1]!.poly;
    const terms = rest.coeffs.map((c, i) => [i, c] as const)
      .filter(([, c]) => !c.isZero());
    if (!terms.every(([i]) => i === rest.degree() || i === 0)) return null;
    const value = rest.coeff(0).neg().div(rest.leading());
    const restRoots = purePowerRoots(rest.degree(), value);
    if (restRoots === null) return null;
    const roots = [...restRoots];
    for (const f of factors.slice(0, -1)) {
      const fr = polynomialRoots(f.poly);
      if (fr === null) return null;
      roots.push(...fr);
    }
    return dedupeRoots(roots);
  }
  const roots: ExactConstant[] = [];
  for (const f of factors) {
    const fr = polynomialRoots(f.poly);
    if (fr === null) return null;
    roots.push(...fr);
  }
  return dedupeRoots(roots);
}

function dedupeRoots(roots: ExactConstant[]): ExactConstant[] {
  const out: ExactConstant[] = [];
  for (const r of roots) {
    if (!out.some((u) => u.equals(r))) out.push(r);
  }
  return out.sort((a, b) => a.toNumber() - b.toNumber());
}

export function verify(args: {
  mode: string;
  equation?: string;
  equation_b?: string;
  expression?: string;
  claimed_factorization?: string;
  roots?: string[];
}): Json {
  switch (args.mode) {
    case "domain": {
      if (!args.equation) {
        throw new ToolError("bad_params", "Chế độ domain cần tham số equation.");
      }
      const {
        lhs, rhs, variable: varName, rawDenominators, rawRadicands,
      } = parseEquation(args.equation);
      const { type, degree } = classify(lhs, rhs, varName);
      return ok({
        mode: args.mode, type, degree,
        domain_conditions: domainConditions(
          lhs, rhs, varName, rawDenominators, rawRadicands),
      });
    }
    case "step": {
      if (!args.equation || !args.equation_b) {
        throw new ToolError("bad_params",
                            "Chế độ step cần tham số equation và equation_b.");
      }
      const first = parseEquation(args.equation);
      const second = parseEquation(args.equation_b);
      if (first.variable !== second.variable) {
        throw new ToolError("variable_mismatch", "Hai phương trình khác ẩn.");
      }
      const varName = first.variable;
      const d1 = exprToPoly(sub(first.lhs, first.rhs), varName);
      const d2 = exprToPoly(sub(second.lhs, second.rhs), varName);
      if (d1 === null || d2 === null) {
        return ok({ mode: args.mode, equivalent: null,
                    reason_vi: "Chưa kết luận được bằng kiểm tra này." });
      }
      if (d1.isZero() && d2.isZero()) {
        return ok({ mode: args.mode, equivalent: true,
                    reason_vi: "Cả hai đều là đồng nhất thức." });
      }
      if (d1.isZero() || d2.isZero()) {
        return ok({ mode: args.mode, equivalent: false,
                    reason_vi: "Một bên là đồng nhất thức, bên kia không." });
      }
      // tương đương nếu hiệu tỉ lệ hằng số khác 0
      if (d1.degree() === d2.degree()) {
        const ratio = d1.leading().div(d2.leading());
        if (d1.equals(d2.scale(ratio))) {
          return ok({
            mode: args.mode, equivalent: true,
            reason_vi: `Hiệu hai vế tỉ lệ với hằng số ${ratio.toString()} ` +
                       "khác 0 nên hai phương trình tương đương.",
          });
        }
      }
      const s1 = polynomialRoots(d1);
      const s2 = polynomialRoots(d2);
      if (s1 === null || s2 === null) {
        return ok({ mode: args.mode, equivalent: null,
                    reason_vi: "Chưa kết luận được bằng kiểm tra này." });
      }
      const same = s1.length === s2.length &&
        s1.every((r) => s2.some((u) => u.equals(r)));
      return ok({
        mode: args.mode, equivalent: same,
        reason_vi: "Tập nghiệm thực của hai phương trình " +
                   (same ? "trùng nhau." : "khác nhau."),
      });
    }
    case "factorization": {
      if (!args.expression || !args.claimed_factorization) {
        throw new ToolError(
          "bad_params",
          "Chế độ factorization cần expression và claimed_factorization.");
      }
      const varName = detectVariable(args.expression);
      const expr = polyOrError(parseExpression(args.expression, varName),
                               varName, "Biểu thức");
      const claimed = polyOrError(
        parseExpression(args.claimed_factorization, varName), varName,
        "Dạng phân tích");
      const difference = expr.sub(claimed);
      return ok({
        mode: args.mode,
        correct: difference.isZero(),
        difference: exprToString(difference.toExpr(varName)),
        reason_vi: difference.isZero()
          ? "Khai triển dạng phân tích khớp biểu thức gốc."
          : "Khai triển dạng phân tích không khớp biểu thức gốc.",
      });
    }
    case "roots": {
      if (!args.equation) {
        throw new ToolError("bad_params", "Chế độ roots cần tham số equation.");
      }
      const {
        lhs, rhs, variable: varName, rawDenominators, rawRadicands,
      } = parseEquation(args.equation);
      const conds = domainConditions(
        lhs, rhs, varName, rawDenominators, rawRadicands);
      const diffPoly = exprToPoly(sub(lhs, rhs), varName);
      const checked = (args.roots ?? []).map((rootText) => {
        const rootExpr = parseExpression(rootText, varName);
        if (freeVariables(rootExpr).has(varName)) {
          throw new ToolError("root_has_variable",
                              `Nghiệm ứng viên chứa ẩn: ${rootText}`);
        }
        const root = evalConstant(rootExpr);
        const approx = root?.toNumber() ??
          evalNumeric(rootExpr, varName, 0);
        const entry: Json = {
          root: root?.toString() ?? rootText,
          root_latex: root?.toLatex() ?? exprToLatex(rootExpr),
        };
        let reject: string | null = null;
        for (const cond of conds) {
          const condExpr = parseExpression(cond.expression, varName);
          const value = evalNumeric(condExpr, varName, approx);
          if (Number.isNaN(value)) {
            reject = "Không xác định theo điều kiện xác định.";
          } else if (cond.kind === "denominator_nonzero" &&
              Math.abs(value) < 1e-12) {
            reject = "Làm mẫu bằng 0, vi phạm điều kiện xác định.";
          } else if (cond.kind === "radicand_nonnegative" && value < -1e-12) {
            reject = "Làm biểu thức dưới căn âm.";
          }
        }
        if (reject !== null) {
          entry.accepted = false;
          entry.reject_reason_vi = reject;
          entry.substitution = null;
          return entry;
        }
        let accepted: boolean;
        let substitution: string;
        let method: string;
        if (diffPoly !== null && root !== null) {
          // thay chính xác bằng số học căn thức
          let value = ExactConstant.rational(ZERO);
          for (let i = diffPoly.degree(); i >= 0; i--) {
            value = value.mul(root)
              .add(ExactConstant.rational(diffPoly.coeff(i)));
          }
          accepted = value.isZero();
          substitution = value.toString();
          method = "exact";
        } else {
          const value = evalNumeric(lhs, varName, approx) -
            evalNumeric(rhs, varName, approx);
          accepted = Math.abs(value) < 1e-9;
          substitution = `${Math.round(value * 1e12) / 1e12}`;
          method = "numeric";
        }
        entry.accepted = accepted;
        entry.reject_reason_vi = accepted ? null
          : "Thay vào phương trình gốc không thỏa mãn, là nghiệm ngoại lai.";
        entry.substitution = substitution;
        entry.method = method;
        return entry;
      });
      return ok({
        mode: args.mode,
        domain_conditions: conds,
        roots: checked,
        all_accepted: checked.every((c) => c.accepted === true),
      });
    }
    default:
      throw new ToolError("unknown_mode",
                          `Chế độ verify chưa hỗ trợ: ${args.mode}`);
  }
}

// ------------------------------------------------------------- 6 simplify

export function simplify_exact(args: { expression: string }): Json {
  const varName = detectVariable(args.expression);
  const expr = parseExpression(args.expression, varName);
  if (freeVariables(expr).size > 0) {
    throw new ToolError("not_constant",
                        "simplify_exact chỉ rút gọn biểu thức hằng số.");
  }
  const value = evalConstant(expr);
  if (value === null) {
    throw new ToolError("unsupported_simplify",
                        "Biểu thức nằm ngoài phạm vi rút gọn cấp 2.");
  }
  return ok({
    input: args.expression,
    simplified: value.toString(),
    simplified_latex: value.toLatex(),
    approx: Math.round(value.toNumber() * 1e10) / 1e10,
    is_rational: value.isRational(),
  });
}

// ---------------------------------------------------------------- registry

export interface ToolDefinition {
  description: string;
  parameters: Json;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function: (args: any) => Json;
}

export const TOOLS: Record<string, ToolDefinition> = {
  parse_equation: {
    description: "Đọc và chuẩn hoá phương trình một ẩn: bậc, loại bài, " +
                 "hệ số, điều kiện xác định. Gọi đầu tiên.",
    parameters: { type: "object", required: ["equation"],
                  properties: { equation: { type: "string" } } },
    function: parse_equation,
  },
  transform_equation: {
    description: "Thực hiện một thao tác biến đổi có tên (expand, " +
                 "move_all_left, collect, divide_common, factor_common, " +
                 "complete_square, substitute, clear_denominator, " +
                 "square_both_sides, cube_both_sides, abs_cases, " +
                 "add_both_sides, multiply_both_sides) và trả phương trình " +
                 "mới kèm điều kiện phát sinh.",
    parameters: { type: "object", required: ["equation", "operation"],
                  properties: { equation: { type: "string" },
                                operation: { type: "string" },
                                params: { type: "object" } } },
    function: transform_equation,
  },
  factor_polynomial: {
    description: "Phân tích đa thức thành nhân tử trên số hữu tỉ, theo " +
                 "mức gợi ý candidates/one_factor/full.",
    parameters: { type: "object", required: ["expression"],
                  properties: {
                    expression: { type: "string" },
                    hint_level: { type: "string",
                                  enum: ["candidates", "one_factor", "full"] },
                  } },
    function: factor_polynomial,
  },
  solve_low_degree: {
    description: "Giải chính xác phương trình bậc 1 hoặc bậc 2, gồm Δ " +
                 "và nghiệm đã rút gọn. Không tự tính Δ.",
    parameters: { type: "object",
                  properties: {
                    equation: { type: "string" },
                    coefficients: { type: "array",
                                    items: { type: "string" } },
                  } },
    function: solve_low_degree,
  },
  verify: {
    description: "Kiểm chứng: mode step (hai phương trình tương đương), " +
                 "factorization (phân tích nhân tử đúng), roots (thay " +
                 "nghiệm, loại ngoại lai), domain (điều kiện xác định).",
    parameters: { type: "object", required: ["mode"],
                  properties: {
                    mode: { type: "string",
                            enum: ["step", "factorization", "roots", "domain"] },
                    equation: { type: "string" },
                    equation_b: { type: "string" },
                    expression: { type: "string" },
                    claimed_factorization: { type: "string" },
                    roots: { type: "array", items: { type: "string" } },
                  } },
    function: verify,
  },
  simplify_exact: {
    description: "Rút gọn chính xác một biểu thức số hoặc căn thức.",
    parameters: { type: "object", required: ["expression"],
                  properties: { expression: { type: "string" } } },
    function: simplify_exact,
  },
};

/** Điểm vào duy nhất cho LLM: không bao giờ ném exception. */
export function callTool(name: string, args: Json = {}): Json {
  const tool = TOOLS[name];
  if (!tool) {
    return { ok: false, error: { code: "unknown_tool",
                                 message_vi: `Tool chưa có: ${name}` } };
  }
  const required = (tool.parameters.required as string[] | undefined) ?? [];
  const properties = Object.keys(
    (tool.parameters.properties as Json | undefined) ?? {});
  const missing = required.filter((k) => !(k in args));
  const unknown = Object.keys(args).filter((k) => !properties.includes(k));
  if (missing.length > 0 || unknown.length > 0) {
    return { ok: false, error: {
      code: "bad_arguments",
      message_vi: `Tham số không đúng: thừa [${unknown.join(", ")}], ` +
                  `thiếu [${missing.join(", ")}].`,
    } };
  }
  try {
    return tool.function(args);
  } catch (err) {
    if (err instanceof ToolError) {
      return { ok: false, error: { code: err.code, message_vi: err.message } };
    }
    return { ok: false, error: {
      code: "internal_error",
      message_vi: `Lỗi nội bộ của tool: ${
        err instanceof Error ? err.constructor.name : "unknown"}`,
    } };
  }
}
