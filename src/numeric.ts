/** Đánh giá số an toàn cho kiểm chứng nghiệm ngoài phạm vi máy giải:
 *  phương trình mũ/lượng giác (2^x = 8, sin(x) = 0) mà parser chính
 *  từ chối vẫn thay nghiệm ứng viên vào được bằng số. Chỉ là kiểm
 *  chứng thay số, không phải giải: nghiệm đúng vẫn chưa chắc đủ. */

const FUNCS: Record<string, (v: number) => number> = {
  sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs,
  sin: Math.sin, cos: Math.cos, tan: Math.tan,
  ln: Math.log, log: Math.log10, exp: Math.exp,
};

interface Tok { kind: "num" | "name" | "op"; value: string }

function tokenize(s: string): Tok[] | null {
  const toks: Tok[] = [];
  let i = 0;
  const src = s.replace(/,/g, ".").replace(/π/g, "pi")
    .replace(/√/g, "sqrt").replace(/∛/g, "cbrt");
  while (i < src.length) {
    const c = src[i]!;
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9.]/.test(c)) {
      const m = src.slice(i).match(/^\d+(?:\.\d+)?|^\.\d+/);
      if (!m) return null;
      toks.push({ kind: "num", value: m[0] });
      i += m[0].length;
      continue;
    }
    if (/[a-zA-Z]/.test(c)) {
      const m = src.slice(i).match(/^[a-zA-Z]+/)!;
      toks.push({ kind: "name", value: m[0].toLowerCase() });
      i += m[0].length;
      continue;
    }
    if ("+-*/^()|".includes(c)) {
      toks.push({ kind: "op", value: c });
      i++;
      continue;
    }
    return null;
  }
  return toks;
}

/** Giá trị số của biểu thức tại x cho trước; null nếu không tính được. */
export function evalNumeric(expr: string, x: number | null = null):
    number | null {
  const toks = tokenize(expr);
  if (!toks || toks.length === 0) return null;
  let pos = 0;
  const peek = () => toks[pos];
  const eat = (v: string) => {
    if (peek()?.value === v) { pos++; return true; }
    return false;
  };

  function parseExpr(): number | null {
    let v = parseTerm();
    if (v === null) return null;
    for (;;) {
      if (eat("+")) { const r = parseTerm(); if (r === null) return null; v += r; }
      else if (eat("-")) { const r = parseTerm(); if (r === null) return null; v -= r; }
      else return v;
    }
  }
  function parseTerm(): number | null {
    let v = parseFactor();
    if (v === null) return null;
    for (;;) {
      if (eat("*")) { const r = parseFactor(); if (r === null) return null; v *= r; }
      else if (eat("/")) { const r = parseFactor(); if (r === null || r === 0) return null; v /= r; }
      else if (peek() && (peek()!.kind !== "op" || peek()!.value === "(" ||
               peek()!.value === "|")) {
        // Nhân ngầm: 2x, 2(x+1), (x-1)(x+1), 2sqrt(3)
        const r = parseFactor();
        if (r === null) return null;
        v *= r;
      } else return v;
    }
  }
  function parseFactor(): number | null {
    if (eat("-")) { const v = parseFactor(); return v === null ? null : -v; }
    if (eat("+")) return parseFactor();
    const base = parseAtom();
    if (base === null) return null;
    if (eat("^")) {
      const ex = parseFactor();
      if (ex === null) return null;
      return Math.pow(base, ex);
    }
    return base;
  }
  function parseAtom(): number | null {
    const t = peek();
    if (!t) return null;
    if (t.kind === "num") { pos++; return Number(t.value); }
    if (t.value === "(" || t.value === "|") {
      const close = t.value === "(" ? ")" : "|";
      pos++;
      const v = parseExpr();
      if (v === null || !eat(close)) return null;
      return close === "|" ? Math.abs(v) : v;
    }
    if (t.kind === "name") {
      pos++;
      if (t.value === "x" || t.value === "t") return x;
      if (t.value === "pi") return Math.PI;
      if (t.value === "e") return Math.E;
      const fn = FUNCS[t.value];
      if (!fn) return null;
      if (!eat("(")) return null;
      const v = parseExpr();
      if (v === null || !eat(")")) return null;
      return fn(v);
    }
    return null;
  }

  const v = parseExpr();
  if (v === null || pos !== toks.length || !Number.isFinite(v)) return null;
  return v;
}

/** Thay nghiệm ứng viên (dạng biểu thức hằng) vào phương trình gốc
 *  bằng số. true chỉ khi hai vế bằng nhau trong sai số tương đối. */
export function verifyNumericRoot(equation: string, rootExpr: string):
    boolean {
  const rootVal = evalNumeric(rootExpr);
  if (rootVal === null) return false;
  // Tách dấu bằng ở cấp ngoài cùng (không nằm trong ngoặc).
  let depth = 0;
  let eqAt = -1;
  for (let i = 0; i < equation.length; i++) {
    const c = equation[i]!;
    if (c === "(" || c === "|") depth++;
    else if (c === ")" || c === "|") depth--;
    else if (c === "=" && depth === 0) { eqAt = i; break; }
  }
  if (eqAt < 0) return false;
  const lhs = evalNumeric(equation.slice(0, eqAt), rootVal);
  const rhs = evalNumeric(equation.slice(eqAt + 1), rootVal);
  if (lhs === null || rhs === null) return false;
  const scale = Math.max(1, Math.abs(lhs), Math.abs(rhs));
  return Math.abs(lhs - rhs) <= 1e-6 * scale;
}

/** Sắp xếp nghiệm tăng dần theo giá trị số; nghiệm không tính được
 *  giá trị giữ nguyên thứ tự tương đối ở cuối. */
export function sortRoots(roots: string[]): string[] {
  return roots
    .map((r, i) => ({ r, i, v: evalNumeric(r) }))
    .sort((a, b) => {
      if (a.v === null && b.v === null) return a.i - b.i;
      if (a.v === null) return 1;
      if (b.v === null) return -1;
      return a.v - b.v || a.i - b.i;
    })
    .map((e) => e.r);
}
