// Build web: bundle app.ts, đóng dấu hash nội dung vào URL app.js
// trong index.html để cache CDN không bao giờ trộn bản cũ/mới
// (lỗi Chi bắt 15/12/2026), và chép _headers cho Cloudflare Pages.
import { build } from "esbuild";
import crypto from "node:crypto";
import fs from "node:fs";

await build({
  entryPoints: ["web/app.ts"],
  bundle: true,
  minify: true,
  outfile: "web/dist/app.js",
});
const js = fs.readFileSync("web/dist/app.js", "utf8");
const v = crypto.createHash("sha256").update(js).digest("hex").slice(0, 12);
const html = fs.readFileSync("web/index.html", "utf8")
  .replace(/src="app\.js(\?v=[^"]*)?"/, `src="app.js?v=${v}"`);
fs.writeFileSync("web/dist/index.html", html);
fs.copyFileSync("web/_headers", "web/dist/_headers");
console.log(`build web xong, app.js?v=${v}`);
