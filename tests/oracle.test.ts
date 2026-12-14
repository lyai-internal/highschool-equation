/** Oracle chain qua cổng kiểm chứng vòng tròn: toàn bộ bộ đề eval đã
 *  đóng băng phải qua cổng, tức đề in ra giải lại bằng tool cho đúng
 *  tập nghiệm lưu kèm. Dữ liệu eval nằm ngoài repo, đường dẫn qua biến
 *  môi trường HSE_EVAL_CASES hoặc thư mục anh em
 *  ../inkling-math-eval/cases. Không có dữ liệu thì test tự bỏ qua.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { verifyCaseSet, type GeneratedCase } from "../src/index.ts";

const CASES_DIR = process.env.HSE_EVAL_CASES ??
  join(dirname(fileURLToPath(import.meta.url)), "..", "..",
       "inkling-math-eval", "cases");

function load(split: string): GeneratedCase[] {
  const path = join(CASES_DIR, `${split}.jsonl`);
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf-8").split("\n")
    .filter((ln) => ln.trim())
    .map((ln) => JSON.parse(ln) as GeneratedCase);
}

test("bộ đề eval qua cổng kiểm chứng vòng tròn",
     { skip: !existsSync(CASES_DIR) }, () => {
       const cases = ["test", "extension", "stress", "dev"]
         .flatMap(load);
       const verdict = verifyCaseSet(cases);
       console.log(`Cổng kiểm chứng vòng tròn: ${verdict.passed}/` +
                   `${verdict.total} câu qua cổng`);
       for (const failure of verdict.failures.slice(0, 20)) {
         console.log("FAIL", failure.id, failure.equation,
                     failure.failures.join(" "));
       }
       assert.equal(verdict.ok, true);
     });
