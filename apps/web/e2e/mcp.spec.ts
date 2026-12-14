import { expect, test } from "@playwright/test";
import { freshEmail, signIn } from "./helpers";

const MCP_HEADERS = {
  "content-type": "application/json",
  accept: "application/json, text/event-stream",
};
const listTools = { jsonrpc: "2.0", id: 1, method: "tools/list" };

const toolNames = async (res: { json(): Promise<unknown> }) =>
  ((await res.json()) as { result: { tools: { name: string }[] } }).result.tools.map((t) => t.name);

test("the MCP endpoint serves public tools, and a key from the account page adds member tools", async ({
  page,
  request,
}, info) => {
  const anon = await request.post("/api/mcp", { headers: MCP_HEADERS, data: listTools });
  expect(anon.status()).toBe(200);
  const publicTools = await toolNames(anon);
  expect(publicTools).toContain("search_jobs");
  expect(publicTools).not.toContain("list_saved_jobs");

  await signIn(page, freshEmail(info));
  const card = page.locator("#api-keys");
  await expect(
    card.getByRole("heading", { name: "Use Samepath in your AI assistant" }),
  ).toBeVisible();
  await card.getByLabel("Key name").fill("Claude desktop");
  await card.getByRole("button", { name: "Create API key" }).click();
  const secret = card.locator(".api-key-secret");
  await expect(secret).toHaveText(/^sp_[A-Za-z0-9_-]{43}$/);
  const token = (await secret.textContent())!;
  await expect(card.getByText("Claude desktop")).toBeVisible();

  const keyed = await request.post("/api/mcp", {
    headers: { ...MCP_HEADERS, authorization: `Bearer ${token}` },
    data: listTools,
  });
  expect(await toolNames(keyed)).toContain("list_saved_jobs");

  await card.getByRole("button", { name: "Revoke" }).click();
  await expect(card.getByText("Claude desktop")).toHaveCount(0);
  const revoked = await request.post(`/api/mcp?key=${token}`, {
    headers: MCP_HEADERS,
    data: listTools,
  });
  expect(revoked.status()).toBe(401);
});
