/** Cài đặt sản phẩm vung.daydemy.com, Nam chốt ngày 2026-12-15. */

export type LlmId = "inkling-2-mini" | "muse";
export type StyleId =
  | "vn-sgk" | "vn-bang" | "us-balance" | "us-tiles" | "cn-chuan"
  | "jp-tochu";
export type DetailLevel = "concise" | "detailed";
export type TrustLabel =
  | "machine_verified"
  | "llm_attempt_roots_verified"
  | "unverified";

export interface ProductSettings {
  /** Câu 1: cả 2 model giải thích song song khi kích hoạt lần đầu,
   *  sau đó rẽ nhánh hỏi riêng từng bên tuỳ người dùng. */
  explainers: LlmId[];
  sideBySideFirst: boolean;
  branchAfterFirst: boolean;
  /** Câu 2A: tối đa 3 lần thử lại, temperature tăng dần. */
  maxAttempts: number;
  attemptTemperatures: number[];
  /** Câu 3A: huy hiệu bộc lộ 3 mức luôn hiện cạnh lời giải. */
  trustBadge: "always" | "footnote" | "attempt_only";
  /** Câu 4A: bài lời văn hiện bước lập phương trình, học sinh xác
   *  nhận hoặc sửa rồi mới giải; chọn được style trình bày. */
  confirmModelBeforeSolve: boolean;
  defaultStyle: StyleId;
  /** Câu 5A: backend đánh thức theo nhu cầu khi cần LLM. */
  backendWake: "on_demand" | "on_page_load" | "always_on";
  /** Câu 6A: Muse qua backend VM của Ku, người dùng không cần tài
   *  khoản. */
  museRoute: "ku_backend" | "user_account" | "phase_2";
  /** Câu 7C: công tắc ngắn gọn hoặc chi tiết. */
  detailLevel: DetailLevel;
  /** Câu 8A: hiện nghiệm gần đúng kèm nhãn rõ và kiểm chứng sai số. */
  showApproximateRoots: boolean;
}

export const DEFAULT_SETTINGS: ProductSettings = {
  explainers: ["inkling-2-mini", "muse"],
  sideBySideFirst: true,
  branchAfterFirst: true,
  maxAttempts: 3,
  attemptTemperatures: [0, 0.7, 1.0],
  trustBadge: "always",
  confirmModelBeforeSolve: true,
  defaultStyle: "vn-sgk",
  backendWake: "on_demand",
  museRoute: "ku_backend",
  detailLevel: "detailed",
  showApproximateRoots: true,
};

export const TRUST_LABEL_VI: Record<TrustLabel, string> = {
  machine_verified: "Máy giải, đã kiểm chứng",
  llm_attempt_roots_verified:
    "LLM thử giải, nghiệm đã kiểm chứng, chưa chắc đủ nghiệm",
  unverified: "Chưa kiểm chứng được",
};
