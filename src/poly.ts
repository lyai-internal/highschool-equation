/** Đa thức một ẩn với hệ số hữu tỉ chính xác. */
import { type Expr, makeAdd, makeMul, num, variable } from "./ast.ts";
import { ONE, Rational, ZERO, divisors } from "./rational.ts";

export class Poly {
  /** Hệ số tăng dần theo bậc: coeffs[i] là hệ số của x^i. */
  readonly coeffs: Rational[];

  constructor(coeffs: Rational[]) {
    let end = coeffs.length;
    while (end > 0 && coeffs[end - 1]!.isZero()) end--;
    this.coeffs = coeffs.slice(0, end);
  }

  static zero(): Poly {
    return new Poly([]);
  }
  static constant(c: Rational): Poly {
    return new Poly([c]);
  }
  static x(): Poly {
    return new Poly([ZERO, ONE]);
  }
  /** Hệ số giảm dần như cách viết trên giấy: [a, b, c] = a x^2 + b x + c. */
  static fromDescending(coeffs: Rational[]): Poly {
    return new Poly([...coeffs].reverse());
  }

  degree(): number {
    return this.coeffs.length - 1; // đa thức 0 có bậc -1
  }
  isZero(): boolean {
    return this.coeffs.length === 0;
  }
  coeff(i: number): Rational {
    return this.coeffs[i] ?? ZERO;
  }
  leading(): Rational {
    return this.coeffs[this.coeffs.length - 1] ?? ZERO;
  }
  descending(): Rational[] {
    return [...this.coeffs].reverse();
  }

  add(o: Poly): Poly {
    const n = Math.max(this.coeffs.length, o.coeffs.length);
    return new Poly(Array.from({ length: n },
                               (_, i) => this.coeff(i).add(o.coeff(i))));
  }
  neg(): Poly {
    return new Poly(this.coeffs.map((c) => c.neg()));
  }
  sub(o: Poly): Poly {
    return this.add(o.neg());
  }
  scale(c: Rational): Poly {
    return new Poly(this.coeffs.map((v) => v.mul(c)));
  }
  mul(o: Poly): Poly {
    if (this.isZero() || o.isZero()) return Poly.zero();
    const out = Array.from(
      { length: this.coeffs.length + o.coeffs.length - 1 }, () => ZERO);
    for (let i = 0; i < this.coeffs.length; i++) {
      for (let j = 0; j < o.coeffs.length; j++) {
        out[i + j] = out[i + j]!.add(this.coeffs[i]!.mul(o.coeffs[j]!));
      }
    }
    return new Poly(out);
  }
  pow(n: number): Poly {
    let result = Poly.constant(ONE);
    for (let i = 0; i < n; i++) result = result.mul(this);
    return result;
  }

  /** Chia đa thức: trả thương và dư. */
  divmod(divisor: Poly): { quotient: Poly; remainder: Poly } {
    if (divisor.isZero()) throw new Error("Chia cho đa thức 0");
    let remainder = new Poly([...this.coeffs]);
    const qCoeffs: Rational[] = [];
    const dDeg = divisor.degree();
    while (!remainder.isZero() && remainder.degree() >= dDeg) {
      const shift = remainder.degree() - dDeg;
      const factor = remainder.leading().div(divisor.leading());
      qCoeffs[shift] = factor;
      const subtrahend = new Poly([
        ...Array.from({ length: shift }, () => ZERO),
        ...divisor.coeffs.map((c) => c.mul(factor)),
      ]);
      remainder = remainder.sub(subtrahend);
    }
    for (let i = 0; i < qCoeffs.length; i++) qCoeffs[i] ??= ZERO;
    return { quotient: new Poly(qCoeffs), remainder };
  }

  evalAt(x: Rational): Rational {
    let result = ZERO;
    for (let i = this.coeffs.length - 1; i >= 0; i--) {
      result = result.mul(x).add(this.coeffs[i]!);
    }
    return result;
  }

  /** Hệ số chung hữu tỉ: đa thức = content * đa thức nguyên nguyên thuỷ. */
  content(): Rational {
    if (this.isZero()) return ZERO;
    let numGcd = 0n;
    let denLcm = 1n;
    for (const c of this.coeffs) {
      numGcd = gcdBig(numGcd, c.num);
      denLcm = lcmBig(denLcm, c.den);
    }
    return new Rational(numGcd, denLcm);
  }

  /** Đa thức nguyên nguyên thuỷ cùng hướng, hệ số đầu dương nếu leading > 0. */
  primitiveInteger(): { poly: Poly; scale: Rational } {
    const content = this.content();
    if (content.isZero()) return { poly: Poly.zero(), scale: ONE };
    const sign = this.leading().sign() < 0 ? Rational.of(-1) : ONE;
    const scale = content.mul(sign);
    return { poly: this.scale(ONE.div(scale)), scale };
  }

  equals(o: Poly): boolean {
    return this.coeffs.length === o.coeffs.length &&
      this.coeffs.every((c, i) => c.equals(o.coeffs[i]!));
  }

  toExpr(varName: string): Expr {
    if (this.isZero()) return num(ZERO);
    const terms: Expr[] = [];
    for (let i = this.degree(); i >= 0; i--) {
      const c = this.coeff(i);
      if (c.isZero()) continue;
      if (i === 0) terms.push(num(c));
      else if (i === 1) {
        terms.push(c.equals(ONE) ? variable(varName)
          : makeMul([num(c), variable(varName)]));
      } else {
        const power: Expr = { kind: "pow", base: variable(varName),
                              exp: Rational.of(i) };
        terms.push(c.equals(ONE) ? power : makeMul([num(c), power]));
      }
    }
    return makeAdd(terms);
  }
}

function gcdBig(a: bigint, b: bigint): bigint {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  while (b !== 0n) {
    const r = a % b;
    a = b;
    b = r;
  }
  return a;
}
function lcmBig(a: bigint, b: bigint): bigint {
  return a === 0n || b === 0n ? 0n : (a / gcdBig(a, b)) * b;
}

/** Biểu thức -> đa thức, hoặc null nếu không phải đa thức
 *  (có căn, trị tuyệt đối, mẫu chứa ẩn). */
export function exprToPoly(e: Expr, varName: string): Poly | null {
  switch (e.kind) {
    case "num": return Poly.constant(e.value);
    case "var": return e.name === varName ? Poly.x() : null;
    case "add": {
      let sum = Poly.zero();
      for (const t of e.terms) {
        const p = exprToPoly(t, varName);
        if (p === null) return null;
        sum = sum.add(p);
      }
      return sum;
    }
    case "mul": {
      let prod = Poly.constant(ONE);
      for (const f of e.factors) {
        const p = exprToPoly(f, varName);
        if (p === null) return null;
        prod = prod.mul(p);
      }
      return prod;
    }
    case "pow": {
      if (!e.exp.isInteger() || e.exp.sign() < 0) return null;
      const base = exprToPoly(e.base, varName);
      if (base === null) return null;
      return base.pow(Number(e.exp.num));
    }
    case "abs": return null;
  }
}

export interface RationalFunction {
  numerator: Poly;
  denominator: Poly;
}

/** Biểu thức -> phân thức đa thức, KHÔNG triệt tiêu nhân tử chung,
 *  để điều kiện mẫu khác 0 không bị mất. */
export function exprToRationalFunction(
  e: Expr, varName: string,
): RationalFunction | null {
  switch (e.kind) {
    case "num":
      return { numerator: Poly.constant(e.value),
               denominator: Poly.constant(ONE) };
    case "var":
      return e.name === varName
        ? { numerator: Poly.x(), denominator: Poly.constant(ONE) }
        : null;
    case "add": {
      let acc: RationalFunction = { numerator: Poly.zero(),
                                    denominator: Poly.constant(ONE) };
      for (const t of e.terms) {
        const r = exprToRationalFunction(t, varName);
        if (r === null) return null;
        acc = {
          numerator: acc.numerator.mul(r.denominator)
            .add(r.numerator.mul(acc.denominator)),
          denominator: acc.denominator.mul(r.denominator),
        };
      }
      return acc;
    }
    case "mul": {
      let acc: RationalFunction = { numerator: Poly.constant(ONE),
                                    denominator: Poly.constant(ONE) };
      for (const f of e.factors) {
        const r = exprToRationalFunction(f, varName);
        if (r === null) return null;
        acc = { numerator: acc.numerator.mul(r.numerator),
                denominator: acc.denominator.mul(r.denominator) };
      }
      return acc;
    }
    case "pow": {
      if (!e.exp.isInteger()) return null;
      const base = exprToRationalFunction(e.base, varName);
      if (base === null) return null;
      const n = Number(e.exp.num);
      if (n >= 0) {
        return { numerator: base.numerator.pow(n),
                 denominator: base.denominator.pow(n) };
      }
      return { numerator: base.denominator.pow(-n),
               denominator: base.numerator.pow(-n) };
    }
    case "abs": return null;
  }
}

/** Ứng viên nghiệm hữu tỉ p/q: p ước hệ số tự do, q ước hệ số đầu. */
export function rationalRootCandidates(poly: Poly): Rational[] {
  if (poly.degree() < 1) return [];
  const { poly: prim } = poly.primitiveInteger();
  const constant = prim.coeff(0).num;
  if (constant === 0n) return [ZERO];
  const leading = prim.leading().num;
  const seen = new Set<string>();
  const out: Rational[] = [];
  for (const p of divisors(constant)) {
    for (const q of divisors(leading)) {
      for (const sign of [1n, -1n]) {
        const r = new Rational(sign * p, q);
        const key = r.toString();
        if (!seen.has(key)) {
          seen.add(key);
          out.push(r);
        }
      }
    }
  }
  return out.sort((a, b) =>
    a.abs().cmp(b.abs()) || a.cmp(b));
}

export interface FactorResult {
  content: Rational;
  factors: { poly: Poly; multiplicity: number }[];
  /** Thừa số còn lại không phân tích thêm được trên số hữu tỉ
   *  trong phạm vi tìm kiếm (bậc 1 nếu đã tách hết). */
  remainderDegree: number;
}

/** Phân tích đa thức trên số hữu tỉ: tách nghiệm hữu tỉ lặp lại,
 *  rồi thử thừa số bậc 2 nguyên cho phần còn lại bậc 4. */
export function factorOverRationals(poly: Poly): FactorResult {
  if (poly.isZero() || poly.degree() < 1) {
    return { content: poly.coeff(0), factors: [], remainderDegree: 0 };
  }
  const { poly: prim, scale } = poly.primitiveInteger();
  let rest = prim;
  const found: Poly[] = [];

  // nghiệm x = 0
  while (rest.degree() >= 1 && rest.coeff(0).isZero()) {
    found.push(Poly.x());
    rest = new Poly(rest.coeffs.slice(1));
  }
  // nghiệm hữu tỉ khác 0
  let progressed = true;
  while (progressed && rest.degree() >= 2) {
    progressed = false;
    for (const candidate of rationalRootCandidates(rest)) {
      if (candidate.isZero()) continue;
      if (rest.evalAt(candidate).isZero()) {
        // nhân tử nguyên thuỷ (q x - p)
        const factor = new Poly([
          candidate.num === 0n ? ZERO : new Rational(-candidate.num),
          new Rational(candidate.den),
        ]);
        const { quotient, remainder } = rest.divmod(factor);
        if (remainder.isZero()) {
          found.push(factor);
          rest = quotient.primitiveInteger().poly;
          progressed = true;
          break;
        }
      }
    }
  }
  if (rest.degree() === 1) {
    found.push(rest);
    rest = Poly.constant(ONE);
  } else if (rest.degree() === 4) {
    const quad = findQuadraticFactors(rest);
    if (quad) {
      found.push(quad[0], quad[1]);
      rest = Poly.constant(ONE);
    }
  }

  // gộp bội, sắp xếp bậc tăng dần rồi theo hệ số
  const grouped = new Map<string, { poly: Poly; multiplicity: number }>();
  for (const f of found) {
    const key = f.coeffs.map((c) => c.toString()).join(",");
    const entry = grouped.get(key);
    if (entry) entry.multiplicity++;
    else grouped.set(key, { poly: f, multiplicity: 1 });
  }
  const factors = [...grouped.values()].sort((a, b) =>
    a.poly.degree() - b.poly.degree() ||
    a.poly.coeff(0).cmp(b.poly.coeff(0)));
  if (rest.degree() >= 2) {
    factors.push({ poly: rest, multiplicity: 1 });
  }
  return {
    content: scale,
    factors,
    remainderDegree: rest.degree() >= 2 ? rest.degree() : 0,
  };
}

/** Tìm (p x^2 + q x + r)(s x^2 + t x + u) hệ số nguyên cho đa thức
 *  bậc 4 nguyên thuỷ. Theo bổ đề Gauss, thừa số hữu tỉ quy được về
 *  thừa số nguyên nên tìm trên số nguyên là đủ. */
function findQuadraticFactors(poly: Poly): [Poly, Poly] | null {
  const [a, b, c, d, e] = poly.descending().map((v) => v.num) as
    [bigint, bigint, bigint, bigint, bigint];
  for (const p of signedDivisors(a)) {
    if (p <= 0n) continue;
    const s = a / p;
    for (const r of signedDivisors(e)) {
      const u = e / r;
      // p t + s q = b ; r t + u q = d
      const det = p * u - s * r;
      let q: bigint;
      let t: bigint;
      if (det !== 0n) {
        const tNum = b * u - s * d;
        const qNum = p * d - b * r;
        if (tNum % det !== 0n || qNum % det !== 0n) continue;
        t = tNum / det;
        q = qNum / det;
      } else {
        // Hai phương trình tỉ lệ (thừa số đối xứng kiểu hồi quy):
        // dùng thêm q*t = c - p*u - r*s và giải bậc hai cho q.
        const solved = solveDegenerate(p, s, b, c - p * u - r * s);
        if (solved === null) continue;
        [q, t] = solved;
      }
      if (p * u + q * t + r * s !== c) continue;
      const f1 = Poly.fromDescending(
        [p, q, r].map((v) => new Rational(v)));
      const f2 = Poly.fromDescending(
        [s, t, u].map((v) => new Rational(v)));
      if (f1.mul(f2).equals(poly)) return [f1, f2];
    }
  }
  return null;
}

function signedDivisors(n: bigint): bigint[] {
  const out: bigint[] = [];
  for (const d of divisors(n)) out.push(d, -d);
  return out;
}

/** Giải s*q + p*t = b và q*t = k trên số nguyên, hoặc null. */
function solveDegenerate(
  p: bigint, s: bigint, b: bigint, k: bigint,
): [bigint, bigint] | null {
  // t = (b - s q)/p  =>  s q^2 - b q + p k = 0
  if (s === 0n) return null;
  const disc = b * b - 4n * s * p * k;
  const root = isqrt(disc);
  if (root === null) return null;
  for (const sign of [1n, -1n]) {
    const qNum = b + sign * root;
    const qDen = 2n * s;
    if (qNum % qDen !== 0n) continue;
    const q = qNum / qDen;
    const tNum = b - s * q;
    if (tNum % p !== 0n) continue;
    const t = tNum / p;
    if (q * t === k) return [q, t];
  }
  return null;
}

function isqrt(n: bigint): bigint | null {
  if (n < 0n) return null;
  if (n < 2n) return n;
  let lo = 1n;
  let hi = n;
  while (lo <= hi) {
    const mid = (lo + hi) / 2n;
    const sq = mid * mid;
    if (sq === n) return mid;
    if (sq < n) lo = mid + 1n;
    else hi = mid - 1n;
  }
  return null;
}
