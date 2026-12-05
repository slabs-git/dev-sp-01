import webpush from "web-push";

/**
 * Web Push delivery. Off until VAPID keys are configured (generate a pair once with
 * `npx web-push generate-vapid-keys`), like analytics and error reporting.
 */
export interface PushConfig {
  publicKey?: string | undefined;
  privateKey?: string | undefined;
  /** A mailto: or https: contact the push services can reach. */
  subject?: string | undefined;
  send?: typeof webpush.sendNotification;
}

const fromEnv = (): PushConfig => ({
  publicKey: process.env.VAPID_PUBLIC_KEY,
  privateKey: process.env.VAPID_PRIVATE_KEY,
  subject: process.env.VAPID_SUBJECT ?? "mailto:support@samepath.io",
});

/** The public key browsers need to subscribe, or null when push is off. */
export const vapidPublicKey = (config: PushConfig = fromEnv()): string | null =>
  config.publicKey && config.privateKey ? config.publicKey : null;

type Sub = { endpoint: string; p256dh: string; auth: string };
type Payload = { title: string; body: string; url: string; tag: string };

/** A sender for `notify()`, or null when push isn't configured. Returns false for gone subscriptions. */
export function pushSender(
  config: PushConfig = fromEnv(),
): ((sub: Sub, payload: Payload) => Promise<boolean>) | null {
  if (!config.publicKey || !config.privateKey) return null;
  const send = config.send ?? webpush.sendNotification.bind(webpush);
  const options = {
    vapidDetails: {
      subject: config.subject ?? "mailto:support@samepath.io",
      publicKey: config.publicKey,
      privateKey: config.privateKey,
    },
    TTL: 24 * 3600,
  };
  return async (sub, payload) => {
    try {
      await send(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        JSON.stringify(payload),
        options,
      );
      return true;
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode;
      // 404/410: the browser unsubscribed. Anything else is a transient failure.
      if (status === 404 || status === 410) return false;
      throw err;
    }
  };
}
