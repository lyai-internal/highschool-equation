/** Hằng số chính xác dạng tổng các hạng tử a, a*sqrt(m), a*cbrt(m)
 *  với a hữu tỉ, m nguyên không chứa thừa số chính phương/lập phương.
 *  Đủ cho nghiệm bậc 2, nghiệm luỹ thừa thuần và simplify_exact. */
import { type Expr, ToolError, constantRational } from "./ast.ts";
import {
  ONE, Rational, ZERO, cubefreePart, squarefreePart,
} from "./rational.ts";

type RadicalKind = "rat" | "sqrt" | "cbrt";
interface Term {
  coeff: Rational;
  kind: RadicalKind;
  m: bigint; // 1 với rat
}

export class ExactConstant {
  private terms: Map<string, Term>;

  private constructor(terms: Map<string, Term>) {
    this.terms = terms;
  }

  static rational(value: Rational): ExactConstant {
    return ExactConstant.fromTerms([{ coeff: value, kind: "rat", m: 1n }]);
  }

  /** sqrt của số hữu tỉ không âm, đã rút gọn: sqrt(72/4) = 3*sqrt(2). */
  static sqrtOf(value: Rational): ExactConstant {
    if (value.sign() < 0) {
      throw new ToolError("negative_radicand",
                          "Căn bậc hai của số âm không phải số thực.");
    }
    if (value.isZero()) return ExactConstant.rational(ZERO);
    // sqrt(p/q) = sqrt(p*q)/q
    const { factor, rest } = squarefreePart(value.num * value.den);
    const coeff = new Rational(factor, value.den);
    if (rest === 1n) return ExactConstant.rational(coeff);
    return ExactConstant.fromTerms([{ coeff, kind: "sqrt", m: rest }]);
  }

  /** cbrt của số hữu tỉ, đã rút gọn, giữ dấu: cbrt(-16) = -2*cbrt(2). */
  static cbrtOf(value: Rational): ExactConstant {
    if (value.isZero()) return ExactConstant.rational(ZERO);
    // cbrt(p/q) = cbrt(p*q^2)/q
    const inner = value.num * value.den * value.den;
    const { factor, rest } = cubefreePart(inner);
    const coeff = new Rational(factor, value.den);
    if (rest === 1n) return ExactConstant.rational(coeff);
    return ExactConstant.fromTerms([{ coeff, kind: "cbrt", m: rest }]);
  }

  private static fromTerms(terms: Term[]): ExactConstant {
    const map = new Map<string, Term>();
    for (const t of terms) {
      if (t.coeff.isZero()) continue;
      const key = `${t.kind}:${t.m}`;
      const existing = map.get(key);
      if (existing) {
        existing.coeff = existing.coeff.add(t.coeff);
        if (existing.coeff.isZero()) map.delete(key);
      } else {
        map.set(key, { ...t });
      }
    }
    return new ExactConstant(map);
  }

  private termList(): Term[] {
    const order: Record<RadicalKind, number> = { rat: 0, sqrt: 1, cbrt: 2 };
    return [...this.terms.values()].sort((a, b) =>
      order[a.kind] - order[b.kind] || (a.m < b.m ? -1 : 1));
  }

  isRational(): boolean {
    return this.termList().every((t) => t.kind === "rat");
  }
  rationalValue(): Rational | null {
    if (!this.isRational()) return null;
    return this.termList()[0]?.coeff ?? ZERO;
  }
  isZero(): boolean {
    return this.terms.size === 0;
  }

  add(o: ExactConstant): ExactConstant {
    return ExactConstant.fromTerms([...this.termList(), ...o.termList()]);
  }
  neg(): ExactConstant {
    return ExactConstant.fromTerms(
      this.termList().map((t) => ({ ...t, coeff: t.coeff.neg() })));
  }
  sub(o: ExactConstant): ExactConstant {
    return this.add(o.neg());
  }
  scale(c: Rational): ExactConstant {
    return ExactConstant.fromTerms(
      this.termList().map((t) => ({ ...t, coeff: t.coeff.mul(c) })));
  }

  mul(o: ExactConstant): ExactConstant {
    const out: Term[] = [];
    for (const a of this.termList()) {
      for (const b of o.termList()) {
        out.push(mulTerms(a, b));
      }
    }
    return ExactConstant.fromTerms(out);
  }

  pow(n: number): ExactConstant {
    if (n === 0) return ExactConstant.rational(ONE);
    if (n < 0) return ExactConstant.rational(ONE).div(this.pow(-n));
    let result = ExactConstant.rational(ONE);
    for (let i = 0; i < n; i++) result = result.mul(this);
    return result;
  }

  div(o: ExactConstant): ExactConstant {
    const rat = o.rationalValue();
    if (rat !== null) {
      if (rat.isZero()) throw new ToolError("divide_by_zero", "Chia cho 0.");
      return this.scale(ONE.div(rat));
    }
    const terms = o.termList();
    if (terms.length === 1) {
      // 1/(a*sqrt(m)) = sqrt(m)/(a*m); 1/(a*cbrt(m)) = cbrt(m^2)/(a*m)
      const t = terms[0]!;
      const inverse = t.kind === "sqrt"
        ? ExactConstant.fromTerms([{
            coeff: ONE.div(t.coeff.mul(Rational.of(t.m))),
            kind: "sqrt", m: t.m,
          }])
        : ExactConstant.cbrtOf(new Rational(t.m * t.m))
            .scale(ONE.div(t.coeff.mul(Rational.of(t.m))));
      return this.mul(inverse);
    }
    if (terms.length === 2 && terms.every((t) => t.kind !== "cbrt")) {
      // nhân liên hợp cho a + b*sqrt(m) hoặc a*sqrt(m) + b*sqrt(n)
      const conjugate = ExactConstant.fromTerms([
        terms[0]!,
        { ...terms[1]!, coeff: terms[1]!.coeff.neg() },
      ]);
      const denominator = o.mul(conjugate).rationalValue();
      if (denominator === null || denominator.isZero()) {
        throw new ToolError("unsupported_simplify",
                            "Không rút gọn được phép chia này.");
      }
      return this.mul(conjugate).scale(ONE.div(denominator));
    }
    throw new ToolError("unsupported_simplify",
                        "Không rút gọn được phép chia này.");
  }

  equals(o: ExactConstant): boolean {
    return this.sub(o).isZero();
  }

  toNumber(): number {
    return this.termList().reduce((sum, t) => {
      const base = t.kind === "rat" ? 1
        : t.kind === "sqrt" ? Math.sqrt(Number(t.m))
        : Math.cbrt(Number(t.m));
      return sum + t.coeff.toNumber() * base;
    }, 0);
  }

  toString(): string {
    const terms = this.termList();
    if (terms.length === 0) return "0";
    return terms.map((t, i) => {
      const body = termToString(t.coeff.abs(), t.kind, t.m);
      if (i === 0) return t.coeff.sign() < 0 ? `-${body}` : body;
      return t.coeff.sign() < 0 ? `- ${body}` : `+ ${body}`;
    }).join(" ");
  }

  toLatex(): string {
    const terms = this.termList();
    if (terms.length === 0) return "0";
    return terms.map((t, i) => {
      const body = termToLatex(t.coeff.abs(), t.kind, t.m);
      if (i === 0) return t.coeff.sign() < 0 ? `-${body}` : body;
      return t.coeff.sign() < 0 ? `- ${body}` : `+ ${body}`;
    }).join(" ");
  }
}

function mulTerms(a: Term, b: Term): Term {
  const coeff = a.coeff.mul(b.coeff);
  if (a.kind === "rat") return { coeff, kind: b.kind, m: b.m };
  if (b.kind === "rat") return { coeff, kind: a.kind, m: a.m };
  if (a.kind === "sqrt" && b.kind === "sqrt") {
    const { factor, rest } = squarefreePart(a.m * b.m);
    return rest === 1n
      ? { coeff: coeff.mul(Rational.of(factor)), kind: "rat", m: 1n }
      : { coeff: coeff.mul(Rational.of(factor)), kind: "sqrt", m: rest };
  }
  if (a.kind === "cbrt" && b.kind === "cbrt") {
    const { factor, rest } = cubefreePart(a.m * b.m);
    return rest === 1n
      ? { coeff: coeff.mul(Rational.of(factor)), kind: "rat", m: 1n }
      : { coeff: coeff.mul(Rational.of(factor)), kind: "cbrt", m: rest };
  }
  throw new ToolError(
    "unsupported_simplify",
    "Tích căn bậc hai với căn bậc ba nằm ngoài phạm vi rút gọn cấp 2.");
}

function termToString(coeff: Rational, kind: RadicalKind, m: bigint): string {
  if (kind === "rat") return coeff.toString();
  const radical = kind === "sqrt" ? `sqrt(${m})` : `cbrt(${m})`;
  if (coeff.equals(ONE)) return radical;
  if (coeff.den === 1n) return `${coeff.num}*${radical}`;
  if (coeff.num === 1n) return `${radical}/${coeff.den}`;
  return `${coeff.num}*${radical}/${coeff.den}`;
}

function termToLatex(coeff: Rational, kind: RadicalKind, m: bigint): string {
  if (kind === "rat") return coeff.toLatex();
  const radical = kind === "sqrt" ? `\\sqrt{${m}}` : `\\sqrt[3]{${m}}`;
  if (coeff.equals(ONE)) return radical;
  if (coeff.den === 1n) return `${coeff.num}${radical}`;
  if (coeff.num === 1n) return `\\frac{${radical}}{${coeff.den}}`;
  return `\\frac{${coeff.num}${radical}}{${coeff.den}}`;
}

/** Đánh giá biểu thức hằng số thành ExactConstant, hoặc null nếu
 *  biểu thức chứa ẩn / nằm ngoài phạm vi. */
export function evalConstant(e: Expr): ExactConstant | null {
  const rat = constantRational(e);
  if (rat !== null) return ExactConstant.rational(rat);
  try {
    switch (e.kind) {
      case "add": {
        let sum = ExactConstant.rational(ZERO);
        for (const t of e.terms) {
          const v = evalConstant(t);
          if (v === null) return null;
          sum = sum.add(v);
        }
        return sum;
      }
      case "mul": {
        let prod = ExactConstant.rational(ONE);
        for (const f of e.factors) {
          const v = evalConstant(f);
          if (v === null) return null;
          prod = prod.mul(v);
        }
        return prod;
      }
      case "pow": {
        const base = evalConstant(e.base);
        if (base === null) return null;
        if (e.exp.isInteger()) return base.pow(Number(e.exp.num));
        const baseRat = base.rationalValue();
        if (baseRat === null) return null;
        if (e.exp.equals(new Rational(1n, 2n))) {
          return ExactConstant.sqrtOf(baseRat);
        }
        if (e.exp.equals(new Rational(1n, 3n))) {
          return ExactConstant.cbrtOf(baseRat);
        }
        if (e.exp.equals(new Rational(-1n, 2n))) {
          return ExactConstant.rational(ONE)
            .div(ExactConstant.sqrtOf(baseRat));
        }
        return null;
      }
      case "abs": {
        const inner = evalConstant(e.arg);
        if (inner === null) return null;
        return inner.toNumber() < 0 ? inner.neg() : inner;
      }
      default:
        return null;
    }
  } catch (err) {
    if (err instanceof ToolError) return null;
    throw err;
  }
}
