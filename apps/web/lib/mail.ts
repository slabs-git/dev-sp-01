import "server-only";
import { createMailer, type Mailer } from "@samepath/email";

let mailer: Mailer | undefined;

/** The site's mailer: Resend with RESEND_API_KEY, otherwise the local outbox folder. */
export function mail(): Mailer {
  mailer ??= createMailer();
  return mailer;
}
