// Backend vung.daydemy.com: chỉ phục vụ khi cần LLM (cài đặt 5A).
// Bài máy giải được chạy hoàn toàn ở trình duyệt, không chạm backend.
// - inkling: Inkling 2 Mini free qua Tinker (helper Python ngoài repo,
//   repo cấm Python; đường dẫn qua biến VUNG_INKLING_HELPER).
// - muse: qua backend VM của Ku (cài đặt 6A). Chưa có API Muse Spark
//   công khai cho backend này nên tạm gọi DeepSeek V4 Flash qua ckey;
//   response luôn kèm actual_model để UI ghi rõ model thực tế.
import http from "node:http";
import fs from "node:fs";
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

async function callInkling(system, user, temperature = 0) {
  const out = await run(INKLING_PYTHON, [INKLING_HELPER],
    JSON.stringify({ system, user, temperature, max_tokens: 2048 }), 180000);
  return { text: out.trim(), actual_model: "Inkling 2 Mini (free, Tinker)" };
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

function callModel(model, system, user, temperature = 0) {
  return model === "inkling"
    ? callInkling(system, user, temperature)
    : callMuse(system, user, temperature);
}

const EXPLAIN_SYSTEM = `Bạn là giáo viên toán cấp 2 ở Việt Nam. Máy đã giải bài và trả vết từng bước đã kiểm chứng ở dạng JSON. Việc của bạn chỉ là giảng lại vết đó cho học sinh hiểu.
Quy tắc cứng:
1. Không tự tính toán, không thêm số nào ngoài vết, không đổi kết luận.
2. Giảng theo đúng thứ tự bước trong vết, nhắc số thứ tự bước khi cần.
3. Bước nào là phép suy ra (bình phương hai vế) phải nói rõ cần thay lại loại nghiệm ngoại lai, không gọi là tương đương.
4. Nghiệm bị loại phải giải thích vì sao bị loại theo đúng lý do trong vết.
5. Viết tiếng Việt có dấu, thân thiện, không dùng JSON hay mã trong câu trả lời.`;

function explainUser(body) {
  const style = STYLE_VI[body.style] ?? STYLE_VI["vn-sgk"];
  const detail = body.detail === "concise"
    ? "Ngắn gọn: mỗi bước 1 câu."
    : "Chi tiết: giải thích vì sao làm bước đó, học sinh hay sai ở đâu.";
  return `Style trình bày: ${style}.\nMức chi tiết: ${detail}\nVết lời giải JSON:\n${JSON.stringify(body.trace)}`;
}

const DIST = new URL("../web/dist/", import.meta.url).pathname;

const routes = {
  "GET /vung/health": async () => ({ ok: true, service: "vung", time: new Date().toISOString() }),

  // UI tĩnh phục vụ tạm qua backend để test ngay; bản chính thức là
  // Cloudflare Pages tại vung.daydemy.com.
  "GET /vung/": async () => ({
    __html: fs.readFileSync(`${DIST}index.html`, "utf8"),
  }),
  "GET /vung/app.js": async () => ({
    __js: fs.readFileSync(`${DIST}app.js`, "utf8"),
  }),

  "POST /vung/explain": async (body) => {
    const r = await callModel(body.model, EXPLAIN_SYSTEM, explainUser(body));
    return { ok: true, ...r };
  },

  "POST /vung/ask": async (body) => {
    const user = `${explainUser(body)}\nBài giảng trước của bạn:\n${body.explanation ?? ""}\nCâu hỏi của học sinh: ${body.question}\nTrả lời dựa trên vết, không thêm số ngoài vết.`;
    const r = await callModel(body.model, EXPLAIN_SYSTEM, user);
    return { ok: true, ...r };
  },

  "POST /vung/model": async (body) => {
    const system = `Bạn lập phương trình một ẩn cho bài toán lời văn cấp 2. Trả lời duy nhất một JSON với các trường: variable (mô tả ẩn kèm đơn vị), conditions (điều kiện của ẩn), equation (phương trình một ẩn x, dùng ^ cho luỹ thừa, sqrt() cho căn), reasoning (1-2 câu vì sao lập như vậy). Không viết gì ngoài JSON.`;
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
    const system = `Phương trình này nằm ngoài phạm vi máy giải trọn. Bạn đang THỬ giải, phải nói rõ điều đó. Đề xuất các nghiệm thực ứng viên nếu tìm được. Trả lời duy nhất một JSON: {"explanation": "cách thử, mở đầu bằng câu bộc lộ đang thử giải", "roots": ["nghiệm dạng a/b hoặc sqrt(a) hoặc cbrt(a)"]}. Không chắc thì roots rỗng. Không viết gì ngoài JSON.`;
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
  const handler = routes[key];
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
        res.writeHead(200, { ...cors,
          "content-type": result.__html ? "text/html; charset=utf-8" : "text/javascript; charset=utf-8" });
        res.end(result.__html ?? result.__js);
        return;
      }
      res.writeHead(200, { ...cors, "content-type": "application/json" });
      res.end(JSON.stringify(result));
    } catch (e) {
      res.writeHead(502, { ...cors, "content-type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: String(e.message ?? e).slice(0, 500) }));
    }
  });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`vung backend nghe 127.0.0.1:${PORT}`);
});
