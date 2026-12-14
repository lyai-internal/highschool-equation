/** Số hữu tỉ chính xác bằng BigInt. Không bao giờ dùng số thực gần đúng
 *  cho hệ số và nghiệm hữu tỉ: 0,3 là 3/10, không phải 0.30000000004. */

function bgcd(a: bigint, b: bigint): bigint {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  while (b !== 0n) {
    const r = a % b;
    a = b;
    b = r;
  }
  return a;
}

export class Rational {
  readonly num: bigint;
  readonly den: bigint; // luôn dương, phân số đã tối giản

  constructor(num: bigint, den: bigint = 1n) {
    if (den === 0n) throw new Error("Mẫu số bằng 0");
    if (den < 0n) {
      num = -num;
      den = -den;
    }
    const g = bgcd(num, den) || 1n;
    this.num = num / g;
    this.den = den / g;
  }

  static of(n: number | bigint): Rational {
    return new Rational(BigInt(n));
  }

  /** "3", "-3/4", "0.3", "0,3" -> Rational chính xác. */
  static parse(text: string): Rational {
    const s = text.trim().replace(",", ".");
    const frac = s.match(/^([+-]?\d+)\/(\d+)$/);
    if (frac) return new Rational(BigInt(frac[1]!), BigInt(frac[2]!));
    const dec = s.match(/^([+-]?)(\d*)(?:\.(\d+))?$/);
    if (dec && (dec[2] || dec[3])) {
      const intPart = dec[2] || "0";
      const fracPart = dec[3] || "";
      const num = BigInt(intPart + fracPart) * (dec[1] === "-" ? -1n : 1n);
      return new Rational(num, 10n ** BigInt(fracPart.length));
    }
    throw new Error(`Không đọc được số: ${text}`);
  }

  add(o: Rational): Rational {
    return new Rational(this.num * o.den + o.num * this.den,
                        this.den * o.den);
  }
  sub(o: Rational): Rational {
    return new Rational(this.num * o.den - o.num * this.den,
                        this.den * o.den);
  }
  mul(o: Rational): Rational {
    return new Rational(this.num * o.num, this.den * o.den);
  }
  div(o: Rational): Rational {
    if (o.num === 0n) throw new Error("Chia cho 0");
    return new Rational(this.num * o.den, this.den * o.num);
  }
  neg(): Rational {
    return new Rational(-this.num, this.den);
  }
  abs(): Rational {
    return this.num < 0n ? this.neg() : this;
  }
  pow(n: number): Rational {
    if (n >= 0) return new Rational(this.num ** BigInt(n),
                                     this.den ** BigInt(n));
    return new Rational(this.den ** BigInt(-n), this.num ** BigInt(-n));
  }
  isZero(): boolean {
    return this.num === 0n;
  }
  isInteger(): boolean {
    return this.den === 1n;
  }
  sign(): number {
    return this.num > 0n ? 1 : this.num < 0n ? -1 : 0;
  }
  cmp(o: Rational): number {
    const d = this.num * o.den - o.num * this.den;
    return d > 0n ? 1 : d < 0n ? -1 : 0;
  }
  equals(o: Rational): boolean {
    return this.num === o.num && this.den === o.den;
  }
  toNumber(): number {
    return Number(this.num) / Number(this.den);
  }
  toString(): string {
    return this.den === 1n ? `${this.num}` : `${this.num}/${this.den}`;
  }
  toLatex(): string {
    if (this.den === 1n) return `${this.num}`;
    const sign = this.num < 0n ? "-" : "";
    const absNum = this.num < 0n ? -this.num : this.num;
    return `${sign}\\frac{${absNum}}{${this.den}}`;
  }
}

export const ZERO = Rational.of(0);
export const ONE = Rational.of(1);

/** Tách thừa số chính phương: n = a^2 * m với m không chứa thừa số
 *  chính phương. Dùng rút gọn căn: sqrt(72) = 6*sqrt(2). */
export function squarefreePart(n: bigint): { factor: bigint; rest: bigint } {
  if (n <= 0n) throw new Error("squarefreePart cần số dương");
  let factor = 1n;
  let rest = n;
  for (let p = 2n; p * p <= rest; p += p === 2n ? 1n : 2n) {
    while (rest % (p * p) === 0n) {
      rest /= p * p;
      factor *= p;
    }
  }
  return { factor, rest };
}

/** Tách thừa số lập phương: n = a^3 * m, m không chứa thừa số lập phương. */
export function cubefreePart(n: bigint): { factor: bigint; rest: bigint } {
  const sign = n < 0n ? -1n : 1n;
  let factor = 1n;
  let rest = n < 0n ? -n : n;
  for (let p = 2n; p * p * p <= rest; p += p === 2n ? 1n : 2n) {
    while (rest % (p * p * p) === 0n) {
      rest /= p * p * p;
      factor *= p;
    }
  }
  return { factor: sign * factor, rest };
}

export function isPerfectSquare(n: bigint): bigint | null {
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

export function divisors(n: bigint): bigint[] {
  const abs = n < 0n ? -n : n;
  const out: bigint[] = [];
  for (let d = 1n; d * d <= abs; d++) {
    if (abs % d === 0n) {
      out.push(d);
      if (d * d !== abs) out.push(abs / d);
    }
  }
  return out.sort((a, b) => (a < b ? -1 : 1));
}
