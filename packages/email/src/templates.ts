/** Email bodies in the samepath voice: plain, warm, specific. Inline styles only (email clients). */

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const COLORS = {
  surface: "#F6F1E7",
  raised: "#FFFBF4",
  ink: "#2A2620",
  muted: "#6B6255",
  fern: "#3F6B4A",
  onFern: "#FFFBF4",
  line: "#D8CCB7",
};

export function layout(title: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title></head>
<body style="margin:0;background:${COLORS.surface};font-family:-apple-system,'Segoe UI',Helvetica,Arial,sans-serif;color:${COLORS.ink};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:${COLORS.raised};border:1px solid ${COLORS.line};border-radius:20px;">
<tr><td style="padding:32px;">
<p style="margin:0 0 24px;font-family:Georgia,serif;font-size:22px;">samepath<span style="color:#A44A2F;">.</span></p>
${body}
</td></tr></table>
<p style="margin:16px 0 0;font-size:12px;color:${COLORS.muted};">samepath · tech jobs that are real, recent and show their pay</p>
</td></tr></table></body></html>`;
}

export function button(href: string, label: string): string {
  return `<a href="${esc(href)}" style="display:inline-block;background:${COLORS.fern};color:${COLORS.onFern};text-decoration:none;font-weight:600;padding:12px 20px;border-radius:12px;">${esc(label)}</a>`;
}

export function magicLinkEmail(url: string): { subject: string; html: string; text: string } {
  const subject = "Your samepath sign-in link";
  const html = layout(
    subject,
    `<h1 style="margin:0 0 12px;font-size:22px;line-height:28px;">Sign in to samepath</h1>
<p style="margin:0 0 24px;font-size:15px;line-height:22px;color:${COLORS.muted};">This link works once, for the next 24 hours.</p>
<p style="margin:0 0 24px;">${button(url, "Sign in")}</p>
<p style="margin:0;font-size:13px;line-height:18px;color:${COLORS.muted};">If you didn’t ask for this, you can ignore it. Nobody can sign in without the link.</p>`,
  );
  const text = `Sign in to samepath\n\nThis link works once, for the next 24 hours:\n${url}\n\nIf you didn’t ask for this, you can ignore it.`;
  return { subject, html, text };
}

export { esc as escapeHtml };
