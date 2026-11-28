import type { Instrumentation } from "next";

/** Server errors go to Sentry when SENTRY_DSN is set (and to the logs either way). */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  const { reportError } = await import("@samepath/ops");
  await reportError(error, {
    path: request.path,
    method: request.method,
    routeType: context.routeType,
    routePath: context.routePath,
  });
};
