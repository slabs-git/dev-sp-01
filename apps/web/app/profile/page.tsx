import type { Metadata } from "next";
import { Badge, Button, Card, Checkbox, Input, Select } from "@samepath/ui";
import {
  BLOCK_TYPE_LABEL,
  BLOCK_TYPES,
  CARD_FINISHES,
  cardSummary,
  FLAIR,
  MAX_FLAIR,
  getProfile,
  getPublicSettings,
  photoRemovalNotice,
  photoVersion,
  nextRarity,
  ownerVerifications,
  RARITY_LABEL,
  RELATIONSHIP_LABEL,
  RELATIONSHIPS,
  strengthByGroup,
  AI_TERMS,
  growthPlan,
  type OwnerVerification,
} from "@samepath/members";
import { skillDemand } from "@samepath/search";
import { invitesFor } from "@samepath/employers";
import { interestedAction } from "../invitations/actions";
import Link from "next/link";
import { AchievementList, TradingCard } from "../_components/TradingCard";
import { HoloCard } from "../_components/HoloCard";
import { ResumeImport } from "./ResumeImport";
import { SkillGrowth } from "./SkillGrowth";
import { db } from "@/lib/db";
import { requireUserId } from "@/lib/session";
import {
  addBlockAction,
  declineInviteAction,
  deleteBlockAction,
  removeVerificationAction,
  requestVouchAction,
  requestWorkEmailAction,
  removePhotoAction,
  updateCardAction,
  uploadPhotoAction,
  updateProfileAction,
} from "./actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Your profile", robots: { index: false } };

type Props = {
  searchParams: Promise<{
    saved?: string;
    error?: string;
    field?: string;
    /** From "Done it? Add it as a milestone": prefill the add form with a learning or certification milestone. */
    draft?: string;
    title?: string;
    org?: string;
    skills?: string;
  }>;
};

const SAVED: Record<string, string> = {
  preferences: "Preferences saved.",
  block: "Milestone added.",
  deleted: "Milestone removed.",
  card: "Card settings saved.",
  declined: "Thanks for letting them know.",
  "verify-sent": "Link sent. The milestone shows as verified once it’s confirmed.",
  "vouch-sent": "Request sent. We’ll show the vouch as soon as they confirm.",
  "verify-removed": "Removed.",
  photo: "Photo saved.",
  "photo-removed": "Photo removed.",
  imported: "Milestones added from your resume. Verify them to strengthen your card.",
};

const STATUS: Record<OwnerVerification["status"], string> = {
  open: "Waiting",
  confirmed: "Confirmed",
  declined: "Declined",
  expired: "Expired",
};

const FINISH_LABEL: Record<(typeof CARD_FINISHES)[number], string> = {
  fern: "Fern",
  terracotta: "Terracotta",
  ochre: "Ochre",
  sage: "Sage",
  bark: "Bark",
};

const TIER_FLOORS = [30, 55, 75, 90];

const monthLabel = (ym: string | null) =>
  ym
    ? new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("en-US", {
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      })
    : null;

/** Where each "worth the most next" step is fixed on this page. */
const STEP_TARGET: Record<string, string> = {
  headline: "pref-headline",
  targets: "pref-targets",
  where: "pref-locations",
  "first-block": "add-block",
  "second-block": "add-block",
  stories: "blocks",
  measured: "blocks",
  skills: "blocks",
  "verified-1": "blocks",
  "verified-2": "blocks",
  "verified-3": "blocks",
};

export default async function ProfilePage({ searchParams }: Props) {
  const userId = await requireUserId("/profile");
  const sp = await searchParams;
  const [profile, card, requests, photo, removal, invites] = await Promise.all([
    getProfile(db(), userId),
    getPublicSettings(db(), userId),
    ownerVerifications(db(), userId),
    photoVersion(db(), userId),
    photoRemovalNotice(db(), userId),
    invitesFor(db(), userId),
  ]);
  const plan = growthPlan(profile.blocks);
  const demand = await skillDemand(
    db(),
    plan.map((s) => s.key),
    AI_TERMS,
  );
  const draft =
    sp.draft === "education" ||
    sp.draft === "certification" ||
    sp.draft === "experience" ||
    sp.draft === "project"
      ? sp.draft
      : undefined;
  const summary = cardSummary(profile);
  const next = nextRarity(profile);
  const parts = strengthByGroup(profile);
  const errorFor = (field: string) => (sp.error && sp.field === field ? sp.error : undefined);
  const blockError = sp.error && sp.field?.startsWith("block-") ? sp.error : undefined;

  // New profiles start with the first block; once there is one, the card leads.
  const isNew = profile.blocks.length === 0;
  // With no milestones yet, every milestone step starts at the add form.
  const stepTarget = (id: string) => {
    const t = STEP_TARGET[id] ?? "blocks";
    return isNew && t === "blocks" ? "add-block" : t;
  };
  const cardSection = (
    <section id="card" aria-labelledby="card-heading" className="card-settings">
      <div className="card-settings-preview">
        <HoloCard>
          <TradingCard
            as="h3"
            size="mini"
            name={card.displayName || "Your name"}
            handle={card.handle ?? "your-handle"}
            headline={profile.headline}
            finish={card.cardFinish}
            summary={summary}
            memberSince={new Date()}
            photoUrl={photo ? `/profile/photo?v=${photo}` : null}
            flair={card.flair}
          />
        </HoloCard>
        {card.isPublic && card.handle ? (
          <p className="card-view-links">
            <Link href={`/p/${card.handle}`} className="card-view-link">
              View your public card
            </Link>
            <Link href={`/p/${card.handle}#share-heading`} className="card-view-link">
              Share it
            </Link>
          </p>
        ) : (
          <p className="sw-small sw-muted">Preview. Your card is private.</p>
        )}
      </div>

      <div className="card-settings-body">
        <h2 id="card-heading" className="sw-h2">
          Your card
        </h2>
        <p className="sw-muted">
          A collectible card built from your milestones. It grows from Seed to Evergreen as you fill
          in your profile and get it verified. Years of experience don’t count, so a first job, a
          career change or a career break can reach Evergreen too. Your salary floor and email never
          appear on it.
        </p>

        <div className="strength">
          <p className="strength-label">
            <span>Card strength</span>
            <span className="sw-numeric">
              {summary.strength}/100 · {RARITY_LABEL[summary.rarity]}
            </span>
          </p>
          <div className="strength-track" aria-hidden="true">
            <span className="strength-fill" style={{ width: `${summary.strength}%` }} />
            {TIER_FLOORS.map((t) => (
              <span key={t} className="strength-tick" style={{ left: `${t}%` }} />
            ))}
          </div>
          <dl className="strength-parts">
            <div>
              <dt>Complete</dt>
              <dd className="sw-numeric">
                {parts.complete.earned}/{parts.complete.max}
              </dd>
            </div>
            <div>
              <dt>Verified</dt>
              <dd className="sw-numeric">
                {parts.verified.earned}/{parts.verified.max}
              </dd>
            </div>
          </dl>
          {next ? (
            <div className="next-tier">
              <p className="sw-small">
                <strong>
                  {next.pointsNeeded} {next.pointsNeeded === 1 ? "point" : "points"} to{" "}
                  {RARITY_LABEL[next.rarity]}.
                </strong>{" "}
                Worth the most next:
              </p>
              <ul className="next-steps">
                {next.steps.map((st) => (
                  <li key={st.id}>
                    <span className="sw-numeric step-points">+{st.points}</span>{" "}
                    <a href={`#${stepTarget(st.id)}`} className="next-step-link">
                      {st.hint}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="sw-small">
              Evergreen. Your profile is complete and verified. Be proud of it.
            </p>
          )}
        </div>

        <details className="card-achievements">
          <summary>
            Badges{" "}
            <span className="sw-numeric">
              {summary.achievements.filter((a) => a.earned).length}/{summary.achievements.length}
            </span>
          </summary>
          <AchievementList items={summary.achievements} showLocked />
        </details>

        <div className="photo-row" id="card-photo">
          {removal ? (
            <p className="photo-removed" role="status">
              We took down your last photo. {removal.reason} Your card shows your initials until you
              upload another.
            </p>
          ) : null}
          <form action={uploadPhotoAction} encType="multipart/form-data">
            <div className="sw-field">
              <label htmlFor="photo" className="sw-field-label">
                Photo (optional)
              </label>
              <input
                id="photo"
                name="photo"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="photo-file"
                aria-describedby="photo-hint"
                aria-invalid={errorFor("card-photo") ? true : undefined}
              />
              {errorFor("card-photo") ? (
                <span id="photo-hint" className="sw-field-error">
                  {errorFor("card-photo")}
                </span>
              ) : (
                <span id="photo-hint" className="sw-field-hint">
                  A head-and-shoulders photo of you, without text or contact details. JPG, PNG or
                  WebP up to 4 MB. We crop it to fit and remove location data.
                </span>
              )}
            </div>
            <Button type="submit" variant="secondary" size="sm">
              {photo ? "Replace photo" : "Upload photo"}
            </Button>
          </form>
          {photo ? (
            <form action={removePhotoAction}>
              <Button type="submit" variant="quiet" size="sm">
                Remove photo
              </Button>
            </form>
          ) : null}
        </div>

        <form action={updateCardAction} className="block-form card-form">
          <Checkbox name="isPublic" label="Show my card publicly" defaultChecked={card.isPublic} />
          <div className="form-row">
            <Input
              name="handle"
              label="Handle"
              defaultValue={card.handle ?? ""}
              maxLength={30}
              autoCapitalize="none"
              spellCheck={false}
              hint={`Your card’s address: /p/${card.handle ?? "your-handle"}`}
              error={errorFor("card-handle")}
            />
            <Input
              name="displayName"
              label="Name on the card"
              defaultValue={card.displayName}
              maxLength={60}
              error={errorFor("card-displayName")}
            />
          </div>
          <fieldset className="finish-picker">
            <legend className="sw-field-label">Finish</legend>
            {CARD_FINISHES.map((f) => (
              <label key={f} className="finish-option" data-finish={f}>
                <input
                  type="radio"
                  name="cardFinish"
                  value={f}
                  defaultChecked={card.cardFinish === f}
                />
                <span className="finish-swatch" aria-hidden="true" />
                {FINISH_LABEL[f]}
              </label>
            ))}
          </fieldset>
          <fieldset className="flair-picker" aria-describedby="flair-hint">
            <legend className="sw-field-label">Flair</legend>
            <p id="flair-hint" className="sw-field-hint">
              Pin up to {MAX_FLAIR} to your card. They show on your card and its share images.
            </p>
            {errorFor("card-flair") ? (
              <p className="sw-field-error" role="alert">
                {errorFor("card-flair")}
              </p>
            ) : null}
            <div className="flair-options">
              {FLAIR.map((f) => (
                <label key={f.id} className="flair-option">
                  <input
                    type="checkbox"
                    name="flair"
                    value={f.id}
                    defaultChecked={card.flair.includes(f.id)}
                  />
                  <span className="flair-mark" aria-hidden="true">
                    {f.mark}
                  </span>
                  {f.label}
                </label>
              ))}
            </div>
          </fieldset>
          <Checkbox
            name="isIndexable"
            label="Let search engines list my card"
            defaultChecked={card.isIndexable}
          />
          <p className="sw-small sw-muted">
            {card.isPublic
              ? card.isIndexable
                ? "Anyone can find your card, including through search engines."
                : "Anyone with the link can see your card. Search engines are asked not to list it."
              : "Off. Only you can see this preview."}
          </p>
          <div>
            <Button type="submit" variant="secondary">
              Save card
            </Button>
          </div>
        </form>
      </div>
    </section>
  );
  const blocksSection = (
    <div className="profile-layout">
      <section id="blocks" aria-labelledby="blocks-heading" className="profile-blocks">
        <h2 id="blocks-heading" className="sw-h2">
          Your milestones
        </h2>
        <p className="sw-muted blocks-intro">
          Jobs, projects, learning, volunteering and career breaks all count the same. Verify a
          milestone with a work email, or ask someone who knows the work to vouch for it.
        </p>
        {profile.blocks.length ? (
          <ol className="block-list">
            {profile.blocks.map((b) => (
              <li key={b.id} id={`block-${b.id}`} className="block-card">
                <div className="block-head">
                  <div>
                    <h3 className="sw-h3">{b.title}</h3>
                    <p className="sw-muted">
                      {[b.org, BLOCK_TYPE_LABEL[b.type]].filter(Boolean).join(" · ")}
                      {b.start ? (
                        <span className="sw-numeric">
                          {" "}
                          · {monthLabel(b.start)} – {monthLabel(b.end) ?? "now"}
                        </span>
                      ) : null}
                    </p>
                  </div>
                  <form action={deleteBlockAction}>
                    <input type="hidden" name="id" value={b.id} />
                    <Button
                      type="submit"
                      variant="quiet"
                      size="sm"
                      aria-label={`Remove milestone: ${b.title}`}
                    >
                      Remove
                    </Button>
                  </form>
                </div>
                {b.outcomes.length ? (
                  <ul className="block-outcomes">
                    {b.outcomes.map((o) => (
                      <li key={o}>{o}</li>
                    ))}
                  </ul>
                ) : null}
                {b.skills.length ? (
                  <ul className="block-skills" aria-label={`Skills used in ${b.title}`}>
                    {b.skills.map((s) => (
                      <li key={s}>
                        <Badge dot={false}>{s}</Badge>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {b.type === "break" ? null : (
                  <VerifyPanel
                    blockId={b.id}
                    title={b.title}
                    requests={requests.filter((r) => r.blockId === b.id)}
                    error={sp.field === `verify-${b.id}` ? sp.error : undefined}
                    notice={sp.field === `verify-${b.id}` && sp.saved ? SAVED[sp.saved] : undefined}
                    open={sp.field === `verify-${b.id}`}
                  />
                )}
              </li>
            ))}
          </ol>
        ) : (
          <p className="sw-muted">
            No milestones yet. Start with anything you’re proud of: a job, a project, a course,
            volunteering.
          </p>
        )}

        <ResumeImport
          existing={profile.blocks.map((b) => ({ title: b.title, org: b.org }))}
          kinds={BLOCK_TYPES.map((t) => ({ value: t, label: BLOCK_TYPE_LABEL[t] }))}
          open={isNew}
        />

        <Card id="add-block" className="block-form-card">
          <h3 className="sw-h3">Add a milestone</h3>
          {blockError ? (
            <p className="sw-field-error" role="alert">
              {blockError}
            </p>
          ) : null}
          {/* Keyed so a "Done it? Add it as a milestone" link refills the form on client navigation. */}
          <form
            key={draft ? `draft:${sp.title ?? ""}` : "blank"}
            action={addBlockAction}
            className="block-form"
          >
            <div className="form-row">
              <Select
                name="type"
                label="Kind"
                options={BLOCK_TYPES.map((t) => ({ value: t, label: BLOCK_TYPE_LABEL[t] }))}
                defaultValue={draft ?? "experience"}
              />
              <Input
                name="title"
                label="Role or project"
                required
                maxLength={120}
                defaultValue={draft ? sp.title?.slice(0, 120) : undefined}
              />
              <Input
                name="org"
                label="Company or context"
                maxLength={120}
                defaultValue={draft ? sp.org?.slice(0, 120) : undefined}
              />
            </div>
            <div className="form-row">
              <Input name="start" type="month" label="Started" hint="Month and year" />
              <Input name="end" type="month" label="Ended" hint="Leave empty if current" />
            </div>
            <div className="sw-field">
              <label htmlFor="block-outcomes" className="sw-field-label">
                Outcomes, one per line
              </label>
              <textarea
                id="block-outcomes"
                name="outcomes"
                className="sw-input textarea"
                rows={3}
                aria-describedby="block-outcomes-hint"
              />
              <span id="block-outcomes-hint" className="sw-field-hint">
                What changed because of you, with a number if you have one. Up to 5.
              </span>
            </div>
            <Input
              name="skills"
              label="Skills used"
              hint="Comma separated, e.g. Python, SQL, dbt"
              defaultValue={draft ? sp.skills?.slice(0, 200) : undefined}
            />
            <Input
              name="credentialUrl"
              type="url"
              label="Credential link (certifications only)"
              inputMode="url"
              placeholder="https://"
              hint="The issuer’s page where anyone can check it, like a Credly badge. For a certification, Started is when it was issued and Ended is when it expires."
              error={sp.field === "block-credentialUrl" ? sp.error : undefined}
            />
            <Input
              name="sampleUrl"
              type="url"
              label="Link to the work (optional)"
              inputMode="url"
              placeholder="https://"
              hint="A report, a repository, a portfolio page: anything public that shows the work itself. Employers see skills on this milestone as backed."
              error={sp.field === "block-sampleUrl" ? sp.error : undefined}
            />
            <div>
              <Button type="submit" variant="primary">
                Add milestone
              </Button>
            </div>
          </form>
        </Card>
      </section>

      <aside id="preferences" aria-labelledby="prefs-heading">
        <Card className="prefs-card">
          <h2 id="prefs-heading" className="sw-h3">
            What you’re looking for
          </h2>
          <form action={updateProfileAction} className="block-form">
            <Input
              id="pref-headline"
              name="headline"
              label="Headline"
              defaultValue={profile.headline}
              maxLength={140}
              error={errorFor("headline")}
              hint="One line about you, like a resume summary."
            />
            <Input
              id="pref-targets"
              name="targetTitles"
              label="Target roles"
              defaultValue={profile.targetTitles.join(", ")}
              hint="Comma separated"
              error={errorFor("targetTitles")}
            />
            <Input
              name="salaryFloor"
              label="Salary floor (USD a year)"
              defaultValue={profile.salaryFloor ? profile.salaryFloor.toLocaleString("en-US") : ""}
              inputMode="numeric"
              hint="Never shown to employers."
              error={errorFor("salaryFloor")}
            />
            <Input
              id="pref-locations"
              name="locations"
              label="Locations"
              defaultValue={profile.locations.join(", ")}
              hint="Separate places with a semicolon, like Denver, CO; Remote"
              error={errorFor("locations")}
            />
            <Select
              name="remotePref"
              label="Work arrangement"
              defaultValue={profile.remotePref}
              options={[
                { value: "unknown", label: "Any" },
                { value: "remote", label: "Remote" },
                { value: "hybrid", label: "Hybrid" },
                { value: "onsite", label: "On-site" },
              ]}
            />
            <Checkbox
              name="visibleToRecruiters"
              label="Open to work: let verified employers find me and invite me to apply"
              defaultChecked={profile.visibleToRecruiters}
            />
            <p className="sw-small sw-muted">
              {profile.visibleToRecruiters
                ? "Verified employers can see your milestones, skills and verification, never your email, photo or salary floor. Roles that pay below your floor won’t match you."
                : "Off. Employers can’t find you; your public card, if you have one, is separate."}
            </p>
            <div>
              <Button type="submit" variant="secondary">
                Save preferences
              </Button>
            </div>
          </form>
        </Card>
        {invites.length ? (
          <Card className="prefs-card" id="invitations" aria-labelledby="invites-heading">
            <h2 id="invites-heading" className="sw-h3">
              Invitations <span className="sw-numeric">{invites.length}</span>
            </h2>
            <ul className="invites">
              {invites.map((i) => (
                <li key={i.jobId}>
                  <Link href={`/invitations/${i.id}`} className="invite-title">
                    {i.title}
                  </Link>
                  <span className="sw-small sw-muted">
                    {i.company} ·{" "}
                    {i.open
                      ? i.at.toLocaleDateString("en-US", {
                          month: "short",
                          day: "numeric",
                          timeZone: "UTC",
                        })
                      : "Closed"}
                  </span>
                  {i.note ? <blockquote>{i.note}</blockquote> : null}
                  {i.response === "not_interested" ? (
                    <span className="sw-small sw-muted">You said you’re not interested.</span>
                  ) : i.response === "interested" ? (
                    <span className="sw-small">
                      <Link href={`/invitations/${i.id}`}>
                        {i.awaitingYou
                          ? "They replied. Open the conversation"
                          : "Open the conversation"}
                      </Link>{" "}
                      <span className="sw-muted">
                        · {i.messages} {i.messages === 1 ? "message" : "messages"}
                      </span>
                    </span>
                  ) : i.open ? (
                    <div className="invite-reply">
                      <form action={interestedAction}>
                        <input type="hidden" name="jobId" value={i.jobId} />
                        <Button
                          type="submit"
                          variant="secondary"
                          size="sm"
                          aria-label={`I’m interested in ${i.title} at ${i.company}`}
                        >
                          I’m interested
                        </Button>
                      </form>
                      <form action={declineInviteAction}>
                        <input type="hidden" name="jobId" value={i.jobId} />
                        <Button
                          type="submit"
                          variant="quiet"
                          size="sm"
                          aria-label={`Not interested in ${i.title} at ${i.company}`}
                        >
                          Not interested
                        </Button>
                      </form>
                      <span className="sw-small sw-muted">
                        Interested opens a conversation. Either way they see your reply, nothing
                        else.
                      </span>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          </Card>
        ) : null}
      </aside>
    </div>
  );

  return (
    <div className="sw-container">
      <header className="page-head">
        <h1 className="sw-h1">Your profile</h1>
        <p>
          Build it one milestone at a time. Matching reads these milestones, never a PDF, so the
          more specific the better.
        </p>
        <p className="sw-small">
          <Link href="/profile/resume">Your resume</Link>
          {" · "}
          <Link href="/account">Account and data</Link>
          {card.isPublic && card.handle ? (
            <>
              {" · "}
              <Link href={`/p/${card.handle}`}>Your public card</Link>
            </>
          ) : null}
        </p>
      </header>
      {sp.saved && SAVED[sp.saved] && !sp.field?.startsWith("verify-") ? (
        <p className="notice" role="status">
          {SAVED[sp.saved]}
        </p>
      ) : null}

      {isNew ? (
        <p className="profile-welcome">
          Start with one milestone: something you did and the skills you used, or let us read your
          resume and check what we found. Your feed, your matches and your card all build from your
          milestones.
        </p>
      ) : null}
      {isNew ? blocksSection : cardSection}
      {isNew ? cardSection : blocksSection}
      <SkillGrowth plan={plan} demand={demand} />
    </div>
  );
}

/** Per-block verification: a work email or a vouch, and the requests already sent. */
function VerifyPanel({
  blockId,
  title,
  requests,
  error,
  notice,
  open,
}: {
  blockId: string;
  title: string;
  requests: OwnerVerification[];
  error: string | undefined;
  notice: string | undefined;
  open: boolean;
}) {
  const confirmed = requests.filter((r) => r.status === "confirmed").length;
  return (
    <details className="verify-panel" open={open || undefined}>
      <summary>
        {confirmed ? `Verified ${String(confirmed)}×` : "Verify this milestone"}
        <span className="sw-visually-hidden">: {title}</span>
      </summary>
      {error ? (
        <p className="sw-field-error" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="notice verify-notice" role="status">
          {notice}
        </p>
      ) : null}
      {requests.length ? (
        <ul className="verify-requests" aria-label={`Verification requests for ${title}`}>
          {requests.map((r) => (
            <li key={r.id} data-status={r.status}>
              <span>
                {r.kind === "work_email"
                  ? "Work email"
                  : `Vouch (${RELATIONSHIP_LABEL[r.relationship ?? "other"].toLowerCase()})`}
                {" · "}
                <span className="verify-email">{r.email}</span>
              </span>
              <span className="verify-status">{STATUS[r.status]}</span>
              <form action={removeVerificationAction}>
                <input type="hidden" name="id" value={r.id} />
                <input type="hidden" name="blockId" value={blockId} />
                <Button
                  type="submit"
                  variant="quiet"
                  size="sm"
                  aria-label={`${r.status === "open" ? "Withdraw" : "Remove"} ${r.kind === "work_email" ? "work email" : "vouch"} ${r.email}`}
                >
                  {r.status === "open" ? "Withdraw" : "Remove"}
                </Button>
              </form>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="verify-forms">
        <form action={requestWorkEmailAction} className="verify-form">
          <input type="hidden" name="blockId" value={blockId} />
          <Input
            name="email"
            type="email"
            label="Your work email there"
            hint="We send a link to confirm. Only the domain is shown."
            autoComplete="off"
          />
          <div>
            <Button type="submit" variant="secondary" size="sm">
              Send link
            </Button>
          </div>
        </form>
        <form action={requestVouchAction} className="verify-form">
          <input type="hidden" name="blockId" value={blockId} />
          <Input
            name="email"
            type="email"
            label="Someone who knows this work"
            hint="Their email. Their name and email are never shown."
            autoComplete="off"
          />
          <Select
            name="relationship"
            label="How they know it"
            options={RELATIONSHIPS.map((r) => ({ value: r, label: RELATIONSHIP_LABEL[r] }))}
            defaultValue="colleague"
          />
          <div>
            <Button type="submit" variant="secondary" size="sm">
              Ask to vouch
            </Button>
          </div>
        </form>
      </div>
    </details>
  );
}
