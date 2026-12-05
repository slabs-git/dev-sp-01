import type { AtsType, CompanySeed, NormalizedJob } from "@samepath/core";
import type { Http } from "./http.js";

/**
 * One adapter per source type behind a common interface (build plan, "Ingestion rules").
 * fetch() returns the feed's raw jobs untouched so payloads can be stored and re-parsed;
 * normalize() turns one raw job into the source-independent shape.
 */
export interface SourceAdapter<Raw = unknown> {
  readonly ats: AtsType;
  /** Raw jobs for one company board, or null if the board doesn't exist. */
  fetch(company: CompanySeed, http: Http): Promise<Raw[] | null>;
  normalize(raw: Raw, company: CompanySeed): NormalizedJob;
}
