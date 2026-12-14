import {
  solveEquation, callTool, TRUST_LABEL_VI, verifyNumericRoot,
} from "../src/index.ts";
import type { SolutionTrace } from "../src/solver.ts";
import type { StyleId, DetailLevel, TrustLabel } from "../src/settings.ts";

const API = "https://stream.heware.com/vung";
const $ = (id: string) => document.getElementById(id)!;
const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** In biểu thức dạng học sinh đọc: sqrt(x) thành √(x), x^2 thành x². */
export function prettyMath(s: string): string {
  let out = esc(s);
  // LaTeX thô lọt vào văn bản model/vết: dọn về ký hiệu học sinh đọc.
  out = out.replace(/\\left|\\right/g, "")
    .replace(/\\cdot/g, "·").replace(/\\ne\b/g, "≠")
    .replace(/\\ge\b/g, "≥").replace(/\\le\b/g, "≤")
    .replace(/\\emptyset/g, "∅").replace(/\\mathbb\{R\}/g, "ℝ")
    .replace(/\\\{/g, "{").replace(/\\\}/g, "}");
  for (let i = 0; i < 4; i++) {
    out = out.replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, "($1)/($2)")
      .replace(/\\sqrt\{([^{}]*)\}/g, "√($1)");
  }
  for (let i = 0; i < 4; i++) {
    out = out.replace(/Abs\(([^()]*)\)/g, "|$1|");
  }
  out = out.replace(/sqrt\(([^()]*)\)/g, "√($1)");
  out = out.replace(/cbrt\(([^()]*)\)/g, "∛($1)");
  out = out.replace(/\^\(([^()]*)\)/g, "<sup>$1</sup>");
  out = out.replace(/\^\{([^{}]*)\}/g, "<sup>$1</sup>");
  out = out.replace(/_\{([^{}]*)\}/g, "<sub>$1</sub>");
  out = out.replace(/\^(-?\d+)/g, "<sup>$1</sup>");
  out = out.replace(/\*/g, "·").replace(/(\d)·x/g, "$1x");
  out = out.replace(/!=/g, "≠")
    .replace(/&gt;=/g, "≥").replace(/&lt;=/g, "≤")
    .replace(/>=/g, "≥").replace(/<=/g, "≤");
  return out;
}

/** Bài giảng model hay viết markdown (**đậm**, # tiêu đề, - gạch đầu
 *  dòng, `mã`): render tối thiểu và an toàn thay vì hiện nguyên dấu
 *  sao. prettyMath chạy trước (nó đã escape HTML và đổi * thành ·)
 *  nên ** thành ·· rồi mới bọc <strong>. */
export function renderRich(text: string): string {
  let out = prettyMath(text);
  out = out.replace(/··([^·]+)··/g, "<strong>$1</strong>");
  out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
  out = out.split("\n").map((line) => {
    const h = line.match(/^\s*#{1,4}\s+(.*)$/);
    if (h) return `<strong>${h[1]}</strong>`;
    const li = line.match(/^\s*[-•]\s+(.*)$/);
    if (li) return `• ${li[1]}`;
    return line;
  }).join("\n");
  return out;
}

const EXAMPLES = [
  "x^4 - 5x^2 + 4 = 0",
  "sqrt(x + 2) = x",
  "8x^2 - 73x + 19 = 0",
  "(3x - 3)/(x - 1) = -4",
  "Một hình chữ nhật có chiều dài hơn chiều rộng 3 m, diện tích 40 m². Tính chiều rộng.",
  "x^3 + x + 1 = 0",
];

let currentTrace: SolutionTrace | null = null;
let currentProblem = "";
/** Nội dung ô đề mà lời giải/phương trình đã lập đang hiển thị ứng
 *  với; sửa đề khác đi thì ẩn ngay nội dung cũ (không để lời giải
 *  của đề trước nằm dưới đề mới). */
let displayedFor = "";
const explained = { inkling: "", muse: "" };
/** Tăng mỗi lần đổi đề: kết quả async của đề cũ bị bỏ, không ghi đè đề mới. */
let runSeq = 0;
interface WordContext { variable: string; conditions: string }
let pendingWord: WordContext | null = null;

function style(): StyleId {
  return ($("styleSel") as HTMLSelectElement).value as StyleId;
}
function detail(): DetailLevel {
  return ($("detailSel") as HTMLSelectElement).value as DetailLevel;
}
function setStatus(html: string): void {
  $("status").innerHTML = html;
}

function trustOf(trace: SolutionTrace): { label: TrustLabel; cls: string } {
  if (trace.status === "solved_exact" &&
      trace.verification.roots_checked_against_original) {
    return { label: "machine_verified", cls: "good" };
  }
  return { label: "unverified", cls: "bad" };
}

function answerText(trace: SolutionTrace): string {
  const sol = trace.solution;
  if (sol.type === "empty") return "Tập nghiệm: S = ∅ (vô nghiệm)";
  if (sol.type === "all_real") return "Tập nghiệm: S = ℝ (đúng với mọi số thực)";
  if (sol.type === "finite" && sol.roots.length > 0) {
    return `Tập nghiệm: S = {${sol.roots.map(prettyMath).join("; ")}}`;
  }
  return "Máy chưa kết luận được tập nghiệm của bài này.";
}

/** Dòng số liệu của bước bậc hai (Δ, Δ′, Viète) lấy từ detail của vết,
 *  để số model nhắc tới luôn có mặt trên màn hình, không phải số tự sinh. */
function deltaLine(s: SolutionTrace["steps"][number]): string {
  const d = s.detail ?? {};
  const parts: string[] = [];
  if (d.delta != null) parts.push(`Δ = ${prettyMath(String(d.delta))}`);
  if (d.delta_prime != null) {
    parts.push(`Δ′ = ${prettyMath(String(d.delta_prime))}`);
  }
  if (d.vieta?.sum != null && d.vieta?.product != null) {
    // Ẩn của bước này có thể là ẩn phụ (t = x^2): Viète phải ghi
    // t1/t2, không ghi cứng x1/x2 (Chi bắt 15/12/2026).
    const v = /^[a-zA-Z]$/.test(String(d.variable ?? ""))
      ? String(d.variable) : "x";
    parts.push(`theo Viète: ${v}<sub>1</sub> + ${v}<sub>2</sub> = ` +
      `${prettyMath(String(d.vieta.sum))}, ${v}<sub>1</sub>·${v}<sub>2</sub> = ` +
      `${prettyMath(String(d.vieta.product))}`);
  }
  return parts.length
    ? `<div class="just">${parts.join("; ")}.</div>` : "";
}

function renderSteps(trace: SolutionTrace): string {
  const st = style();
  const detailed = detail() === "detailed";
  const head: Record<StyleId, string> = {
    "vn-sgk": "<h4>Lời giải</h4>",
    "vn-bang": "<h4>Phân tích và lời giải</h4>",
    "us-balance": "<h4>Solution — one operation per line</h4>",
    "us-tiles": "<h4>Nhìn bằng mô hình, rồi viết bằng ký hiệu</h4>",
    "cn-chuan": "<h4>解：</h4>",
    "jp-tochu": "<h4>途中式 — từng bước trung gian</h4>",
  };
  let html = head[st];
  if (st === "vn-bang") {
    // Bảng là toàn bộ lời giải ở style này, không lặp lại danh sách bước.
    html += `<table class="bang"><tr><th>Bước</th><th>Biểu thức</th>` +
      (detailed ? `<th>Giải thích</th>` : "") + `</tr>` +
      trace.steps.map((s) =>
        `<tr><td>${prettyMath(s.title_vi)}</td><td class="math">${
          prettyMath(s.after ?? s.before ?? "")}</td>` +
        (detailed ? `<td>${prettyMath(s.justification_vi)}${
          s.conditions.length
            ? `<div class="cond">Điều kiện: ${
                s.conditions.map((c) => prettyMath(c)).join("; ")}</div>`
            : ""}</td>` : "") + `</tr>`).join("") +
      `</table>`;
    return html;
  }
  for (const s of trace.steps) {
    const eq = s.after ?? s.before;
    const just = detailed ? `<div class="just">${prettyMath(s.justification_vi)}</div>` : "";
    const cond = s.conditions.length
      ? `<div class="cond">Điều kiện: ${s.conditions.map((c) => prettyMath(c)).join("; ")}</div>`
      : "";
    if (st === "us-balance" || st === "jp-tochu") {
      html += `<div class="step"><div class="balance"><div class="side">
        ${eq ? `<div class="math">${prettyMath(eq)}</div>` : ""}
        </div><div class="why">${prettyMath(s.title_vi)}${
          detailed ? `<br>${prettyMath(s.justification_vi)}` : ""}</div></div>${cond}</div>`;
    } else if (st === "us-tiles") {
      html += `<div class="step"><h4><span class="n">${s.id}.</span> ${prettyMath(s.title_vi)}</h4>
        ${s.before ? `<div class="math">⚖ ${prettyMath(s.before)}</div>` : ""}
        ${s.after && s.after !== s.before ? `<div class="math">→ ${prettyMath(s.after)}</div>` : ""}
        ${just}${cond}</div>`;
    } else {
      // Bình phương hai vế là phép suy ra (⇒), không phải tương đương (⇔).
      const arrow = st !== "vn-sgk" ? ""
        : s.kind === "square_both_sides" ? "⇒ " : "⇔ ";
      html += `<div class="step"><h4><span class="n">${s.id}.</span> ${prettyMath(s.title_vi)}</h4>
        ${eq ? `<div class="math">${arrow}${prettyMath(eq)}</div>` : ""}
        ${deltaLine(s)}${just}${cond}</div>`;
    }
  }
  if (st === "cn-chuan") {
    html += `<div class="step"><div class="just">检验：thay các nghiệm vào phương trình gốc, kiểm tra điều kiện xác định.</div></div>`;
  }
  // Style Mỹ: bước "Thay nghiệm vào đề gốc" trong vết đã là dòng kiểm
  // tra cuối bài, không thêm dòng Check trùng nữa.
  return html;
}

function renderTrace(trace: SolutionTrace): void {
  currentTrace = trace;
  const card = $("solutionCard");
  card.classList.remove("hidden");
  const trust = trustOf(trace);
  const badge = $("trustBadge");
  badge.className = `badge ${trust.cls}`;
  badge.textContent = TRUST_LABEL_VI[trust.label];
  $("plan").innerHTML = prettyMath(trace.plan_vi);
  $("steps").innerHTML = renderSteps(trace);
  $("answer").innerHTML = answerText(trace);
  $("rejected").innerHTML = trace.solution.rejected.length
    ? `<div class="rejected">Nghiệm bị loại: ${trace.solution.rejected.map(
        (r) => `${prettyMath(r.root)} — ${esc(r.reason_vi)}`).join("; ")}</div>`
    : "";
  $("explainCols").classList.add("hidden");
  explained.inkling = "";
  explained.muse = "";
  for (const model of ["inkling", "muse"] as const) {
    $(`explain-${model}`).innerHTML = "";
    $(`qa-${model}`).innerHTML = "";
  }
}

/** Đổi đề: xoá ngay lời giải/bài giảng của đề cũ, không để nội dung cũ
 *  nằm dưới đề mới trong lúc chờ xử lý hay khi lỗi. */
function clearSolution(): void {
  currentTrace = null;
  displayedFor = "";
  $("solutionCard").classList.add("hidden");
  $("plan").textContent = "";
  $("steps").innerHTML = "";
  $("answer").innerHTML = "";
  $("rejected").innerHTML = "";
  $("explainCols").classList.add("hidden");
  explained.inkling = "";
  explained.muse = "";
  for (const model of ["inkling", "muse"] as const) {
    $(`explain-${model}`).innerHTML = "";
    $(`qa-${model}`).innerHTML = "";
  }
}

function isWordProblem(text: string): boolean {
  return !text.includes("=") || /[àáâãèéêìíòóôõùúýăđơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i
    .test(text.replace(/sqrt|cbrt/g, ""));
}

async function api(path: string, body: unknown): Promise<any> {
  let res: Response;
  // Model giảng có lượt kéo dài quá ngưỡng chờ của đường hầm, trình
  // duyệt báo Failed to fetch dù backend vẫn khoẻ: thử lại 1 lần.
  for (let attempt = 0; ; attempt++) {
    try {
      res = await fetch(`${API}${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      break;
    } catch {
      if (attempt >= 1) {
        // Không hiện lỗi kỹ thuật thô (TypeError: Failed to fetch).
        throw new Error("chưa kết nối được tới máy chủ giảng bài. " +
          "Em kiểm tra mạng rồi bấm thử lại nhé.");
      }
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(data.error ??
      "máy chủ giảng bài tạm thời không trả lời được. Em bấm thử lại sau ít phút nhé.");
  }
  return data;
}

/** Giá trị số của nghiệm dạng số nguyên/phân số đơn giản, để đối chiếu
 *  điều kiện bài lời văn; dạng căn trả null (không lọc tự động). */
function rootValue(root: string): number | null {
  const m = root.trim().match(/^(-?\d+(?:\.\d+)?)(?:\/(-?\d+(?:\.\d+)?))?$/);
  if (!m) return null;
  const v = Number(m[1]) / (m[2] ? Number(m[2]) : 1);
  return Number.isFinite(v) ? v : null;
}

/** Đối chiếu nghiệm với điều kiện đơn giản của bài lời văn (x > 0,
 *  x >= 2, x < 10, x != 1...) và trả lời trong ngữ cảnh bài toán. */
function applyWordContext(trace: SolutionTrace, ctx: WordContext): void {
  const conds = [...ctx.conditions.matchAll(
    /x\s*(>=|<=|>|<|!=|≠|≥|≤)\s*(-?\d+(?:[.,]\d+)?)/g)]
    .map((m) => ({ op: m[1]!, value: Number(m[2]!.replace(",", ".")) }));
  if (trace.solution.type !== "finite" || conds.length === 0) return;
  const kept: string[] = [];
  const dropped: string[] = [];
  for (const root of trace.solution.roots) {
    const v = rootValue(root);
    const ok = v === null || conds.every(({ op, value }) =>
      op === ">" ? v > value : op === "<" ? v < value
      : op === ">=" || op === "≥" ? v >= value
      : op === "<=" || op === "≤" ? v <= value
      : v !== value);
    (ok ? kept : dropped).push(root);
  }
  if (dropped.length === 0 && kept.length === 0) return;
  const condText = conds.map(({ op, value }) => `x ${op} ${value}`).join(", ");
  let html = `<div class="just">Đối chiếu điều kiện bài toán (${esc(condText)}): ` +
    (dropped.length
      ? `loại ${dropped.map(prettyMath).join(", ")} vì không thỏa điều kiện. `
      : "mọi nghiệm đều thỏa điều kiện. ");
  if (kept.length > 0) {
    // variable dạng "chiều rộng (m)": tách tên đại lượng và đơn vị để
    // đáp số đọc là "chiều rộng = 5 m", số lớn viết 500.000 đồng.
    const m = (ctx.variable || "x").match(/^(.*?)\s*\(([^()]*)\)\s*$/);
    const name = m ? m[1]! : (ctx.variable || "x");
    const unit = m ? ` ${m[2]}` : "";
    const fmt = (r: string) => /^-?\d{5,}$/.test(r.trim())
      ? r.trim().replace(/\B(?=(\d{3})+(?!\d))/g, ".")
      : prettyMath(r);
    html += `<b>Đáp số theo đề bài: ${esc(name)} = ` +
      `${kept.map(fmt).join(" hoặc ")}${esc(unit)}</b>`;
  } else {
    html += `<b>Không nghiệm nào thỏa điều kiện, bài toán không có đáp số.</b>`;
  }
  $("answer").innerHTML += html + `</div>`;
}

async function solveCurrent(equation: string,
    word: WordContext | null = null): Promise<void> {
  const seq = ++runSeq;
  currentProblem = equation;
  const trace = solveEquation(equation);
  renderTrace(trace);
  if (word) applyWordContext(trace, word);
  if (trace.status === "solved_partial" || trace.status === "unsupported" ||
      trace.status === "error") {
    await llmAttempt(equation, trace, seq);
  }
}

/** Bài máy không giải trọn: LLM bộc lộ đang thử giải, nghiệm ứng viên
 *  được kiểm chứng bằng tool tất định ngay tại trình duyệt. */
async function llmAttempt(equation: string, trace: SolutionTrace,
    seq: number): Promise<void> {
  setStatus(`<span class="spin"></span> Bài này ngoài phạm vi máy giải trọn. ` +
    `Model đang thử giải (tối đa 3 lần thử, có thể mất khoảng 1 phút) ` +
    `và nói rõ là đang thử; nghiệm chỉ công bố sau khi kiểm chứng.`);
  try {
    const data = await api("/attempt", { equation });
    if (seq !== runSeq) return; // đã đổi đề, bỏ kết quả của đề cũ
    const roots: string[] = (data.roots ?? [])
      .map((r: string) => String(r).replace(/\/1$/, ""));
    let verified: string[] = [];
    if (roots.length > 0) {
      const check = callTool("verify", {
        mode: "roots", equation, roots,
      }) as any;
      if (check.ok) {
        verified = roots.filter((_, i) => check.roots?.[i]?.accepted);
      }
      // Parser chính từ chối dạng mũ/lượng giác (2^x=8, sin(x)=0) nên
      // verify ở trên không chạy được: thay số trực tiếp để kiểm chứng.
      if (verified.length === 0) {
        verified = roots.filter((r) => verifyNumericRoot(equation, r));
      }
      verified = [...new Set(verified)];
    }
    const badge = $("trustBadge");
    if (verified.length > 0) {
      badge.className = "badge warn";
      badge.textContent = TRUST_LABEL_VI.llm_attempt_roots_verified;
      const fmtRoot = (r: string) =>
        /^-?\d+\.\d{3,}$/.test(r.trim()) ? `≈ ${prettyMath(r)}` : prettyMath(r);
      $("answer").innerHTML =
        `Nghiệm đã kiểm chứng: S ⊇ {${verified.map(fmtRoot).join("; ")}} ` +
        `<span class="small">(chưa chắc đủ nghiệm)</span>`;
    } else {
      badge.className = "badge bad";
      badge.textContent = TRUST_LABEL_VI.unverified;
      $("answer").textContent =
        "Model đã thử nhưng chưa tìm được nghiệm qua được kiểm chứng.";
    }
    $("plan").innerHTML = prettyMath(
      `${trace.plan_vi} Cách thử của model: ${data.explanation ?? ""}`);
    setStatus("");
  } catch (e) {
    if (seq !== runSeq) return;
    setStatus(`Chưa gọi được model để thử giải: ` +
      `${esc(e instanceof Error ? e.message : "lỗi không rõ")}. ` +
      `Phần máy giải ở trên vẫn đúng trong phạm vi của nó; em bấm Giải lại để thử lại.`);
  }
}

async function explainBoth(): Promise<void> {
  if (!currentTrace) return;
  const seq = runSeq;
  const trace = currentTrace;
  $("explainCols").classList.remove("hidden");
  for (const model of ["inkling", "muse"] as const) {
    $(`explain-${model}`).innerHTML = `<span class="spin"></span> Đang giảng…`;
  }
  const jobs = (["inkling", "muse"] as const).map(async (model) => {
    try {
      const data = await api("/explain", {
        model, trace, style: style(), detail: detail(),
      });
      if (seq !== runSeq) return;
      if (!String(data.text ?? "").trim()) {
        throw new Error("model trả về bài giảng trống.");
      }
      explained[model] = data.text;
      $(`explain-${model}`).innerHTML = renderRich(data.text);
      if (model === "muse" && data.actual_model) {
        $("museSub").textContent =
          `Qua backend của Ku, không cần tài khoản · model thực tế: ${data.actual_model}`;
      }
    } catch (e) {
      if (seq !== runSeq) return;
      $(`explain-${model}`).textContent =
        `Chưa gọi được model này: ` +
        `${e instanceof Error ? e.message : "lỗi không rõ"} ` +
        `Em bấm “Giảng bài bằng 2 model” để thử lại.`;
    }
  });
  await Promise.all(jobs);
}

async function ask(model: "inkling" | "muse"): Promise<void> {
  const input = $(`ask-${model}`) as HTMLInputElement;
  const question = input.value.trim();
  const box = $(`qa-${model}`);
  if (!question) {
    box.innerHTML += `<div class="qa">Em nhập câu hỏi trước rồi bấm Hỏi nhé.</div>`;
    input.focus();
    return;
  }
  if (!currentTrace) return;
  const seq = runSeq;
  const trace = currentTrace;
  input.value = "";
  box.innerHTML += `<div class="qa"><b>Em hỏi:</b> ${esc(question)}\n<span class="spin"></span></div>`;
  const entry = box.lastElementChild!;
  try {
    const data = await api("/ask", {
      model, trace, explanation: explained[model], question,
      style: style(), detail: detail(),
    });
    if (seq !== runSeq) return;
    entry.innerHTML =
      `<b>Em hỏi:</b> ${esc(question)}\n${renderRich(data.text)}`;
  } catch (e) {
    if (seq !== runSeq) return;
    entry.innerHTML =
      `<b>Em hỏi:</b> ${esc(question)}\nChưa gọi được model: ` +
      `${esc(e instanceof Error ? e.message : "lỗi không rõ")}`;
  }
}

async function onSolve(): Promise<void> {
  const text = ($("problem") as HTMLTextAreaElement).value.trim();
  if (!text) {
    runSeq++;
    clearSolution();
    setStatus("Em nhập đề bài trước rồi bấm Giải nhé.");
    ($("problem") as HTMLTextAreaElement).focus();
    return;
  }
  // Chuỗi rác ngắn không có dấu bằng không phải bài lời văn.
  const wordCount = text.split(/\s+/).filter((w) => /[a-zà-ỹ]/i.test(w)).length;
  if (!text.includes("=") && wordCount < 4) {
    runSeq++;
    clearSolution();
    setStatus("Đề chưa rõ: em nhập một phương trình có dấu bằng " +
      "(ví dụ x^2 - 5x + 6 = 0) hoặc một bài toán có lời văn đầy đủ nhé.");
    return;
  }
  const seq = ++runSeq;
  clearSolution();
  displayedFor = text;
  pendingWord = null;
  $("modelBox").classList.add("hidden");
  if (isWordProblem(text)) {
    setStatus(`<span class="spin"></span> Đang lập phương trình từ bài lời văn…`);
    try {
      const data = await api("/model", { problem: text });
      if (seq !== runSeq) return;
      pendingWord = {
        variable: String(data.variable ?? "x"),
        conditions: String(data.conditions ?? ""),
      };
      $("modelInfo").innerHTML =
        data.reasoning ? esc(data.reasoning) : "";
      ($("modelVar") as HTMLTextAreaElement).value = pendingWord.variable;
      ($("modelCond") as HTMLTextAreaElement).value = pendingWord.conditions;
      ($("modelEq") as HTMLTextAreaElement).value = data.equation ?? "";
      $("modelBox").classList.remove("hidden");
      setStatus("");
    } catch (e) {
      if (seq !== runSeq) return;
      setStatus(`Chưa lập được phương trình: ` +
        `${esc(e instanceof Error ? e.message : "lỗi không rõ")}`);
    }
    return;
  }
  setStatus("");
  await solveCurrent(text);
}

function init(): void {
  const chips = $("examples");
  for (const ex of EXAMPLES) {
    const b = document.createElement("button");
    b.className = "chip";
    b.textContent = ex.length > 42 ? ex.slice(0, 42) + "…" : ex;
    b.title = ex;
    b.onclick = () => {
      ($("problem") as HTMLTextAreaElement).value = ex;
      void onSolve();
    };
    chips.appendChild(b);
  }
  $("solveBtn").onclick = () => void onSolve();
  // Sửa đề mà chưa bấm Giải: ẩn ngay lời giải/bài giảng/phương trình
  // đã lập của đề cũ và huỷ kết quả async đang chờ, không để nội
  // dung cũ hiện dưới đề mới (Chi hỏi 15/12/2026: đây là lỗi, không
  // phải chủ đích).
  ($("problem") as HTMLTextAreaElement).addEventListener("input", (e) => {
    const text = (e.target as HTMLTextAreaElement).value.trim();
    if (!displayedFor || text === displayedFor) return;
    runSeq++;
    clearSolution();
    pendingWord = null;
    $("modelBox").classList.add("hidden");
    setStatus("Đề đã sửa nên lời giải của đề trước đã ẩn. " +
      "Em bấm Giải để giải đề mới nhé.");
  });
  for (const id of ["modelVar", "modelCond", "modelEq"]) {
    $(id).addEventListener("input", () => {
      if ($("solutionCard").classList.contains("hidden")) return;
      runSeq++;
      const keep = displayedFor;
      clearSolution();
      displayedFor = keep;
      setStatus("Ẩn, điều kiện hoặc phương trình đã sửa nên lời giải " +
        "cũ đã ẩn. Em bấm “Đúng rồi, giải phương trình này” để giải lại nhé.");
    });
  }
  $("confirmModelBtn").onclick = () => {
    const eq = ($("modelEq") as HTMLTextAreaElement).value.trim();
    if (!eq) {
      setStatus("Phương trình đã lập đang trống, em nhập phương trình rồi mới giải nhé.");
      return;
    }
    // Ẩn và điều kiện lấy từ ô sửa được, không lấy bản model lập ban đầu.
    pendingWord = {
      variable: ($("modelVar") as HTMLTextAreaElement).value.trim() || "x",
      conditions: ($("modelCond") as HTMLTextAreaElement).value.trim(),
    };
    void solveCurrent(eq, pendingWord);
  };
  $("explainBtn").onclick = () => void explainBoth();
  document.querySelectorAll("[data-ask]").forEach((el) => {
    (el as HTMLButtonElement).onclick = () =>
      void ask((el as HTMLElement).dataset.ask as "inkling" | "muse");
  });
  for (const id of ["styleSel", "detailSel"]) {
    $(id).onchange = () => {
      if (currentTrace) $("steps").innerHTML = renderSteps(currentTrace);
    };
  }
  // Phụ đề cột Muse ghi model thực tế ngay từ đầu, lấy từ backend
  // để không lệch khi đổi model; chữ tĩnh trong HTML là dự phòng.
  fetch(`${API}/health`).then((r) => r.json()).then((d) => {
    if (d.muse_actual_model) {
      $("museSub").textContent =
        `Qua backend của Ku, không cần tài khoản · model thực tế: ${d.muse_actual_model}`;
    }
  }).catch(() => { /* giữ phụ đề tĩnh */ });
  ($("problem") as HTMLTextAreaElement).value = EXAMPLES[0]!;
  void onSolve();
}

init();
