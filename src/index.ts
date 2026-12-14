/** Bộ tool cho LLM giải phương trình cấp 2 với structured output. */
import { SOLVE_EQUATION_TOOL, solveEquation } from "./solver.ts";
import { TOOLS as CORE_TOOLS, callTool as callCoreTool } from "./tools.ts";

export { SYSTEM_PROMPT_V1, SYSTEM_PROMPT_V2 } from "./prompt.ts";
export { SOLUTION_OUTPUT_SCHEMA, validateOutput } from "./schema.ts";
export {
  checkExplanation, solveEquation,
} from "./solver.ts";
export type { SolutionTrace, TraceStep } from "./solver.ts";
export {
  solvePrintedEquation, verifyCaseSet, verifyGeneratedCase,
} from "./roundtrip.ts";
export type {
  CaseSetVerdict, CaseVerdict, GeneratedCase,
} from "./roundtrip.ts";

/** 6 tool lõi cộng hộp đen solve_equation: máy giải trọn bài và trả
 *  vết lời giải, LLM chỉ diễn giải. */
export const TOOLS = { ...CORE_TOOLS, solve_equation: SOLVE_EQUATION_TOOL };

export function callTool(
  name: string, args: Record<string, unknown> = {},
): Record<string, unknown> {
  if (name === "solve_equation") {
    const equation = args.equation;
    if (typeof equation !== "string" || !equation.trim()) {
      return { ok: false, error: { code: "bad_arguments",
        message_vi: "solve_equation cần tham số equation là chuỗi." } };
    }
    return solveEquation(equation) as unknown as Record<string, unknown>;
  }
  return callCoreTool(name, args);
}

export { evalNumeric, sortRoots, verifyNumericRoot } from "./numeric.ts";
export { DEFAULT_SETTINGS, TRUST_LABEL_VI } from "./settings.ts";
export type {
  DetailLevel, LlmId, ProductSettings, StyleId, TrustLabel,
} from "./settings.ts";

export const VERSION = "0.2.0";
