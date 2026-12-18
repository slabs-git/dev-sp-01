import type { AtsType } from "@samepath/core";
import type { SourceAdapter } from "./adapter.js";
import { ashby } from "./adapters/ashby.js";
import { greenhouse } from "./adapters/greenhouse.js";
import { lever } from "./adapters/lever.js";
import { smartrecruiters } from "./adapters/smartrecruiters.js";
import { workable } from "./adapters/workable.js";
import { parseWorkdaySlug, workday } from "./adapters/workday.js";

export type { SourceAdapter } from "./adapter.js";
export {
  Http,
  HttpError,
  MAX_RETRY_AFTER_MS,
  retryAfterMs,
  type FetchLike,
  type HttpOptions,
} from "./http.js";
export { ashby, greenhouse, lever, parseWorkdaySlug, smartrecruiters, workable, workday };

/**
 * Adapters that exist today; Recruitee is in the ATS enum but has no adapter yet.
 * Typed with an opaque raw type: callers only ever pass fetch() output back into normalize().
 */
export const adapters: Partial<Record<AtsType, SourceAdapter>> = {
  greenhouse,
  lever,
  ashby,
  smartrecruiters,
  workable,
  workday,
};
