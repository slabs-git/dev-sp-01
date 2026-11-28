import type { Metadata } from "next";
import { Badge, Button, Card, Checkbox, Input, Select } from "@samepath/ui";
import {
  CARD_FINISHES,
  cardSummary,
  getProfile,
  getPublicSettings,
  nextRarity,
  RARITY_LABEL,
} from "@samepath/members";
import Link from "next/link";
import { AchievementList, TradingCard } from "../_components/TradingCard";
import { HoloCard } from "../_components/HoloCard";
import { db } from "@/lib/db";
import { requireUserId } from "@/lib/session";
import {
  addBlockAction,
  deleteBlockAction,
  updateCardAction,
  updateProfileAction,
} from "./actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Your profile", robots: { index: false } };

type Props = { searchParams: Promise<{ saved?: string; error?: string; field?: string }> };

const SAVED: Record<string, string> = {
  preferences: "Preferences saved.",
  block: "Block added.",
  deleted: "Block removed.",
  card: "Card settings saved.",
};

const FINISH_LABEL: Record<(typeof CARD_FINISHES)[number], string> = {
  fern: "Fern",
  terracotta: "Terracotta",
  ochre: "Ochre",
  sage: "Sage",
  bark: "Bark",
};

const TIER_FLOORS = [
  { at: 40, label: "Uncommon" },
  { at: 60, label: "Rare" },
  { at: 75, label: "Epic" },
  { at: 90, label: "Legendary" },
];

const BLOCK_TYPE: Record<string, string> = {
  experience: "Experience",
  project: "Project",
  education: "Education",
};

const monthLabel = (ym: string | null) =>
  ym
    ? new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("en-US", {
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      })
    : null;

export default async function ProfilePage({ searchParams }: Props) {
  const userId = await requireUserId("/profile");
  const sp = await searchParams;
  const [profile, card] = await Promise.all([
    getProfile(db(), userId),
    getPublicSettings(db(), userId),
  ]);
  const summary = cardSummary(profile);
  const next = nextRarity(profile);
  const errorFor = (field: string) => (sp.error && sp.field === field ? sp.error : undefined);
  const blockError = sp.error && sp.field?.startsWith("block-") ? sp.error : undefined;

  return (
    <div className="sw-container">
      <header className="page-head">
        <h1 className="sw-h1">Your profile</h1>
        <p>
          Build it block by block. Matching reads these blocks, never a PDF, so the more specific
          the better.
        </p>
      </header>
      {sp.saved && SAVED[sp.saved] ? (
        <p className="notice" role="status">
          {SAVED[sp.saved]}
        </p>
      ) : null}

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
            />
          </HoloCard>
          {card.isPublic && card.handle ? (
            <Link href={`/p/${card.handle}`} className="card-view-link">
              View your public card
            </Link>
          ) : (
            <p className="sw-small sw-muted">Preview. Your card is private.</p>
          )}
        </div>

        <div className="card-settings-body">
          <h2 id="card-heading" className="sw-h2">
            Your card
          </h2>
          <p className="sw-muted">
            A collectible card built from your blocks. Its rarity rises as your profile gets more
            specific. Your salary floor and email never appear on it.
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
                <span key={t.at} className="strength-tick" style={{ left: `${t.at}%` }} />
              ))}
            </div>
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
                    <li key={st.hint}>
                      <span className="sw-numeric step-points">+{st.points}</span> {st.hint}
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="sw-small">Legendary. Every part of your profile is filled in.</p>
            )}
          </div>

          <details className="card-achievements">
            <summary>
              Achievements{" "}
              <span className="sw-numeric">
                {summary.achievements.filter((a) => a.earned).length}/{summary.achievements.length}
              </span>
            </summary>
            <AchievementList items={summary.achievements} showLocked />
          </details>

          <form action={updateCardAction} className="block-form card-form">
            <Checkbox
              name="isPublic"
              label="Show my card publicly"
              defaultChecked={card.isPublic}
            />
            <div className="form-row">
              <Input
                name="handle"
                label="Handle"
                defaultValue={card.handle ?? ""}
                maxLength={30}
                autoCapitalize="none"
                spellCheck={false}
                hint="Your card’s address: /p/your-handle"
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

      <div className="profile-layout">
        <section id="blocks" aria-labelledby="blocks-heading" className="profile-blocks">
          <h2 id="blocks-heading" className="sw-h2">
            Experience blocks
          </h2>
          {profile.blocks.length ? (
            <ol className="block-list">
              {profile.blocks.map((b) => (
                <li key={b.id} className="block-card">
                  <div className="block-head">
                    <div>
                      <h3 className="sw-h3">{b.title}</h3>
                      <p className="sw-muted">
                        {[b.org, BLOCK_TYPE[b.type]].filter(Boolean).join(" · ")}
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
                        aria-label={`Remove block: ${b.title}`}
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
                </li>
              ))}
            </ol>
          ) : (
            <p className="sw-muted">No blocks yet. Add your most recent role first.</p>
          )}

          <Card id="add-block" className="block-form-card">
            <h3 className="sw-h3">Add a block</h3>
            {blockError ? (
              <p className="sw-field-error" role="alert">
                {blockError}
              </p>
            ) : null}
            <form action={addBlockAction} className="block-form">
              <div className="form-row">
                <Select
                  name="type"
                  label="Kind"
                  options={[
                    { value: "experience", label: "Experience" },
                    { value: "project", label: "Project" },
                    { value: "education", label: "Education" },
                  ]}
                  defaultValue="experience"
                />
                <Input name="title" label="Role or project" required maxLength={120} />
                <Input name="org" label="Company or context" maxLength={120} />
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
              />
              <div>
                <Button type="submit" variant="primary">
                  Add block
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
                name="headline"
                label="Headline"
                defaultValue={profile.headline}
                maxLength={140}
                error={errorFor("headline")}
                hint="One line about you, like a resume summary."
              />
              <Input
                name="targetTitles"
                label="Target roles"
                defaultValue={profile.targetTitles.join(", ")}
                hint="Comma separated"
                error={errorFor("targetTitles")}
              />
              <Input
                name="salaryFloor"
                label="Salary floor (USD a year)"
                defaultValue={
                  profile.salaryFloor ? profile.salaryFloor.toLocaleString("en-US") : ""
                }
                inputMode="numeric"
                hint="Never shown to employers."
                error={errorFor("salaryFloor")}
              />
              <Input
                name="locations"
                label="Locations"
                defaultValue={profile.locations.join(", ")}
                hint="Cities, or Remote"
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
                label="Let verified recruiters find my profile"
                defaultChecked={profile.visibleToRecruiters}
              />
              <p className="sw-small sw-muted">
                {profile.visibleToRecruiters
                  ? "Verified recruiters can see your blocks, never your salary floor."
                  : "Hidden from recruiters. Only you see your profile."}
              </p>
              <div>
                <Button type="submit" variant="secondary">
                  Save preferences
                </Button>
              </div>
            </form>
          </Card>
        </aside>
      </div>
    </div>
  );
}
