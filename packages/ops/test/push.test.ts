import { describe, expect, it, vi } from "vitest";
import { pushSender, vapidPublicKey } from "../src/index.js";

const sub = { endpoint: "https://push.example.com/x", p256dh: "p", auth: "a" };
const payload = { title: "t", body: "b", url: "/", tag: "x" };

describe("web push", () => {
  it("is off without VAPID keys", () => {
    expect(pushSender({})).toBeNull();
    expect(vapidPublicKey({ publicKey: "pub" })).toBeNull();
    expect(vapidPublicKey({ publicKey: "pub", privateKey: "priv" })).toBe("pub");
  });

  it("sends the payload and reports gone subscriptions", async () => {
    const send = vi.fn().mockResolvedValue({});
    const push = pushSender({
      publicKey: "pub",
      privateKey: "priv",
      subject: "mailto:a@b.c",
      send,
    });
    expect(await push!(sub, payload)).toBe(true);
    expect(send).toHaveBeenCalledWith(
      { endpoint: sub.endpoint, keys: { p256dh: "p", auth: "a" } },
      JSON.stringify(payload),
      expect.objectContaining({
        TTL: 86400,
        vapidDetails: { subject: "mailto:a@b.c", publicKey: "pub", privateKey: "priv" },
      }),
    );
    send.mockRejectedValueOnce(Object.assign(new Error("gone"), { statusCode: 410 }));
    expect(await push!(sub, payload)).toBe(false);
    send.mockRejectedValueOnce(Object.assign(new Error("busy"), { statusCode: 503 }));
    await expect(push!(sub, payload)).rejects.toThrow("busy");
  });
});
