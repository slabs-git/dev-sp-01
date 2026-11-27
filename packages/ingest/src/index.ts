import type { AtsType } from "@samepath/core";
import type { SourceAdapter } from "./adapter.js";
import { ashby } from "./adapters/ashby.js";
import { greenhouse } from "./adapters/greenhouse.js";
import { lever } from "./adapters/lever.js";

export type { SourceAdapter } from "./adapter.js";
export { Http, HttpError, type FetchLike, type HttpOptions } from "./http.js";
export { ashby, greenhouse, lever };

/**
 * Adapters that exist today; SmartRecruiters, Workable and Recruitee come in Phase 1.
 * Typed with an opaque raw type: callers only ever pass fetch() output back into normalize().
 */
export const adapters: Partial<Record<AtsType, SourceAdapter>> = {
  greenhouse,
  lever,
  ashby,
};
