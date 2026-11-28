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

export interface DigestJob {
  title: string;
  company: string;
  location: string | null;
  salary: string | null;
  url: string;
}

export interface AlertDigest {
  label: string;
  frequency: "daily" | "weekly";
  jobs: DigestJob[];
  total: number;
  searchUrl: string;
  manageUrl: string;
  unsubscribeUrl: string;
}

/** The saved-search alert: up to 10 new jobs, a link to the rest, and one-click unsubscribe. */
export function alertDigestEmail(d: AlertDigest): { subject: string; html: string; text: string } {
  const count = d.total === 1 ? "1 new job" : `${d.total} new jobs`;
  const subject = `${count}: ${d.label}`;
  const since = d.frequency === "daily" ? "since yesterday" : "this week";
  const rows = d.jobs
    .map(
      (j) => `<tr><td style="padding:12px 0;border-top:1px solid ${COLORS.line};">
<a href="${esc(j.url)}" style="color:${COLORS.ink};font-weight:600;font-size:16px;text-decoration:none;">${esc(j.title)}</a>
<div style="font-size:14px;line-height:20px;color:${COLORS.muted};">${esc([j.company, j.location].filter(Boolean).join(" · "))}</div>
${j.salary ? `<div style="font-size:14px;line-height:20px;color:${COLORS.ink};font-family:Menlo,Consolas,monospace;">${esc(j.salary)}</div>` : `<div style="font-size:14px;line-height:20px;color:${COLORS.muted};">Pay not listed</div>`}
</td></tr>`,
    )
    .join("");
  const more =
    d.total > d.jobs.length
      ? `<p style="margin:16px 0 0;">${button(d.searchUrl, `See all ${d.total}`)}</p>`
      : `<p style="margin:16px 0 0;"><a href="${esc(d.searchUrl)}" style="color:${COLORS.fern};">Open this search</a></p>`;
  const html = layout(
    subject,
    `<h1 style="margin:0 0 4px;font-size:20px;line-height:26px;">${esc(count)} ${since}</h1>
<p style="margin:0 0 16px;font-size:15px;color:${COLORS.muted};">For your search: ${esc(d.label)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table>
${more}
<p style="margin:24px 0 0;font-size:12px;line-height:18px;color:${COLORS.muted};">You get this ${d.frequency} because you saved this search on samepath.
<a href="${esc(d.manageUrl)}" style="color:${COLORS.muted};">Change how often</a> ·
<a href="${esc(d.unsubscribeUrl)}" style="color:${COLORS.muted};">Unsubscribe</a></p>`,
  );
  const text = [
    `${count} ${since} for your search: ${d.label}`,
    "",
    ...d.jobs.flatMap((j) => [
      j.title,
      [j.company, j.location].filter(Boolean).join(" · "),
      j.salary ?? "Pay not listed",
      j.url,
      "",
    ]),
    d.total > d.jobs.length
      ? `See all ${d.total}: ${d.searchUrl}`
      : `Open this search: ${d.searchUrl}`,
    "",
    `Change how often: ${d.manageUrl}`,
    `Unsubscribe: ${d.unsubscribeUrl}`,
  ].join("\n");
  return { subject, html, text };
}

const p = (text: string, muted = false) =>
  `<p style="margin:0 0 16px;font-size:15px;line-height:22px;${muted ? `color:${COLORS.muted};` : ""}">${text}</p>`;

const blockLine = (b: { title: string; org: string | null }) =>
  b.org ? `${b.title} at ${b.org}` : b.title;

/** Sent to a work address someone gave to verify a profile block. */
export function workEmailVerificationEmail(d: {
  url: string;
  ownerName: string;
  block: { title: string; org: string | null };
  domain: string;
}): { subject: string; html: string; text: string } {
  const what = blockLine(d.block);
  const subject = `Confirm your ${d.domain} address for samepath`;
  const html = layout(
    subject,
    `<h1 style="margin:0 0 12px;font-size:22px;line-height:28px;">Confirm this is your work address</h1>
${p(`${esc(d.ownerName)} added “${esc(what)}” to their samepath profile and asked us to check it with this ${esc(d.domain)} address.`)}
${p(`Confirming shows a small “verified with ${esc(d.domain)}” mark on that part of their profile. This address itself is never shown to anyone.`, true)}
<p style="margin:0 0 24px;">${button(d.url, "Review and confirm")}</p>
${p("The link works for 7 days. If this wasn’t you, ignore this email and nothing changes.", true)}`,
  );
  const text = `Confirm this is your work address\n\n${d.ownerName} added "${what}" to their samepath profile and asked us to check it with this ${d.domain} address. The address is never shown.\n\nReview and confirm (7 days):\n${d.url}\n\nIf this wasn't you, ignore this email and nothing changes.`;
  return { subject, html, text };
}

/** Sent to someone asked to vouch for a profile block. */
export function vouchRequestEmail(d: {
  url: string;
  ownerName: string;
  block: { title: string; org: string | null };
  /** How the recipient knows the person, as a phrase: "their manager", "a client of theirs". */
  relationship: string;
}): { subject: string; html: string; text: string } {
  const what = blockLine(d.block);
  const subject = `${d.ownerName} asked you to vouch for their work`;
  const html = layout(
    subject,
    `<h1 style="margin:0 0 12px;font-size:22px;line-height:28px;">Can you vouch for ${esc(d.ownerName)}?</h1>
${p(`${esc(d.ownerName)} is building a profile on samepath, a job site, and listed you as ${esc(d.relationship)} for “${esc(what)}”.`)}
${p("If you know their work there, one click confirms it. Their profile will show that someone vouched for it and how you know them. Your name and email are never shown, and you don’t need an account.", true)}
<p style="margin:0 0 24px;">${button(d.url, "Review what they wrote")}</p>
${p("You can also decline on that page. The link works for 30 days. If you don’t know this person, ignore this email.", true)}`,
  );
  const text = `Can you vouch for ${d.ownerName}?\n\n${d.ownerName} is building a profile on samepath and listed you as ${d.relationship} for "${what}". If you know their work there, one click confirms it. Your name and email are never shown, and you don't need an account.\n\nReview what they wrote (30 days):\n${d.url}\n\nIf you don't know this person, ignore this email.`;
  return { subject, html, text };
}

/** An employer invites an open-to-work member to apply. Sent by samepath; the employer never sees the address. */
export function inviteToApplyEmail(d: {
  url: string;
  firstName: string | null;
  companyName: string;
  jobTitle: string;
  note: string | null;
  profileUrl: string;
}): { subject: string; html: string; text: string } {
  const subject = `${d.companyName} invited you to apply: ${d.jobTitle}`;
  const hello = d.firstName ? `Hi ${esc(d.firstName)},` : "Hi,";
  const html = layout(
    subject,
    `<h1 style="margin:0 0 12px;font-size:22px;line-height:28px;">${esc(d.companyName)} would like you to apply</h1>
${p(`${hello} ${esc(d.companyName)} saw your samepath profile and invited you to apply for <strong>${esc(d.jobTitle)}</strong>.`)}
${d.note ? `<blockquote style="margin:0 0 16px;padding:12px 16px;border-left:3px solid ${COLORS.fern};background:${COLORS.surface};font-size:15px;line-height:22px;">${esc(d.note)}</blockquote>` : ""}
<p style="margin:0 0 24px;">${button(d.url, "See the role and pay")}</p>
${p("They found you because you’re open to work. They haven’t seen your email address or salary floor, and they only learn more if you apply.", true)}
${p(`Not looking right now? Turn off “open to work” on <a href="${esc(d.profileUrl)}" style="color:${COLORS.fern};">your profile</a>.`, true)}`,
  );
  const text = `${d.companyName} would like you to apply\n\n${d.firstName ? `Hi ${d.firstName},` : "Hi,"} ${d.companyName} saw your samepath profile and invited you to apply for ${d.jobTitle}.\n${d.note ? `\n"${d.note}"\n` : ""}\nSee the role and pay:\n${d.url}\n\nThey haven't seen your email address or salary floor. Not looking right now? Turn off "open to work" on your profile: ${d.profileUrl}`;
  return { subject, html, text };
}
