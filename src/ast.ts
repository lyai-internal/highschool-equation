/** Parser biểu thức một ẩn và in biểu thức ra chuỗi/LaTeX.
 *
 * Chỉ chấp nhận ẩn x (hoặc t cho ẩn phụ), sqrt, cbrt, Abs và các phép
 * toán cấp 2. Đầu vào ngoài phạm vi bị từ chối bằng ToolError.
 */
import { ONE, Rational, ZERO } from "./rational.ts";

export class ToolError extends Error {
  readonly code: string;
  constructor(code: string, messageVi: string) {
    super(messageVi);
    this.code = code;
  }
}

export type Expr =
  | { kind: "num"; value: Rational }
  | { kind: "var"; name: string }
  | { kind: "add"; terms: Expr[] }
  | { kind: "mul"; factors: Expr[] }
  | { kind: "pow"; base: Expr; exp: Rational }
  | { kind: "abs"; arg: Expr };

export const num = (value: Rational): Expr => ({ kind: "num", value });
export const variable = (name: string): Expr => ({ kind: "var", name });

export function makeAdd(terms: Expr[]): Expr {
  const flat: Expr[] = [];
  let constant = ZERO;
  const work = [...terms];
  while (work.length > 0) {
    const t = work.shift()!;
    if (t.kind === "add") work.unshift(...t.terms);
    else if (t.kind === "num") constant = constant.add(t.value);
    else if (constantRational(t) !== null) {
      constant = constant.add(constantRational(t)!);
    }
    else flat.push(t);
  }
  // gộp hạng tử đồng dạng: 2x + 3x = 5x, |A| - |A| = 0
  const groups = new Map<string, { coeff: Rational; rest: Expr }>();
  const order: string[] = [];
  for (const t of flat) {
    const { coeff, rest } = splitCoeff(t);
    const key = JSON.stringify(rest, replacer);
    const group = groups.get(key);
    if (group) group.coeff = group.coeff.add(coeff);
    else {
      groups.set(key, { coeff, rest });
      order.push(key);
    }
  }
  const combined: Expr[] = [];
  for (const key of order) {
    const { coeff, rest } = groups.get(key)!;
    if (coeff.isZero()) continue;
    combined.push(coeff.equals(ONE) ? rest
      : makeMul([num(coeff), rest]));
  }
  if (!constant.isZero() || combined.length === 0) {
    combined.push(num(constant));
  }
  return combined.length === 1 ? combined[0]!
    : { kind: "add", terms: combined };
}

export function makeMul(factors: Expr[]): Expr {
  const flat: Expr[] = [];
  let constant = ONE;
  const work = [...factors];
  while (work.length > 0) {
    const f = work.shift()!;
    if (f.kind === "mul") work.unshift(...f.factors);
    else if (f.kind === "num") constant = constant.mul(f.value);
    else if (constantRational(f) !== null) {
      constant = constant.mul(constantRational(f)!);
    }
    else flat.push(f);
  }
  if (constant.isZero()) return num(ZERO);
  // gộp luỹ thừa cùng cơ số với số mũ nguyên: x * x^2 = x^3
  const merged: Expr[] = [];
  for (const f of flat) {
    const base = f.kind === "pow" ? f.base : f;
    const exp = f.kind === "pow" ? f.exp : ONE;
    const idx = merged.findIndex((m) => {
      if (!exprEquals(m.kind === "pow" ? m.base : m, base)) return false;
      if (!exp.isInteger()) return false;
      const mExp = m.kind === "pow" ? m.exp : ONE;
      if (!mExp.isInteger()) return false;
      // Không gộp luỹ thừa trái dấu: (x-1)^2/(x-1) gộp thành x-1 sẽ
      // làm mất điều kiện mẫu khác 0.
      return exp.sign() === 0 || mExp.sign() === 0 ||
        exp.sign() === mExp.sign();
    });
    if (idx >= 0 && exp.isInteger()) {
      const m = merged[idx]!;
      const mExp = m.kind === "pow" ? m.exp : ONE;
      const total = mExp.add(exp);
      merged[idx] = total.equals(ONE) ? base
        : total.isZero() ? num(ONE)
        : { kind: "pow", base, exp: total };
    } else {
      merged.push(f);
    }
  }
  const parts = merged.filter((m) => !(m.kind === "num" && m.value.equals(ONE)));
  if (!constant.equals(ONE) || parts.length === 0) {
    parts.unshift(num(constant));
  }
  return parts.length === 1 ? parts[0]! : { kind: "mul", factors: parts };
}

function splitCoeff(e: Expr): { coeff: Rational; rest: Expr } {
  if (e.kind === "mul" && e.factors[0]?.kind === "num") {
    const coeff = e.factors[0].value;
    const rest = e.factors.length === 2 ? e.factors[1]!
      : makeMul(e.factors.slice(1));
    return { coeff, rest };
  }
  return { coeff: ONE, rest: e };
}

export function neg(e: Expr): Expr {
  return makeMul([num(Rational.of(-1)), e]);
}
export function sub(a: Expr, b: Expr): Expr {
  return makeAdd([a, neg(b)]);
}
export function div(a: Expr, b: Expr): Expr {
  return makeMul([a, { kind: "pow", base: b, exp: Rational.of(-1) }]);
}

export function exprEquals(a: Expr, b: Expr): boolean {
  return JSON.stringify(a, replacer) === JSON.stringify(b, replacer);
}
function replacer(_key: string, value: unknown): unknown {
  if (value instanceof Rational) return `R:${value.toString()}`;
  return value;
}

export function freeVariables(e: Expr, out = new Set<string>()): Set<string> {
  switch (e.kind) {
    case "var": out.add(e.name); break;
    case "add": e.terms.forEach((t) => freeVariables(t, out)); break;
    case "mul": e.factors.forEach((f) => freeVariables(f, out)); break;
    case "pow": freeVariables(e.base, out); break;
    case "abs": freeVariables(e.arg, out); break;
    case "num": break;
  }
  return out;
}

export function containsAbs(e: Expr): boolean {
  switch (e.kind) {
    case "abs": return true;
    case "add": return e.terms.some(containsAbs);
    case "mul": return e.factors.some(containsAbs);
    case "pow": return containsAbs(e.base);
    default: return false;
  }
}

export function containsRadical(e: Expr, varName: string): boolean {
  switch (e.kind) {
    case "pow":
      return (e.exp.den !== 1n && freeVariables(e.base).has(varName)) ||
        containsRadical(e.base, varName);
    case "add": return e.terms.some((t) => containsRadical(t, varName));
    case "mul": return e.factors.some((f) => containsRadical(f, varName));
    case "abs": return containsRadical(e.arg, varName);
    default: return false;
  }
}

/** Mẫu số chứa ẩn trong biểu thức gốc, không qua rút gọn triệt tiêu:
 *  (3x-3)/(x-1) vẫn cho mẫu x-1 dù rút gọn được thành 3. */
export function denominatorsOf(e: Expr, varName: string, out: Expr[] = []): Expr[] {
  switch (e.kind) {
    case "pow":
      if (e.exp.sign() < 0 && freeVariables(e.base).has(varName)) {
        if (!out.some((d) => exprEquals(d, e.base))) out.push(e.base);
      }
      denominatorsOf(e.base, varName, out);
      break;
    case "add": e.terms.forEach((t) => denominatorsOf(t, varName, out)); break;
    case "mul": e.factors.forEach((f) => denominatorsOf(f, varName, out)); break;
    case "abs": denominatorsOf(e.arg, varName, out); break;
    default: break;
  }
  return out;
}

/** Biểu thức dưới căn bậc chẵn chứa ẩn. */
export function radicandsOf(e: Expr, varName: string, out: Expr[] = []): Expr[] {
  switch (e.kind) {
    case "pow":
      if (e.exp.den % 2n === 0n && freeVariables(e.base).has(varName)) {
        if (!out.some((d) => exprEquals(d, e.base))) out.push(e.base);
      }
      radicandsOf(e.base, varName, out);
      break;
    case "add": e.terms.forEach((t) => radicandsOf(t, varName, out)); break;
    case "mul": e.factors.forEach((f) => radicandsOf(f, varName, out)); break;
    case "abs": radicandsOf(e.arg, varName, out); break;
    default: break;
  }
  return out;
}

export function evalNumeric(e: Expr, varName: string, value: number): number {
  switch (e.kind) {
    case "num": return e.value.toNumber();
    case "var": return value;
    case "add": return e.terms.reduce((s, t) => s + evalNumeric(t, varName, value), 0);
    case "mul": return e.factors.reduce((s, f) => s * evalNumeric(f, varName, value), 1);
    case "pow": {
      const base = evalNumeric(e.base, varName, value);
      const exp = e.exp.toNumber();
      if (base < 0 && e.exp.den !== 1n && e.exp.den % 2n === 1n) {
        const magnitude = Math.pow(-base, exp);
        return e.exp.num % 2n === 0n ? magnitude : -magnitude;
      }
      return Math.pow(base, exp);
    }
    case "abs": return Math.abs(evalNumeric(e.arg, varName, value));
  }
}

// ------------------------------------------------------------------- parser

interface Token {
  type: "num" | "ident" | "op" | "lparen" | "rparen" | "bar";
  text: string;
}

function preprocess(text: string): { text: string; notes: string[] } {
  if (!text || !text.trim()) throw new ToolError("empty_input", "Đầu vào trống.");
  if (text.length > 500) throw new ToolError("input_too_long", "Đầu vào quá dài.");
  let s = text.trim()
    .replace(/[−–]/g, "-")
    .replace(/[·×]/g, "*")
    .replace(/÷/g, "/")
    .replace(/²/g, "^2").replace(/³/g, "^3").replace(/⁴/g, "^4");
  const notes: string[] = [];
  if (/\d,\d/.test(s)) {
    s = s.replace(/(\d),(\d)/g, "$1.$2");
    notes.push("Dấu phẩy thập phân đã được hiểu là dấu chấm thập phân.");
  }
  s = s.replace(/√\s*\(/g, "sqrt(")
    .replace(/√\s*([A-Za-z]|\d+(?:\.\d+)?)/g, "sqrt($1)")
    .replace(/∛\s*\(/g, "cbrt(")
    .replace(/∛\s*(-?(?:[A-Za-z]|\d+(?:\.\d+)?))/g, "cbrt($1)");
  return { text: s, notes };
}

function tokenize(s: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i]!;
    if (/\s/.test(ch)) { i++; continue; }
    if (/[0-9]/.test(ch) || (ch === "." && /[0-9]/.test(s[i + 1] ?? ""))) {
      let j = i;
      while (j < s.length && /[0-9.]/.test(s[j]!)) j++;
      tokens.push({ type: "num", text: s.slice(i, j) });
      i = j;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let j = i;
      while (j < s.length && /[A-Za-z_]/.test(s[j]!)) j++;
      tokens.push({ type: "ident", text: s.slice(i, j) });
      i = j;
      continue;
    }
    if (ch === "*" && s[i + 1] === "*") {
      tokens.push({ type: "op", text: "^" });
      i += 2;
      continue;
    }
    if ("+-*/^".includes(ch)) {
      tokens.push({ type: "op", text: ch });
      i++;
      continue;
    }
    if (ch === "(") { tokens.push({ type: "lparen", text: ch }); i++; continue; }
    if (ch === ")") { tokens.push({ type: "rparen", text: ch }); i++; continue; }
    if (ch === "|") { tokens.push({ type: "bar", text: ch }); i++; continue; }
    throw new ToolError("parse_error", `Ký tự không đọc được: ${ch}`);
  }
  return tokens;
}

class Parser {
  private pos = 0;
  private barDepth = 0;
  private tokens: Token[];
  private varName: string;
  readonly rawDenominators: Expr[] = [];
  readonly rawRadicands: Expr[] = [];
  constructor(tokens: Token[], varName: string) {
    this.tokens = tokens;
    this.varName = varName;
  }

  private recordDenominator(e: Expr): void {
    if (freeVariables(e).has(this.varName) &&
        !this.rawDenominators.some((d) => exprEquals(d, e))) {
      this.rawDenominators.push(e);
    }
  }

  private recordRadicand(e: Expr): void {
    if (freeVariables(e).has(this.varName) &&
        !this.rawRadicands.some((r) => exprEquals(r, e))) {
      this.rawRadicands.push(e);
    }
  }

  peek(): Token | undefined {
    return this.tokens[this.pos];
  }
  next(): Token {
    const t = this.tokens[this.pos++];
    if (!t) throw new ToolError("parse_error", "Biểu thức bị cắt cụt.");
    return t;
  }
  expect(type: Token["type"]): void {
    const t = this.next();
    if (t.type !== type) {
      throw new ToolError("parse_error", `Kỳ vọng ${type}, gặp ${t.text}`);
    }
  }

  parseExpr(): Expr {
    let left = this.parseTerm();
    for (;;) {
      const t = this.peek();
      if (t?.type === "op" && (t.text === "+" || t.text === "-")) {
        this.next();
        const right = this.parseTerm();
        left = t.text === "+" ? makeAdd([left, right]) : sub(left, right);
      } else return left;
    }
  }

  parseTerm(): Expr {
    let left = this.parseFactor();
    for (;;) {
      const t = this.peek();
      if (t?.type === "op" && t.text === "*") {
        this.next();
        left = makeMul([left, this.parseFactor()]);
      } else if (t?.type === "op" && t.text === "/") {
        this.next();
        const right = this.parseFactor();
        this.recordDenominator(right);
        left = div(left, right);
      } else if (t && (t.type === "num" || t.type === "ident" ||
                        t.type === "lparen" ||
                        (t.type === "bar" && this.barDepth === 0))) {
        // nhân ẩn: 2x, 3(x+1), (x-1)(x-2), 2sqrt(3)
        left = makeMul([left, this.parseFactor()]);
      } else return left;
    }
  }

  parseFactor(): Expr {
    const sign = this.peek();
    if (sign?.type === "op" && (sign.text === "-" || sign.text === "+")) {
      this.next();
      const inner = this.parseFactor();
      return sign.text === "-" ? neg(inner) : inner;
    }
    const base = this.parseAtom();
    const t = this.peek();
    if (t?.type === "op" && t.text === "^") {
      this.next();
      const exp = this.parseExponent();
      if (exp.sign() < 0) this.recordDenominator(base);
      if (exp.den % 2n === 0n) this.recordRadicand(base);
      return { kind: "pow", base, exp };
    }
    return base;
  }

  parseExponent(): Rational {
    // số mũ: số nguyên, hoặc (p/q), hoặc -n
    let sign = 1n;
    let t = this.peek();
    if (t?.type === "op" && t.text === "-") {
      this.next();
      sign = -1n;
      t = this.peek();
    }
    if (t?.type === "lparen") {
      this.next();
      const inner = this.parseExpr();
      this.expect("rparen");
      const value = constantRational(inner);
      if (value === null) {
        throw new ToolError("unsupported_exponent",
                            "Số mũ phải là số hữu tỉ cố định.");
      }
      return sign === 1n ? value : value.neg();
    }
    const tok = this.next();
    if (tok.type !== "num") {
      throw new ToolError("unsupported_exponent",
                          "Số mũ phải là số hữu tỉ cố định.");
    }
    const value = Rational.parse(tok.text);
    return sign === 1n ? value : value.neg();
  }

  parseAtom(): Expr {
    const t = this.next();
    if (t.type === "num") return num(Rational.parse(t.text));
    if (t.type === "lparen") {
      const inner = this.parseExpr();
      this.expect("rparen");
      return inner;
    }
    if (t.type === "bar") {
      this.barDepth++;
      const inner = this.parseExpr();
      this.barDepth--;
      this.expect("bar");
      return { kind: "abs", arg: inner };
    }
    if (t.type === "ident") {
      if (t.text === "sqrt" || t.text === "cbrt" || t.text === "Abs") {
        this.expect("lparen");
        const inner = this.parseExpr();
        this.expect("rparen");
        if (t.text === "Abs") return { kind: "abs", arg: inner };
        if (t.text === "sqrt") this.recordRadicand(inner);
        return { kind: "pow", base: inner,
                 exp: new Rational(1n, t.text === "sqrt" ? 2n : 3n) };
      }
      if (t.text === "x" || t.text === "t") {
        if (t.text !== this.varName) {
          throw new ToolError(
            "multiple_variables",
            `Phương trình chứa ẩn ${t.text} ngoài ẩn ${this.varName}.`);
        }
        return variable(t.text);
      }
      throw new ToolError(
        "unknown_symbol",
        `Ký hiệu chưa hỗ trợ: ${t.text}. Chỉ hỗ trợ ẩn x (hoặc t), ` +
        "sqrt, cbrt và trị tuyệt đối.");
    }
    throw new ToolError("parse_error", `Không đọc được tại: ${t.text}`);
  }
}

export function constantRational(e: Expr): Rational | null {
  switch (e.kind) {
    case "num": return e.value;
    case "add": {
      let sum = ZERO;
      for (const t of e.terms) {
        const v = constantRational(t);
        if (v === null) return null;
        sum = sum.add(v);
      }
      return sum;
    }
    case "mul": {
      let prod = ONE;
      for (const f of e.factors) {
        const v = constantRational(f);
        if (v === null) return null;
        prod = prod.mul(v);
      }
      return prod;
    }
    case "pow": {
      const base = constantRational(e.base);
      if (base === null || !e.exp.isInteger()) return null;
      if (base.isZero() && e.exp.sign() < 0) {
        throw new ToolError("divide_by_zero", "Chia cho 0.");
      }
      return base.pow(Number(e.exp.num));
    }
    default: return null;
  }
}

export function detectVariable(text: string): string {
  const hasT = /(?<![A-Za-z_])t(?![A-Za-z_])/.test(text);
  const hasX = /(?<![A-Za-z_])x(?![A-Za-z_])/.test(text);
  return hasT && !hasX ? "t" : "x";
}

function parseExpressionWithDomain(text: string, varName = "x"): {
  expr: Expr;
  rawDenominators: Expr[];
  rawRadicands: Expr[];
} {
  const { text: s } = preprocess(text);
  if (s.includes("__") || s.includes(";")) {
    throw new ToolError("unsafe_input", "Đầu vào chứa ký tự không được phép.");
  }
  const parser = new Parser(tokenize(s), varName);
  const expr = parser.parseExpr();
  if (parser.peek() !== undefined) {
    throw new ToolError("parse_error",
                        `Phần thừa không đọc được: ${parser.peek()!.text}`);
  }
  return {
    expr,
    rawDenominators: parser.rawDenominators,
    rawRadicands: parser.rawRadicands,
  };
}

export function parseExpression(text: string, varName = "x"): Expr {
  return parseExpressionWithDomain(text, varName).expr;
}

export interface ParsedEquation {
  lhs: Expr;
  rhs: Expr;
  variable: string;
  notes: string[];
  rawDenominators: Expr[];
  rawRadicands: Expr[];
}

export function parseEquation(text: string): ParsedEquation {
  const { text: s, notes } = preprocess(text);
  const parts = s.split("=");
  if (parts.length !== 2) {
    throw new ToolError("not_equation",
                        "Cần đúng một dấu bằng trong phương trình.");
  }
  const varName = detectVariable(s);
  const left = parseExpressionWithDomain(parts[0]!, varName);
  const right = parseExpressionWithDomain(parts[1]!, varName);
  const rawDenominators = [...left.rawDenominators];
  for (const d of right.rawDenominators) {
    if (!rawDenominators.some((x) => exprEquals(x, d))) rawDenominators.push(d);
  }
  const rawRadicands = [...left.rawRadicands];
  for (const r of right.rawRadicands) {
    if (!rawRadicands.some((x) => exprEquals(x, r))) rawRadicands.push(r);
  }
  return {
    lhs: left.expr,
    rhs: right.expr,
    variable: varName,
    notes,
    rawDenominators,
    rawRadicands,
  };
}

// ------------------------------------------------------------------ in ấn

function precedence(e: Expr): number {
  switch (e.kind) {
    case "add": return 1;
    case "mul": return 2;
    case "pow": return 3;
    default: return 4;
  }
}

export function exprToString(e: Expr): string {
  switch (e.kind) {
    case "num": return e.value.toString();
    case "var": return e.name;
    case "abs": return `Abs(${exprToString(e.arg)})`;
    case "pow": {
      const needsParens = precedence(e.base) < 3 ||
        (e.base.kind === "num" &&
         (e.base.value.sign() < 0 || !e.base.value.isInteger()));
      const base = needsParens
        ? `(${exprToString(e.base)})` : exprToString(e.base);
      if (e.exp.equals(new Rational(1n, 2n))) {
        return `sqrt(${exprToString(e.base)})`;
      }
      if (e.exp.equals(new Rational(1n, 3n))) {
        return `cbrt(${exprToString(e.base)})`;
      }
      const exp = e.exp.den === 1n ? `${e.exp.num}` : `(${e.exp.toString()})`;
      return `${base}^${exp}`;
    }
    case "add": {
      return e.terms.map((t, i) => {
        const s = exprToString(t);
        if (i === 0) return s;
        return s.startsWith("-") ? `- ${s.slice(1)}` : `+ ${s}`;
      }).join(" ");
    }
    case "mul": {
      // tách mẫu số: a * (b)^-1 -> a/b
      const numerator: Expr[] = [];
      const denominator: Expr[] = [];
      for (const f of e.factors) {
        if (f.kind === "pow" && f.exp.isInteger() && f.exp.sign() < 0) {
          denominator.push(f.exp.equals(Rational.of(-1)) ? f.base
            : { kind: "pow", base: f.base, exp: f.exp.neg() });
        } else numerator.push(f);
      }
      const renderFactors = (fs: Expr[]): string => {
        if (fs.length === 0) return "1";
        if (fs[0]?.kind === "num" && fs[0].value.equals(Rational.of(-1)) &&
            fs.length > 1) {
          const rest = renderFactors(fs.slice(1));
          return fs.length === 2 && precedence(fs[1]!) < 2
            ? `-(${exprToString(fs[1]!)})` : `-${rest}`;
        }
        return fs.map((f) => {
          const s = exprToString(f);
          return precedence(f) < 2 ? `(${s})` : s;
        }).join("*");
      };
      if (denominator.length === 0) return renderFactors(numerator);
      const den = renderFactors(denominator);
      return `${renderFactors(numerator)}/${
        denominator.length > 1 ? `(${den})` : den}`;
    }
  }
}

export function exprToLatex(e: Expr): string {
  switch (e.kind) {
    case "num": return e.value.toLatex();
    case "var": return e.name;
    case "abs": return `\\left|${exprToLatex(e.arg)}\\right|`;
    case "pow": {
      if (e.exp.equals(new Rational(1n, 2n))) {
        return `\\sqrt{${exprToLatex(e.base)}}`;
      }
      if (e.exp.equals(new Rational(1n, 3n))) {
        return `\\sqrt[3]{${exprToLatex(e.base)}}`;
      }
      const needsParens = precedence(e.base) < 3 ||
        (e.base.kind === "num" &&
         (e.base.value.sign() < 0 || !e.base.value.isInteger()));
      const base = needsParens
        ? `\\left(${exprToLatex(e.base)}\\right)` : exprToLatex(e.base);
      return `${base}^{${e.exp.toLatex()}}`;
    }
    case "add": {
      return e.terms.map((t, i) => {
        const s = exprToLatex(t);
        if (i === 0) return s;
        return s.startsWith("-") ? `- ${s.slice(1)}` : `+ ${s}`;
      }).join(" ");
    }
    case "mul": {
      const numerator: Expr[] = [];
      const denominator: Expr[] = [];
      for (const f of e.factors) {
        if (f.kind === "pow" && f.exp.isInteger() && f.exp.sign() < 0) {
          denominator.push(f.exp.equals(Rational.of(-1)) ? f.base
            : { kind: "pow", base: f.base, exp: f.exp.neg() });
        } else numerator.push(f);
      }
      const renderFactors = (fs: Expr[]): string => {
        if (fs.length === 0) return "1";
        if (fs[0]?.kind === "num" && fs[0].value.equals(Rational.of(-1)) &&
            fs.length > 1) {
          return `-${renderFactors(fs.slice(1))}`;
        }
        return fs.map((f) => {
          const s = exprToLatex(f);
          return precedence(f) < 2 ? `\\left(${s}\\right)` : s;
        }).join(" ");
      };
      if (denominator.length === 0) return renderFactors(numerator);
      return `\\frac{${renderFactors(numerator)}}{${renderFactors(denominator)}}`;
    }
  }
}

export function equationToString(lhs: Expr, rhs: Expr): string {
  return `${exprToString(lhs)} = ${exprToString(rhs)}`;
}
export function equationToLatex(lhs: Expr, rhs: Expr): string {
  return `${exprToLatex(lhs)} = ${exprToLatex(rhs)}`;
}
