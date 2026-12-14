import { parseSearchParams, salaryStats, type SalaryStats } from "@samepath/search";
import { cache } from "react";
import { db } from "./db";

/**
 * Pay across every open listing on samepath that shows a USD range: the scale each job row's pay
 * bar is drawn on. Once per request, however many rows a page shows.
 */
export const boardPay = cache(async (): Promise<SalaryStats> =>
  salaryStats(db(), parseSearchParams({})),
);
