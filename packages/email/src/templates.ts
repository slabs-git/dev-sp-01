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
<p style="margin:0 0 24px;font-family:-apple-system,'Segoe UI',Helvetica,Arial,sans-serif;font-size:22px;font-weight:700;letter-spacing:-0.02em;">samepath</p>
${body}
</td></tr></table>
<p style="margin:16px 0 0;font-size:12px;color:${COLORS.muted};">samepath · show what you can do, find where it fits</p>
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

/** Sent after someone makes an account with a username and password. */
export function confirmEmailEmail(d: { url: string; username: string }): {
  subject: string;
  html: string;
  text: string;
} {
  const subject = "Confirm your email for samepath";
  const html = layout(
    subject,
    `<h1 style="margin:0 0 12px;font-size:22px;line-height:28px;">Welcome, ${esc(d.username)}</h1>
<p style="margin:0 0 24px;font-size:15px;line-height:22px;color:${COLORS.muted};">Confirm this is your address so your password keeps working and alerts reach you. The link works for 7 days.</p>
<p style="margin:0 0 24px;">${button(d.url, "Confirm my email")}</p>
<p style="margin:0;font-size:13px;line-height:18px;color:${COLORS.muted};">Didn’t make a samepath account? Ignore this email: without confirming, the account can’t keep this address.</p>`,
  );
  const text = `Welcome, ${d.username}\n\nConfirm this is your address so your password keeps working and alerts reach you (7 days):\n${d.url}\n\nDidn't make a samepath account? Ignore this email.`;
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
  /** Where they can reply "I'm interested" and talk to the employer before applying. */
  replyUrl?: string;
  /** Why them: "You show 4 of 5 skills this role needs: …". */
  fit?: string | null;
}): { subject: string; html: string; text: string } {
  const subject = `${d.companyName} invited you to apply: ${d.jobTitle}`;
  const hello = d.firstName ? `Hi ${esc(d.firstName)},` : "Hi,";
  const html = layout(
    subject,
    `<h1 style="margin:0 0 12px;font-size:22px;line-height:28px;">${esc(d.companyName)} would like you to apply</h1>
${p(`${hello} ${esc(d.companyName)} saw your samepath profile and invited you to apply for <strong>${esc(d.jobTitle)}</strong>.`)}
${d.fit ? p(`<strong>${esc(d.fit)}</strong>`) : ""}
${d.note ? `<blockquote style="margin:0 0 16px;padding:12px 16px;border-left:3px solid ${COLORS.fern};background:${COLORS.surface};font-size:15px;line-height:22px;">${esc(d.note)}</blockquote>` : ""}
<p style="margin:0 0 24px;">${button(d.url, "See the role and pay")}</p>
${d.replyUrl ? p(`Want to ask something first? <a href="${esc(d.replyUrl)}" style="color:${COLORS.fern};">Reply that you’re interested</a> and you can message them on samepath.`) : ""}
${p("They found you because you’re open to work. They haven’t seen your email address or salary floor, and they only learn more if you apply.", true)}
${p(`Not looking right now? Turn off “open to work” on <a href="${esc(d.profileUrl)}" style="color:${COLORS.fern};">your profile</a>.`, true)}`,
  );
  const text = `${d.companyName} would like you to apply\n\n${d.firstName ? `Hi ${d.firstName},` : "Hi,"} ${d.companyName} saw your samepath profile and invited you to apply for ${d.jobTitle}.\n${d.fit ? `\n${d.fit}\n` : ""}${d.note ? `\n"${d.note}"\n` : ""}\nSee the role and pay:\n${d.url}\n${d.replyUrl ? `\nWant to ask something first? Reply that you're interested and message them on samepath:\n${d.replyUrl}\n` : ""}\nThey haven't seen your email address or salary floor. Not looking right now? Turn off "open to work" on your profile: ${d.profileUrl}`;
  return { subject, html, text };
}

const quote = (text: string) =>
  `<blockquote style="margin:0 0 16px;padding:12px 16px;border-left:3px solid ${COLORS.fern};background:${COLORS.surface};font-size:15px;line-height:22px;white-space:pre-wrap;">${esc(text)}</blockquote>`;

/** A new message in a conversation between a candidate and an employer. */
export function newMessageEmail(d: {
  url: string;
  /** Who wrote it, as the reader knows them: "Dana at Fernwood Labs", or the candidate's name. */
  senderName: string;
  jobTitle: string;
  body: string;
  /** The reader is the candidate (true) or someone on the hiring team (false). */
  toCandidate: boolean;
  settingsUrl: string;
}): { subject: string; html: string; text: string } {
  const subject = `${d.senderName} sent you a message about ${d.jobTitle}`;
  const privacy = d.toCandidate
    ? "Reply on samepath. They can’t see your email address."
    : "Reply on samepath. The candidate’s email address stays private unless they apply.";
  const html = layout(
    subject,
    `<h1 style="margin:0 0 12px;font-size:22px;line-height:28px;">New message about ${esc(d.jobTitle)}</h1>
${p(`${esc(d.senderName)} wrote:`)}
${quote(d.body)}
<p style="margin:0 0 24px;">${button(d.url, "Read and reply")}</p>
${p(privacy, true)}
${p(`Too many emails? <a href="${esc(d.settingsUrl)}" style="color:${COLORS.fern};">Change what we send you</a>.`, true)}`,
  );
  const text = `New message about ${d.jobTitle}\n\n${d.senderName} wrote:\n\n${d.body}\n\nRead and reply:\n${d.url}\n\n${privacy.replace(/’/g, "'")}\nChange what we send you: ${d.settingsUrl}`;
  return { subject, html, text };
}

/** An invitation to join a company's hiring team on samepath. */
export function teamInviteEmail(d: {
  url: string;
  companyName: string;
  inviterName: string | null;
  /** "recruiter" sees everything; a hiring manager reviews the roles named. */
  role: "recruiter" | "hiring_manager" | "finance" | "planner";
  jobTitles: string[];
  days: number;
}): { subject: string; html: string; text: string } {
  const who = d.inviterName ?? `Someone at ${d.companyName}`;
  const subject =
    d.role === "hiring_manager" && d.jobTitles.length === 1
      ? `${who} asked you to review candidates for ${d.jobTitles[0] ?? "a role"}`
      : `${who} invited you to ${d.companyName}’s hiring team on samepath`;
  const planning = {
    finance: `fund ${d.companyName}’s staffing needs: budget lines, the funding queue and hiring analytics`,
    planner: `plan ${d.companyName}’s staffing: work forecasts by team and the needs they lead to`,
  } as const;
  const what =
    d.role === "hiring_manager"
      ? `review candidates for ${d.jobTitles.map((t) => `<strong>${esc(t)}</strong>`).join(", ")}. You’ll see the shortlist, and can leave a thumbs up or down and notes for the team`
      : d.role === "recruiter"
        ? `help run hiring for ${esc(d.companyName)}: every role, its matches, pipeline and conversations`
        : esc(planning[d.role]);
  const whatText = (
    d.role === "hiring_manager"
      ? `review candidates for ${d.jobTitles.join(", ")}. You'll see the shortlist, and can leave a thumbs up or down and notes for the team`
      : d.role === "recruiter"
        ? `help run hiring for ${d.companyName}: every role, its matches, pipeline and conversations`
        : planning[d.role]
  ).replace(/’/g, "'");
  const html = layout(
    subject,
    `<h1 style="margin:0 0 12px;font-size:22px;line-height:28px;">Join ${esc(d.companyName)} on samepath</h1>
${p(`${esc(who)} invited you to ${what}.`)}
<p style="margin:0 0 24px;">${button(d.url, "Accept the invitation")}</p>
${p(`Sign in with this email address to accept. The link works for ${String(d.days)} days. If you weren’t expecting this, ignore it and nothing changes.`, true)}`,
  );
  const text = `Join ${d.companyName} on samepath\n\n${who} invited you to ${whatText}.\n\nAccept the invitation (${String(d.days)} days):\n${d.url}\n\nSign in with this email address to accept. If you weren't expecting this, ignore it and nothing changes.`;
  return { subject, html, text };
}

/** The daily note to a hiring team member: roles with new strong matches. */
export function newCandidatesEmail(d: {
  firstName: string | null;
  companyName: string;
  roles: { title: string; count: number; url: string }[];
  settingsUrl: string;
}): { subject: string; html: string; text: string } {
  const total = d.roles.reduce((n, r) => n + r.count, 0);
  const matches = (n: number) => `${String(n)} new strong ${n === 1 ? "match" : "matches"}`;
  const [only] = d.roles;
  const subject =
    d.roles.length === 1 && only
      ? `${matches(total)} for ${only.title}`
      : `${matches(total)} across ${String(d.roles.length)} roles at ${d.companyName}`;
  const hello = d.firstName ? `Hi ${d.firstName},` : "Hi,";
  const html = layout(
    subject,
    `<h1 style="margin:0 0 12px;font-size:22px;line-height:28px;">${esc(matches(total))}</h1>
${p(`${esc(hello)} these people are open to work and have at least half the skills your ${d.roles.length === 1 ? "listing names" : "listings name"}.`)}
<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;margin:0 0 24px;border-collapse:collapse;">
${d.roles
  .map(
    (r) =>
      `<tr><td style="padding:12px 0;border-top:1px solid ${COLORS.line};font-size:15px;line-height:22px;"><a href="${esc(r.url)}" style="color:${COLORS.fern};font-weight:600;">${esc(r.title)}</a></td><td style="padding:12px 0;border-top:1px solid ${COLORS.line};font-size:15px;line-height:22px;text-align:right;white-space:nowrap;">${esc(matches(r.count))}</td></tr>`,
  )
  .join("\n")}
</table>
${p("You see skills, work and verification. Never a photo or pay expectations.", true)}
${p(`Don’t want these? <a href="${esc(d.settingsUrl)}" style="color:${COLORS.fern};">Turn off “New candidates matching your roles”</a>.`, true)}`,
  );
  const text = [
    matches(total),
    "",
    `${hello} these people are open to work and have at least half the skills your ${d.roles.length === 1 ? "listing names" : "listings name"}.`,
    "",
    ...d.roles.flatMap((r) => [`${r.title}: ${matches(r.count)}`, r.url, ""]),
    `Turn these off: ${d.settingsUrl}`,
  ].join("\n");
  return { subject, html, text };
}
