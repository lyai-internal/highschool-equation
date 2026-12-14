// Backend vung.daydemy.com: chỉ phục vụ khi cần LLM (cài đặt 5A).
// Bài máy giải được chạy hoàn toàn ở trình duyệt, không chạm backend.
// - inkling: Inkling 2 Mini free qua Tinker (helper Python ngoài repo,
//   repo cấm Python; đường dẫn qua biến VUNG_INKLING_HELPER).
// - muse: qua backend VM của Ku (cài đặt 6A). Chưa có API Muse Spark
//   công khai cho backend này nên tạm gọi DeepSeek V4 Flash qua ckey;
//   response luôn kèm actual_model để UI ghi rõ model thực tế.
import http from "node:http";
import fs from "node:fs";
import crypto from "node:crypto";
import { spawn } from "node:child_process";

const PORT = Number(process.env.VUNG_PORT || 8910);
const INKLING_HELPER = process.env.VUNG_INKLING_HELPER ||
  "/home/hatch/workspace/highschool-equation-backend/inkling.py";
const INKLING_PYTHON = process.env.VUNG_INKLING_PYTHON ||
  "/home/hatch/.venvs/tinker-venv/bin/python";
const CKEY_HELPER = "/home/hatch/workspace/custom-connectors/custom.ckey/bin/ckey.py";
const MUSE_MODEL = process.env.VUNG_MUSE_MODEL || "anhyeu00m/deepseek-v4-flash";

const STYLE_VI = {
  "vn-sgk": "sách giáo khoa Việt Nam: Lời giải, gọi ẩn kèm đơn vị, điều kiện, theo đề bài ta có phương trình, chuỗi biến đổi tương đương, đối chiếu điều kiện, Vậy và đáp số",
  "vn-bang": "bảng phân tích Việt Nam: lập bảng các đại lượng rồi mới giải",
  "us-balance": "Mỹ cân bằng: mỗi phép biến đổi một dòng, căn dấu bằng, ghi lý do bên phải, cuối bài kiểm tra bằng cách thay nghiệm",
  "us-tiles": "Mỹ trực quan: mô tả mô hình cân hoặc thẻ đại số trước ký hiệu",
  "cn-chuan": "Trung Quốc chuẩn điểm số: mở đầu Giải, mỗi biến đổi một dòng theo thứ tự cố định, ghi a b c và biệt thức trước công thức, nghiệm x1 x2, cuối bài có câu kiểm nghiệm và đáp kèm đơn vị",
  "jp-tochu": "Nhật Bản vở ghi: chép lại đề, căn dấu bằng theo cột dọc, mỗi biến đổi một dòng, ghi chú nhỏ bên phải, đáp số bằng câu đầy đủ kèm đơn vị",
};

function run(cmd, args, input, timeoutMs) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    const timer = setTimeout(() => { p.kill("SIGKILL"); reject(new Error("timeout")); }, timeoutMs);
    p.stdout.on("data", (d) => { out += d; });
    p.stderr.on("data", (d) => { err += d; });
    p.on("error", (e) => { clearTimeout(timer); reject(e); });
    p.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(out);
      else reject(new Error(`${cmd} exit ${code}: ${err.slice(-400)}`));
    });
    p.stdin.end(input);
  });
}

async function callInkling(system, user, temperature = 0, maxTokens = 2048) {
  const out = await run(INKLING_PYTHON, [INKLING_HELPER],
    JSON.stringify({ system, user, temperature, max_tokens: maxTokens }),
    180000);
  if (!out.trim()) throw new Error("Inkling không trả nội dung");
  return { text: out.trim(), actual_model: "Inkling 2 Mini (free, Tinker)" };
}

/** Bài giảng trống hoặc cụt giữa câu (không kết thúc bằng dấu câu)
 *  thì thử lại một lần với yêu cầu ngắn hơn; vẫn hỏng thì báo lỗi rõ
 *  để giao diện hiện thông báo + nút thử lại, không để panel trống. */
function looksTruncated(text) {
  // Bỏ dấu markdown đóng (**...**, `...`) trước khi xét ký tự cuối,
  // và tập nghiệm kết thúc bằng } là câu hoàn chỉnh, không phải cụt
  // (Chi đo giảng Inkling ~65s/lượt 15/12/2026: nghi thử lại oan).
  const t = text.trim().replace(/(\*\*|__|`)+$/, "").trimEnd();
  return t.length > 0 && !/[.!?…:;)\]}”’]$/.test(t);
}

async function callModelChecked(model, system, user) {
  let lastErr;
  const started = Date.now();
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      // Inkling nghĩ nội bộ trong cùng ngân sách token: 2048 hay hết
      // trước khi ra text (đo 15/12/2026: lượt 1 rỗng sau 41,5s, thử
      // lại vẫn cụt, tổng 74s). Giảng bài cho 4096 + yêu cầu ngắn gọn
      // trong system prompt thì 1 lượt ~19s trọn vẹn.
      const r = await callModel(model, system,
        attempt === 0 ? user
          : `${user}\nLưu ý: lần trước bài giảng bị trống hoặc cụt. ` +
            `Hãy giảng ngắn gọn hơn, mỗi bước tối đa 2 câu, ` +
            `và kết thúc bằng một câu kết luận hoàn chỉnh.`,
        0, model === "inkling" ? 4096 : undefined);
      if (!r.text.trim()) throw new Error("model trả bài giảng trống");
      const elapsed_ms = Date.now() - started;
      console.log(`[vung] ${model} attempt=${attempt + 1} ` +
        `elapsed_ms=${elapsed_ms} chars=${r.text.length} ` +
        `truncated=${looksTruncated(r.text)}`);
      if (!looksTruncated(r.text)) {
        return { ...r, attempts: attempt + 1, elapsed_ms };
      }
      lastErr = new Error("bài giảng bị cụt giữa câu");
      if (attempt === 1) {
        return { ...r, attempts: attempt + 1, elapsed_ms,
          text: `${r.text.trim()}\n\n(Bài giảng bị dừng ` +
          `giữa chừng. Em bấm “Giảng bài bằng 2 model” để nghe lại ` +
          `bản đầy đủ nhé.)` };
      }
    } catch (e) {
      console.log(`[vung] ${model} attempt=${attempt + 1} ` +
        `elapsed_ms=${Date.now() - started} lỗi: ` +
        String(e.message ?? e).slice(0, 200));
      lastErr = e;
    }
  }
  throw lastErr;
}

async function callMuse(system, user, temperature = 0) {
  // Helper ckey ép response_format json_object: yêu cầu model gói
  // câu trả lời vào trường "text" rồi bóc ra, tránh vọng lại đề.
  const sys = `${system}\nTrả lời duy nhất một JSON dạng {"text": "toàn bộ câu trả lời của bạn"}.`;
  const out = await run("python3", [CKEY_HELPER, "chat-completions",
    "--model", MUSE_MODEL, "--system-prompt", sys,
    "--user-json", user,
    "--temperature", String(temperature), "--max-tokens", "2048",
    "--timeout", "180"], "", 200000);
  const data = JSON.parse(out);
  const content = data.choices?.[0]?.message?.content ?? "";
  let text = content;
  try {
    const parsed = JSON.parse(content);
    if (typeof parsed.text === "string") text = parsed.text;
  } catch { /* model trả văn bản thường thì dùng nguyên */ }
  if (!text.trim()) throw new Error("model không trả nội dung");
  return { text: text.trim(), actual_model: `${data.model ?? MUSE_MODEL} qua ckey` };
}

function callModel(model, system, user, temperature = 0, maxTokens) {
  return model === "inkling"
    ? callInkling(system, user, temperature, maxTokens)
    : callMuse(system, user, temperature);
}

const EXPLAIN_SYSTEM = `Bạn là giáo viên toán cấp 2 ở Việt Nam. Máy đã giải bài và trả vết từng bước đã kiểm chứng ở dạng JSON. Việc của bạn chỉ là giảng lại vết đó cho học sinh hiểu.
Quy tắc cứng:
1. Không tự tính toán, không thêm số nào ngoài vết, không đổi kết luận.
2. Giảng theo đúng thứ tự bước trong vết, nhắc số thứ tự bước khi cần.
3. Bước nào là phép suy ra (bình phương hai vế) phải nói rõ cần thay lại loại nghiệm ngoại lai, không gọi là tương đương.
4. Nghiệm bị loại phải giải thích vì sao bị loại theo đúng lý do trong vết.
5. Viết tiếng Việt có dấu, thân thiện, không dùng JSON hay mã trong câu trả lời.
6. Tuyệt đối không nhắc tên trường dữ liệu hay giá trị kỹ thuật (null, delta_prime, vieta, detail...). Chỉ nhắc số nào vết đã ghi thành câu chữ hoặc dòng số liệu; số không có trong vết thì không được nói là "vết cho biết".
7. Viết ngắn gọn: mỗi bước tối đa 2 câu, toàn bài tối đa 500 từ, kết thúc bằng một câu kết luận hoàn chỉnh. Vết đã có sẵn kết quả nên không cần tính lại hay suy nghĩ dài.`;

/** Bỏ trường null/rỗng khỏi vết trước khi gửi model, để model không
 *  đọc rồi nhắc lại chữ kỹ thuật như "Δ' bằng null" trong bài giảng. */
function stripEmpty(value) {
  if (Array.isArray(value)) return value.map(stripEmpty);
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (v === null || v === undefined) continue;
      out[k] = stripEmpty(v);
    }
    return out;
  }
  return value;
}

function explainUser(body) {
  const style = STYLE_VI[body.style] ?? STYLE_VI["vn-sgk"];
  const detail = body.detail === "concise"
    ? "Ngắn gọn: mỗi bước 1 câu."
    : "Chi tiết: giải thích vì sao làm bước đó, học sinh hay sai ở đâu.";
  return `Style trình bày: ${style}.\nMức chi tiết: ${detail}\nVết lời giải JSON:\n${JSON.stringify(stripEmpty(body.trace))}`;
}

const DIST = new URL("../web/dist/", import.meta.url).pathname;

const routes = {
  "GET /vung/health": async () => ({
    ok: true, service: "vung", time: new Date().toISOString(),
    muse_actual_model: `${MUSE_MODEL} qua ckey`,
  }),

  // UI tĩnh phục vụ tạm qua backend để test ngay; bản chính thức là
  // Cloudflare Pages tại vung.daydemy.com. HTML luôn trỏ tới
  // app.js?v=<hash nội dung>: mỗi bản build là một URL mới nên cache
  // CDN của bản cũ không bao giờ trộn vào bản mới (lỗi Chi bắt
  // 15/12/2026: cùng một URL app.js lúc trả bản cũ lúc bản mới).
  "GET /vung/": async () => {
    const js = fs.readFileSync(`${DIST}app.js`, "utf8");
    const v = crypto.createHash("sha256").update(js).digest("hex").slice(0, 12);
    const html = fs.readFileSync(`${DIST}index.html`, "utf8")
      .replace(/src="app\.js(\?v=[^"]*)?"/, `src="app.js?v=${v}"`);
    return { __html: html };
  },
  "GET /vung/app.js": async () => ({
    __js: fs.readFileSync(`${DIST}app.js`, "utf8"),
  }),

  "POST /vung/explain": async (body) => {
    const r = await callModelChecked(body.model, EXPLAIN_SYSTEM, explainUser(body));
    return { ok: true, ...r };
  },

  "POST /vung/ask": async (body) => {
    const user = `${explainUser(body)}\nBài giảng trước của bạn:\n${body.explanation ?? ""}\nCâu hỏi của học sinh: ${body.question}\nTrả lời dựa trên vết, không thêm số ngoài vết.`;
    const r = await callModelChecked(body.model, EXPLAIN_SYSTEM, user);
    return { ok: true, ...r };
  },

  "POST /vung/model": async (body) => {
    const system = `Bạn lập phương trình một ẩn cho bài toán lời văn cấp 2. Trả lời duy nhất một JSON với các trường: variable (tên đại lượng kèm đơn vị trong ngoặc, ví dụ "chiều rộng (m)" hoặc "giá ban đầu (đồng)"), conditions (điều kiện của ẩn viết rõ dạng x > 0, x != 0...), equation (phương trình một ẩn x, dùng ^ cho luỹ thừa, sqrt() cho căn), reasoning (1-2 câu vì sao lập như vậy). Cấm giải phương trình trong reasoning: không nêu giá trị của x, không nêu đáp số, học sinh phải tự xác nhận phương trình trước khi giải. Không viết gì ngoài JSON.`;
    let lastErr;
    for (const model of ["muse", "inkling"]) {
      try {
        const r = await callModel(model, system, body.problem);
        const m = r.text.match(/\{[\s\S]*\}/);
        const parsed = JSON.parse(m[0]);
        if (!parsed.equation) throw new Error("thiếu equation");
        return { ok: true, ...parsed, actual_model: r.actual_model };
      } catch (e) { lastErr = e; }
    }
    throw lastErr;
  },

  "POST /vung/attempt": async (body) => {
    // Quy tắc repo: máy không giải được thì LLM bộc lộ đang thử giải,
    // đề xuất nghiệm ứng viên, phía trình duyệt kiểm chứng tất định.
    // Tối đa 3 lần, temperature 0, 0.7, 1.0 (cài đặt 2A) — ở đây thử
    // lần lượt 2 model rồi tăng temperature nếu chưa có ứng viên.
    const system = `Phương trình này nằm ngoài phạm vi máy giải trọn. Bạn đang THỬ giải, phải nói rõ điều đó. Đề xuất các nghiệm thực ứng viên nếu tìm được. Trả lời duy nhất một JSON: {"explanation": "cách thử, mở đầu bằng câu bộc lộ đang thử giải", "roots": ["nghiệm dạng a/b, sqrt(a), cbrt(a), hoặc số thập phân gần đúng"]}. Không tìm được nghiệm đúng dạng chính xác thì hãy ước lượng số: tìm khoảng đổi dấu rồi thu hẹp dần (chia đôi hoặc Newton) và cho nghiệm thập phân gần đúng tới ít nhất 6 chữ số thập phân, ví dụ "-0.682328" — nghiệm gần đúng vẫn được kiểm chứng bằng cách thay số, đừng để roots rỗng chỉ vì không có dạng chính xác đẹp. Chỉ để roots rỗng khi thật sự không ước lượng được nghiệm nào. Không viết gì ngoài JSON.`;
    const temps = [0, 0.7, 1.0];
    let best = { explanation: "", roots: [] };
    for (let i = 0; i < temps.length; i++) {
      const model = i === 1 ? "inkling" : "muse";
      try {
        const r = await callModel(model, system,
          `Phương trình: ${body.equation}`, temps[i]);
        const parsed = JSON.parse(r.text.match(/\{[\s\S]*\}/)[0]);
        if (Array.isArray(parsed.roots) && parsed.roots.length > 0) {
          return { ok: true, ...parsed, attempts: i + 1, actual_model: r.actual_model };
        }
        best = parsed;
      } catch { /* thử lần tiếp theo */ }
    }
    return { ok: true, ...best, attempts: temps.length };
  },
};

const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET,POST,OPTIONS",
  "access-control-allow-headers": "content-type",
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const key = `${req.method} ${url.pathname}`;
  if (req.method === "OPTIONS") {
    res.writeHead(204, cors); res.end(); return;
  }
  // HEAD dùng chung handler GET, chỉ bỏ phần thân khi trả.
  const handler = routes[key] ??
    (req.method === "HEAD" ? routes[`GET ${url.pathname}`] : undefined);
  if (!handler) {
    res.writeHead(404, { ...cors, "content-type": "application/json" });
    res.end(JSON.stringify({ ok: false, error: "không có đường này" }));
    return;
  }
  let raw = "";
  req.on("data", (d) => { raw += d; if (raw.length > 200000) req.destroy(); });
  req.on("end", async () => {
    try {
      const body = raw ? JSON.parse(raw) : {};
      const result = await handler(body);
      if (result.__html || result.__js) {
        // Không cho CDN/trình duyệt cache HTML và JS: thiếu header này
        // Cloudflare tự cache app.js 4 tiếng và trộn bản cũ/mới giữa
        // các edge. URL app.js đã kèm hash nội dung nên no-store chỉ
        // là lớp phòng thủ thứ hai.
        res.writeHead(200, { ...cors,
          "cache-control": "no-store",
          "content-type": result.__html ? "text/html; charset=utf-8" : "text/javascript; charset=utf-8" });
        res.end(req.method === "HEAD" ? undefined
          : (result.__html ?? result.__js));
        return;
      }
      res.writeHead(200, { ...cors, "cache-control": "no-store",
        "content-type": "application/json" });
      res.end(req.method === "HEAD" ? undefined : JSON.stringify(result));
    } catch (e) {
      // Chi tiết lỗi chỉ ghi log phía máy chủ. Trả 200 + ok:false để
      // Cloudflare không thay trang lỗi 502 (thiếu CORS) làm trình duyệt
      // báo "Failed to fetch" và học sinh thấy lỗi kỹ thuật thô.
      console.error(`[vung] ${key} lỗi:`, String(e.message ?? e).slice(0, 1000));
      res.writeHead(200, { ...cors, "content-type": "application/json" });
      res.end(JSON.stringify({ ok: false,
        error: "máy chủ giảng bài tạm thời không trả lời được. " +
               "Em bấm thử lại sau ít phút nhé." }));
    }
  });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`vung backend nghe 127.0.0.1:${PORT}`);
});
