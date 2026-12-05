import type { Instrumentation } from "next";

/** Server errors go to Sentry when SENTRY_DSN is set (and to the logs either way). */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  // Telemetry uses node:crypto; the NEXT_RUNTIME check lets the bundler drop it from the Edge build.
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { reportError } = await import("@samepath/ops");
  await reportError(error, {
    path: request.path,
    method: request.method,
    routeType: context.routeType,
    routePath: context.routePath,
  });
};

/** On server start: say loudly, once, when production is missing configuration it needs. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NODE_ENV !== "production") return;
  const { missingProductionEnv } = await import("./lib/env");
  const missing = missingProductionEnv();
  if (missing.length > 0) {
    console.error(`[config] missing environment variables: ${missing.join(", ")}`);
  }
}
