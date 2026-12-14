import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { Db } from "@samepath/db";
import { ANONYMOUS, authenticate } from "./keys.js";
import { createSamepathServer } from "./server.js";

export interface HandleOptions {
  db: Db;
  ip: string;
  siteUrl: string;
  now?: () => Date;
}

/** The key from "Authorization: Bearer sp_…", or ?key=sp_… for clients that only take a URL. */
function tokenOf(request: Request): string | null {
  const auth = request.headers.get("authorization");
  const bearer = auth?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (bearer) return bearer;
  return new URL(request.url).searchParams.get("key");
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });

/**
 * One MCP request over Streamable HTTP, stateless: each request gets a fresh server built for
 * its caller, so the tool list always matches the caller's plan and nothing is held in memory
 * between requests (works on any number of instances).
 */
export async function handleMcpRequest(request: Request, opts: HandleOptions): Promise<Response> {
  if (request.method !== "POST") {
    // No server-initiated streams or sessions in stateless mode.
    return json(
      405,
      { jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed" }, id: null },
      { allow: "POST" },
    );
  }
  const token = tokenOf(request);
  const caller = token ? await authenticate(opts.db, token, opts.now?.()) : ANONYMOUS;
  if (!caller) {
    return json(
      401,
      { jsonrpc: "2.0", error: { code: -32001, message: "Invalid or revoked API key" }, id: null },
      { "www-authenticate": 'Bearer realm="samepath"' },
    );
  }
  const server = createSamepathServer({ ...opts, caller });
  // No sessionIdGenerator: stateless mode.
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
  await server.connect(transport);
  try {
    return await transport.handleRequest(request);
  } finally {
    void server.close();
  }
}
