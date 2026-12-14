import { clientIp } from "@samepath/ops";
import { handleMcpRequest } from "@samepath/mcp";
import { db } from "@/lib/db";
import { siteUrl } from "@/lib/urls";

export const dynamic = "force-dynamic";

/**
 * The Samepath MCP server (Streamable HTTP, stateless). Add https://<site>/api/mcp to an AI
 * assistant as a connector. Without a key it offers public job search; with a key
 * ("Authorization: Bearer sp_…" or ?key=sp_…) it adds the tools the key's plan includes.
 * See docs/mcp.md.
 */
async function handle(request: Request) {
  return handleMcpRequest(request, { db: db(), ip: clientIp(request.headers), siteUrl: siteUrl() });
}

export { handle as GET, handle as POST, handle as DELETE };
