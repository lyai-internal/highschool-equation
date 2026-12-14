/** Schema structured output và validator nhẹ, không phụ thuộc ngoài. */

export const SOLUTION_OUTPUT_SCHEMA = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  title: "MiddleSchoolEquationSolution",
  type: "object",
  required: ["problem", "plan", "steps", "solution", "verification",
             "teaching", "status"],
  properties: {
    problem: {
      type: "object",
      required: ["input_raw", "normalized_latex", "variable", "type",
                 "domain_conditions"],
      properties: {
        input_raw: { type: "string" },
        normalized_latex: { type: "string" },
        variable: { type: "string" },
        degree: { type: ["integer", "null"] },
        type: { enum: ["polynomial", "rational", "radical", "absolute",
                       "other"] },
        domain_conditions: { type: "array" },
      },
    },
    plan: {
      type: "object",
      required: ["method", "rationale_vi"],
      properties: {
        method: { type: "string" },
        rationale_vi: { type: "string" },
      },
    },
    steps: {
      type: "array",
      items: {
        type: "object",
        required: ["id", "kind", "before_latex", "after_latex",
                   "justification_vi", "equivalence"],
        properties: {
          id: { type: "integer" },
          kind: { enum: ["transform", "factor", "substitute",
                         "solve_quadratic", "solve_linear", "case_split",
                         "check_condition", "conclude"] },
          tool: { type: ["string", "null"] },
          before_latex: { type: "string" },
          after_latex: { type: "string" },
          justification_vi: { type: "string" },
          equivalence: { enum: ["equivalent", "implication",
                                "equivalent_under_conditions",
                                "case_split"] },
          conditions_added: { type: "array" },
        },
      },
    },
    solution: {
      type: "object",
      required: ["type", "roots"],
      properties: {
        type: { enum: ["finite", "empty", "all_real", "partial_numeric"] },
        roots: {
          type: "array",
          items: {
            type: "object",
            required: ["exact", "latex", "accepted"],
            properties: {
              exact: { type: ["string", "null"] },
              latex: { type: "string" },
              approx: { type: ["number", "null"] },
              multiplicity: { type: "integer" },
              accepted: { type: "boolean" },
              reject_reason: { type: ["string", "null"] },
            },
          },
        },
      },
    },
    verification: {
      type: "object",
      required: ["all_steps_verified", "roots_checked_against_original"],
      properties: {
        all_steps_verified: { type: "boolean" },
        roots_checked_against_original: { type: "boolean" },
        extraneous_removed: { type: "array" },
      },
    },
    teaching: {
      type: "object",
      required: ["key_idea_vi"],
      properties: {
        key_idea_vi: { type: "string" },
        common_mistake_vi: { type: "string" },
        hint_questions_vi: { type: "array", items: { type: "string" } },
      },
    },
    status: { enum: ["solved_exact", "solved_partial", "unsupported",
                     "needs_clarification"] },
  },
} as const;

const STATUSES = new Set(["solved_exact", "solved_partial", "unsupported",
                          "needs_clarification"]);
const SOLUTION_TYPES = new Set(["finite", "empty", "all_real",
                                "partial_numeric"]);

type Obj = Record<string, unknown>;

function isObj(v: unknown): v is Obj {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Kiểm tra cấu trúc và tính nhất quán. Trả { valid, errors }. */
export function validateOutput(data: unknown):
  { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!isObj(data)) {
    return { valid: false, errors: ["Output phải là một object JSON."] };
  }
  for (const field of SOLUTION_OUTPUT_SCHEMA.required) {
    if (!(field in data)) errors.push(`Thiếu trường bắt buộc: ${field}`);
  }
  if (errors.length > 0) return { valid: false, errors };
  if (!STATUSES.has(data.status as string)) {
    errors.push(`status không hợp lệ: ${JSON.stringify(data.status)}`);
  }
  const sol = isObj(data.solution) ? data.solution : {};
  if (!SOLUTION_TYPES.has(sol.type as string)) {
    errors.push(`solution.type không hợp lệ: ${JSON.stringify(sol.type)}`);
  }
  const roots = Array.isArray(sol.roots) ? sol.roots : null;
  if (roots === null) errors.push("solution.roots phải là mảng.");
  const rootList = (roots ?? []).filter(isObj);
  (roots ?? []).forEach((r, i) => {
    if (!isObj(r) || !("accepted" in r)) {
      errors.push(`solution.roots[${i}] thiếu accepted.`);
      return;
    }
    if (r.accepted === false && !r.reject_reason) {
      errors.push(`solution.roots[${i}] bị loại nhưng không có reject_reason.`);
    }
    if (data.status === "solved_exact" && r.exact == null) {
      errors.push(`solution.roots[${i}] thiếu nghiệm chính xác dù status ` +
                  "là solved_exact.");
    }
  });
  if (sol.type === "finite" && !rootList.some((r) => r.accepted === true)) {
    errors.push("solution.type finite nhưng không có nghiệm được nhận.");
  }
  if ((sol.type === "empty" || sol.type === "all_real") &&
      rootList.some((r) => r.accepted === true)) {
    errors.push(`solution.type ${sol.type} nhưng vẫn có nghiệm được nhận.`);
  }
  const steps = Array.isArray(data.steps) ? data.steps : null;
  if (steps === null) {
    errors.push("steps phải là mảng.");
  } else {
    const ids = steps.map((s) => (isObj(s) ? s.id : null));
    if (JSON.stringify(ids) !==
        JSON.stringify(steps.map((_, i) => i + 1))) {
      errors.push("steps[].id phải đánh số liên tục từ 1.");
    }
    steps.forEach((s, i) => {
      if (!isObj(s)) {
        errors.push(`steps[${i}] phải là object.`);
        return;
      }
      for (const f of ["kind", "before_latex", "after_latex",
                       "justification_vi", "equivalence"]) {
        if (!(f in s)) errors.push(`steps[${i}] thiếu ${f}.`);
      }
    });
  }
  const ver = isObj(data.verification) ? data.verification : {};
  if (data.status === "solved_exact") {
    if (ver.all_steps_verified !== true) {
      errors.push("solved_exact nhưng all_steps_verified chưa đúng.");
    }
    if (ver.roots_checked_against_original !== true) {
      errors.push("solved_exact nhưng chưa kiểm tra nghiệm với phương " +
                  "trình gốc.");
    }
  }
  return { valid: errors.length === 0, errors };
}
