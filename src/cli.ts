/** CLI thử nhanh từng tool, in JSON.
 *
 * Ví dụ:
 *   node src/cli.ts parse "x^2 - 5x + 6 = 0"
 *   node src/cli.ts factor "x^4 - 5x^2 + 4"
 *   node src/cli.ts solve "8x^2 - 73x + 19 = 0"
 *   node src/cli.ts simplify "sqrt(72)/2"
 */
import { readFileSync } from "node:fs";

import { verifyCaseSet, type GeneratedCase } from "./roundtrip.ts";
import { solveEquation } from "./solver.ts";
import { callTool } from "./tools.ts";

const [cmd, text, ...rest] = process.argv.slice(2);

if (cmd === "trace" && text) {
  console.log(JSON.stringify(solveEquation(text), null, 1));
  process.exit(0);
}

if (cmd === "verify-cases") {
  // Cổng kiểm chứng vòng tròn: node src/cli.ts verify-cases cases/*.jsonl
  const files = [text, ...rest].filter(Boolean) as string[];
  if (files.length === 0) {
    console.error("Dùng: node src/cli.ts verify-cases <file.jsonl> [...]");
    process.exit(2);
  }
  let allOk = true;
  for (const file of files) {
    const cases = readFileSync(file, "utf-8").split("\n")
      .filter((ln) => ln.trim())
      .map((ln) => JSON.parse(ln) as GeneratedCase);
    const verdict = verifyCaseSet(cases);
    console.log(`${file}: ${verdict.passed}/${verdict.total} câu qua cổng`);
    for (const failure of verdict.failures) {
      allOk = false;
      console.log(`  FAIL ${failure.id} ${failure.equation}`);
      for (const reason of failure.failures) {
        console.log(`       ${reason}`);
      }
    }
    for (const warning of verdict.warnings) {
      console.log(`  WARN ${warning.id} ${warning.equation}`);
      for (const reason of warning.warnings) {
        console.log(`       ${reason}`);
      }
    }
    if (!verdict.ok) allOk = false;
  }
  process.exit(allOk ? 0 : 1);
}
let result: Record<string, unknown>;
switch (cmd) {
  case "parse":
    result = callTool("parse_equation", { equation: text });
    break;
  case "factor": {
    const hintIdx = rest.indexOf("--hint");
    result = callTool("factor_polynomial", {
      expression: text,
      hint_level: hintIdx >= 0 ? rest[hintIdx + 1] : "full",
    });
    break;
  }
  case "solve":
    result = callTool("solve_low_degree", { equation: text });
    break;
  case "simplify":
    result = callTool("simplify_exact", { expression: text });
    break;
  default:
    console.error("Dùng: node src/cli.ts parse|factor|solve|simplify|verify-cases ...");
    process.exit(2);
}
console.log(JSON.stringify(result, null, 1));
process.exit(result.ok === true ? 0 : 1);
