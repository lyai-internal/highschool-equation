import { solveEquation, callTool, TRUST_LABEL_VI } from "../src/index.ts";
import type { SolutionTrace } from "../src/solver.ts";
import type { StyleId, DetailLevel, TrustLabel } from "../src/settings.ts";

const API = "https://stream.heware.com/vung";
const $ = (id: string) => document.getElementById(id)!;
const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** In biểu thức dạng học sinh đọc: sqrt(x) thành √(x), x^2 thành x². */
export function prettyMath(s: string): string {
  let out = esc(s);
  out = out.replace(/sqrt\(([^()]*)\)/g, "√($1)");
  out = out.replace(/cbrt\(([^()]*)\)/g, "∛($1)");
  out = out.replace(/\^\(([^()]*)\)/g, "<sup>$1</sup>");
  out = out.replace(/\^(-?\d+)/g, "<sup>$1</sup>");
  out = out.replace(/\*/g, "·");
  out = out.replace(/!=/g, "≠")
    .replace(/&gt;=/g, "≥").replace(/&lt;=/g, "≤")
    .replace(/>=/g, "≥").replace(/<=/g, "≤");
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
const explained = { inkling: "", muse: "" };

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
    html += `<table class="bang"><tr><th>Bước</th><th>Biểu thức</th></tr>` +
      trace.steps.map((s) =>
        `<tr><td>${prettyMath(s.title_vi)}</td><td class="math">${
          prettyMath(s.after ?? s.before ?? "")}</td></tr>`).join("") +
      `</table>`;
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
      html += `<div class="step"><h4><span class="n">${s.id}.</span> ${prettyMath(s.title_vi)}</h4>
        ${eq ? `<div class="math">${st === "vn-sgk" ? "⇔ " : ""}${prettyMath(eq)}</div>` : ""}
        ${just}${cond}</div>`;
    }
  }
  if (st === "cn-chuan") {
    html += `<div class="step"><div class="just">检验：thay các nghiệm vào phương trình gốc, kiểm tra điều kiện xác định.</div></div>`;
  }
  if (st === "us-balance") {
    html += `<div class="step"><div class="just">Check: substitute each root back into the original equation.</div></div>`;
  }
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
  $("plan").textContent = trace.plan_vi;
  $("steps").innerHTML = renderSteps(trace);
  $("answer").innerHTML = answerText(trace);
  $("rejected").innerHTML = trace.solution.rejected.length
    ? `<div class="rejected">Nghiệm bị loại: ${trace.solution.rejected.map(
        (r) => `${prettyMath(r.root)} — ${esc(r.reason_vi)}`).join("; ")}</div>`
    : "";
  $("explainCols").classList.add("hidden");
  explained.inkling = "";
  explained.muse = "";
}

function isWordProblem(text: string): boolean {
  return !text.includes("=") || /[àáâãèéêìíòóôõùúýăđơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i
    .test(text.replace(/sqrt|cbrt/g, ""));
}

async function api(path: string, body: unknown): Promise<any> {
  const res = await fetch(`${API}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Backend trả lỗi ${res.status}`);
  return data;
}

async function solveCurrent(equation: string): Promise<void> {
  currentProblem = equation;
  const trace = solveEquation(equation);
  renderTrace(trace);
  if (trace.status === "solved_partial" || trace.status === "unsupported" ||
      trace.status === "error") {
    await llmAttempt(equation, trace);
  }
}

/** Bài máy không giải trọn: LLM bộc lộ đang thử giải, nghiệm ứng viên
 *  được kiểm chứng bằng tool tất định ngay tại trình duyệt. */
async function llmAttempt(equation: string, trace: SolutionTrace): Promise<void> {
  setStatus(`<span class="spin"></span> Bài này ngoài phạm vi máy giải trọn. ` +
    `Model sẽ thử giải và nói rõ là đang thử; nghiệm chỉ công bố sau khi kiểm chứng.`);
  try {
    const data = await api("/attempt", { equation });
    const roots: string[] = data.roots ?? [];
    let verified: string[] = [];
    if (roots.length > 0) {
      const check = callTool("verify", {
        mode: "roots", equation, roots,
      }) as any;
      if (check.ok) {
        verified = roots.filter((_, i) => check.results?.[i]?.accepted);
      }
    }
    const badge = $("trustBadge");
    if (verified.length > 0) {
      badge.className = "badge warn";
      badge.textContent = TRUST_LABEL_VI.llm_attempt_roots_verified;
      $("answer").innerHTML =
        `Nghiệm đã kiểm chứng: S ⊇ {${verified.map(prettyMath).join("; ")}} ` +
        `<span class="small">(chưa chắc đủ nghiệm)</span>`;
    } else {
      badge.className = "badge bad";
      badge.textContent = TRUST_LABEL_VI.unverified;
      $("answer").textContent =
        "Model đã thử nhưng chưa tìm được nghiệm qua được kiểm chứng.";
    }
    $("plan").textContent =
      `${trace.plan_vi} Cách thử của model: ${data.explanation ?? ""}`;
    setStatus("");
  } catch (e) {
    setStatus(`Không gọi được backend để thử giải: ${esc(String(e))}. ` +
      `Phần máy giải ở trên vẫn đúng trong phạm vi của nó.`);
  }
}

async function explainBoth(): Promise<void> {
  if (!currentTrace) return;
  $("explainCols").classList.remove("hidden");
  for (const model of ["inkling", "muse"] as const) {
    $(`explain-${model}`).innerHTML = `<span class="spin"></span> Đang giảng…`;
  }
  const jobs = (["inkling", "muse"] as const).map(async (model) => {
    try {
      const data = await api("/explain", {
        model, trace: currentTrace, style: style(), detail: detail(),
      });
      explained[model] = data.text;
      $(`explain-${model}`).textContent = data.text;
      if (model === "muse" && data.actual_model) {
        $("museSub").textContent =
          `Qua backend của Ku, không cần tài khoản · model thực tế: ${data.actual_model}`;
      }
    } catch (e) {
      $(`explain-${model}`).textContent =
        `Chưa gọi được model này: ${String(e)}`;
    }
  });
  await Promise.all(jobs);
}

async function ask(model: "inkling" | "muse"): Promise<void> {
  const input = $(`ask-${model}`) as HTMLInputElement;
  const question = input.value.trim();
  if (!question || !currentTrace) return;
  input.value = "";
  const box = $(`qa-${model}`);
  box.innerHTML += `<div class="qa"><b>Em hỏi:</b> ${esc(question)}\n<span class="spin"></span></div>`;
  try {
    const data = await api("/ask", {
      model, trace: currentTrace, explanation: explained[model], question,
      style: style(), detail: detail(),
    });
    box.lastElementChild!.innerHTML =
      `<b>Em hỏi:</b> ${esc(question)}\n${esc(data.text)}`;
  } catch (e) {
    box.lastElementChild!.innerHTML =
      `<b>Em hỏi:</b> ${esc(question)}\nChưa gọi được model: ${esc(String(e))}`;
  }
}

async function onSolve(): Promise<void> {
  const text = ($("problem") as HTMLTextAreaElement).value.trim();
  if (!text) return;
  $("modelBox").classList.add("hidden");
  if (isWordProblem(text)) {
    setStatus(`<span class="spin"></span> Đang lập phương trình từ bài lời văn…`);
    try {
      const data = await api("/model", { problem: text });
      $("modelInfo").innerHTML =
        `Gọi ẩn: ${esc(data.variable ?? "x")}` +
        (data.conditions ? `<br>Điều kiện: ${esc(data.conditions)}` : "") +
        (data.reasoning ? `<br>${esc(data.reasoning)}` : "");
      ($("modelEq") as HTMLTextAreaElement).value = data.equation ?? "";
      $("modelBox").classList.remove("hidden");
      setStatus("");
    } catch (e) {
      setStatus(`Không lập được phương trình: ${esc(String(e))}`);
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
  $("confirmModelBtn").onclick = () => {
    const eq = ($("modelEq") as HTMLTextAreaElement).value.trim();
    if (eq) void solveCurrent(eq);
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
  ($("problem") as HTMLTextAreaElement).value = EXAMPLES[0]!;
  void onSolve();
}

init();
