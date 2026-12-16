import {
  BLOCK_TYPE_LABEL,
  featuredBadges,
  flairInfo,
  RARITIES,
  RARITY_LABEL,
  SKILL_TYPE_LABEL,
  type CardFinish,
  type CardSummary,
  type FlairId,
  type ProfileBlock,
  type SkillType,
} from "@samepath/members";
import type { ReactNode } from "react";

/**
 * The samepath card: an original collectible-card layout in sourceWFM materials (earthy foils, the
 * arch motif). Every number on it comes from the person's own blocks, and none of them is about
 * tenure: the card celebrates a complete, verified profile whatever the work history looks like.
 * Server-rendered; `HoloCard` adds the pointer-tracked tilt and sheen on top.
 */

/** How a vouch reads on a card. Names and emails of the people who vouch are never shown. */
const VOUCHED_BY: Record<string, string> = {
  colleague: "a colleague",
  manager: "a manager",
  report: "someone they managed",
  client: "a client",
  teacher: "a teacher or mentor",
  teammate: "a teammate",
  other: "someone who knows their work",
};

/** A small mark per skill type, so the energy legend never relies on colour alone. */
export function TypeGlyph({ type }: { type: SkillType }) {
  const paths: Record<SkillType, ReactNode> = {
    code: <path d="M6 4 2 8l4 4M10 4l4 4-4 4" fill="none" strokeWidth="1.8" />,
    data: <path d="M3 13V8M8 13V3M13 13V6" fill="none" strokeWidth="2" />,
    cloud: (
      <path
        d="M2.5 11.5a3.5 3.5 0 0 1 5.5-5 3 3 0 0 1 5.5 2.2A2.4 2.4 0 0 1 12.5 13h-9"
        fill="none"
        strokeWidth="1.6"
      />
    ),
    design: <circle cx="8" cy="8" r="5" fill="none" strokeWidth="1.8" />,
    product: <path d="M8 2 14 8 8 14 2 8z" fill="none" strokeWidth="1.6" />,
    people: (
      <>
        <circle cx="5.5" cy="6" r="2.2" fill="none" strokeWidth="1.5" />
        <circle cx="10.5" cy="6" r="2.2" fill="none" strokeWidth="1.5" />
        <path
          d="M1.8 13.5c.6-2.2 2-3.3 3.7-3.3s3 1.1 3.7 3.3M8.6 10.5c.5-.3 1.2-.5 1.9-.5 1.7 0 3.1 1.1 3.7 3.5"
          fill="none"
          strokeWidth="1.5"
        />
      </>
    ),
    ops: (
      <path
        d="M8 2v3M8 11v3M2 8h3M11 8h3M4 4l2 2M10 10l2 2M12 4l-2 2M6 10l-2 2"
        fill="none"
        strokeWidth="1.6"
      />
    ),
    craft: (
      <path
        d="m8 2 1.7 4.1L14 6.5l-3.3 2.8 1 4.3L8 11.3 4.3 13.6l1-4.3L2 6.5l4.3-.4z"
        fill="none"
        strokeWidth="1.4"
      />
    ),
  };
  return (
    <svg
      className={`type-glyph type-${type}`}
      viewBox="0 0 16 16"
      width="14"
      height="14"
      aria-hidden="true"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths[type]}
    </svg>
  );
}

/** Deterministic 0–1 values from the handle, so each card's art is its own but stable. */
function seeded(seed: string, n: number): number[] {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return Array.from({ length: n }, () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967295;
  });
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");

/** The art window: nested arches (the sourceWFM motif) whose heights come from the handle. */
/**
 * The art window: nested arches (the sourceWFM motif) whose heights come from the handle, around an
 * arch-shaped portrait frame. The frame holds the person's headshot, or their initials when they
 * haven't added one (photos are optional, and a card without one is complete).
 */
function CardArt({
  name,
  seed,
  photoUrl,
}: {
  name: string;
  seed: string;
  photoUrl: string | null;
}) {
  const [a = 0.5, b = 0.5, c = 0.5, d = 0.5] = seeded(seed, 4);
  const arch = (x: number, w: number, h: number, cls: string) => (
    <path className={cls} d={`M${x} 120V${120 - h + w / 2}a${w / 2} ${w / 2} 0 0 1 ${w} 0V120z`} />
  );
  return (
    <div className="tcg-art">
      <svg viewBox="0 0 200 120" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
        {arch(-10 + a * 20, 90, 95 + b * 20, "art-a")}
        {arch(80 + c * 20, 120, 70 + d * 30, "art-b")}
        {arch(110 + b * 15, 70, 50 + a * 25, "art-c")}
        {arch(20 + d * 40, 46, 34 + c * 20, "art-d")}
      </svg>
      <span className="tcg-foil" aria-hidden="true" />
      <span className={photoUrl ? "tcg-portrait has-photo" : "tcg-portrait"}>
        {photoUrl ? (
          // Served from our own routes at a fixed 480 px square; next/image adds nothing here.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photoUrl} alt={name} width={480} height={480} />
        ) : (
          <span className="tcg-monogram" aria-hidden="true">
            {initials(name) || "?"}
          </span>
        )}
      </span>
    </div>
  );
}

export function RarityMark({ rarity }: { rarity: CardSummary["rarity"] }) {
  const level = RARITIES.indexOf(rarity);
  return (
    <span className={`rarity rarity-${rarity}`}>
      <span className="rarity-gems" aria-hidden="true">
        {RARITIES.map((r, i) => (
          <span key={r} className={i <= level ? "gem is-on" : "gem"} />
        ))}
      </span>
      {RARITY_LABEL[rarity]}
    </span>
  );
}

export function EnergyBar({ mix, legend = true }: { mix: CardSummary["mix"]; legend?: boolean }) {
  if (!mix.length)
    return <p className="tcg-energy-empty">Tag skills on your milestones to charge this bar.</p>;
  const top = mix.slice(0, 4);
  return (
    <div className="tcg-energy">
      <div className="energy-bar" aria-hidden="true">
        {mix.map((m) => (
          <span
            key={m.type}
            className={`energy-seg type-${m.type}`}
            style={{ flexGrow: m.share }}
          />
        ))}
      </div>
      {legend ? (
        <ul className="energy-legend" aria-label="Skill types">
          {top.map((m) => (
            <li key={m.type}>
              <TypeGlyph type={m.type} />
              {SKILL_TYPE_LABEL[m.type]}{" "}
              <span className="sw-numeric">{Math.round(m.share * 100)}%</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export interface TradingCardProps {
  name: string;
  handle: string;
  headline: string;
  finish: CardFinish;
  summary: CardSummary;
  memberSince: Date;
  /** Heading level for the name: h1 on the public page, h2/h3 in previews. */
  as?: "h1" | "h2" | "h3";
  size?: "full" | "mini";
  /** The headshot's URL, if they added one. */
  photoUrl?: string | null;
  /** Flair the owner pinned (up to three). */
  flair?: readonly FlairId[];
}

/** The owner's pinned flair as small chips. Marks are decoration; the words carry the meaning. */
export function FlairList({
  flair,
  className = "",
}: {
  flair: readonly string[];
  className?: string;
}) {
  const items = flair.map(flairInfo).filter((f) => f !== null);
  if (!items.length) return null;
  return (
    <ul className={`flair-list ${className}`.trim()} aria-label="Flair">
      {items.map((f) => (
        <li key={f.id} className="flair-chip" data-flair={f.id}>
          <span className="flair-mark" aria-hidden="true">
            {f.mark}
          </span>
          {f.label}
        </li>
      ))}
    </ul>
  );
}

/** Up to four earned badges as medals on the face of the card. */
function BadgeRow({ summary }: { summary: CardSummary }) {
  const badges = featuredBadges(summary.achievements);
  if (!badges.length) return null;
  const more = summary.achievements.filter((a) => a.earned).length - badges.length;
  return (
    <ul className="tcg-badges" aria-label="Badges">
      {badges.map((b) => (
        <li key={b.id} className="tcg-badge" title={`${b.name}: ${b.description}`}>
          <span className="medal" aria-hidden="true">
            {MEDAL[b.id] ?? "•"}
          </span>
          <span className="sw-visually-hidden">{b.name}</span>
        </li>
      ))}
      {more > 0 ? (
        <li className="tcg-badge-more sw-numeric">
          +{more}
          <span className="sw-visually-hidden"> more {more === 1 ? "badge" : "badges"}</span>
        </li>
      ) : null}
    </ul>
  );
}

export function TradingCard({
  name,
  handle,
  headline,
  finish,
  summary,
  memberSince,
  as: H = "h2",
  size = "full",
  photoUrl = null,
  flair = [],
}: TradingCardProps) {
  const types = summary.mix.slice(0, 2).map((m) => SKILL_TYPE_LABEL[m.type]);
  return (
    <article
      className={`tcg tcg-${size}`}
      data-finish={finish}
      data-rarity={summary.rarity}
      aria-label={`${name}’s samepath card`}
    >
      <div className="tcg-frame">
        <header className="tcg-top">
          <H className="tcg-name">{name}</H>
          <RarityMark rarity={summary.rarity} />
        </header>
        <CardArt name={name} seed={handle} photoUrl={photoUrl} />
        <p className="tcg-typeline">
          <span>{types.length ? `${types.join(" · ")} type` : "Unclassified"}</span>
          {summary.signature ? (
            <span className="tcg-signature">
              <span className="sw-visually-hidden">Signature skill: </span>
              <TypeGlyph type={summary.signature.type} />
              {summary.signature.name}
            </span>
          ) : null}
        </p>
        <p className="tcg-headline">{headline || "No headline yet."}</p>
        <FlairList flair={flair} className="tcg-flair" />
        <dl className="tcg-stats">
          <div>
            <dt>Milestones</dt>
            <dd className="sw-numeric">{summary.blocks}</dd>
          </div>
          <div>
            <dt>Skills</dt>
            <dd className="sw-numeric">{summary.skills.length}</dd>
          </div>
          <div>
            <dt>Outcomes</dt>
            <dd className="sw-numeric">{summary.outcomes}</dd>
          </div>
          <div>
            <dt>Verified</dt>
            <dd className="sw-numeric">{summary.verified}</dd>
          </div>
        </dl>
        <EnergyBar mix={summary.mix} legend={size === "full"} />
        <BadgeRow summary={summary} />
        <footer className="tcg-foot">
          <span>@{handle}</span>
          <span className="sw-numeric">
            Set {memberSince.getUTCFullYear()} · STR {summary.strength}
          </span>
        </footer>
      </div>
      <div className="tcg-glare" aria-hidden="true" />
    </article>
  );
}

const monthLabel = (ym: string | null) =>
  ym
    ? new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("en-US", {
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      })
    : null;

/** The issuer's site, without "www.", for "Check with credly.com". */
export const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "the issuer";
  }
};

/** One experience block as a card in the person's deck. */
export function DeckCard({
  block,
  index,
  total,
  skills,
}: {
  block: ProfileBlock;
  index: number;
  total: number;
  skills: CardSummary["skills"];
}) {
  const stars = new Map(skills.map((s) => [s.name.toLowerCase(), s]));
  const { domains, vouches } = block.verified;
  const proven = domains.length + vouches.length > 0;
  return (
    <li className="deck-card" data-kind={block.type} data-verified={proven || undefined}>
      <div className="deck-top">
        <span className="deck-no sw-numeric">
          <span className="sw-visually-hidden">Card </span>
          {String(index + 1).padStart(2, "0")}
          <span aria-hidden="true">/</span>
          <span className="sw-visually-hidden"> of </span>
          {String(total).padStart(2, "0")}
        </span>
        <span className="deck-kind">{BLOCK_TYPE_LABEL[block.type]}</span>
      </div>
      <h3 className="deck-title">{block.title}</h3>
      {block.org || block.start ? (
        <p className="deck-meta">
          {block.org}
          {block.org && block.start ? " · " : null}
          {block.start && block.type === "certification" ? (
            <span className="sw-numeric">
              Issued {monthLabel(block.start)}
              {block.end ? ` · Expires ${monthLabel(block.end) ?? ""}` : null}
            </span>
          ) : block.start ? (
            <span className="sw-numeric">
              {monthLabel(block.start)} – {monthLabel(block.end) ?? "now"}
            </span>
          ) : null}
        </p>
      ) : null}
      {block.outcomes.length ? (
        <ul className="deck-outcomes">
          {block.outcomes.map((o) => (
            <li key={o} className={/\d/.test(o) ? "is-measured" : undefined}>
              {/\d/.test(o) ? <span className="sw-visually-hidden">Measured: </span> : null}
              {o}
            </li>
          ))}
        </ul>
      ) : null}
      {block.skills.length ? (
        <ul className="deck-skills" aria-label={`Skills in ${block.title}`}>
          {block.skills.map((s) => {
            const stat = stars.get(s.toLowerCase());
            return (
              <li key={s} className={`deck-skill type-${stat?.type ?? "craft"}`}>
                {stat ? <TypeGlyph type={stat.type} /> : null}
                {s}
                {stat ? (
                  <>
                    <span className="skill-stars" aria-hidden="true">
                      {"★".repeat(stat.stars)}
                    </span>
                    <span className="sw-visually-hidden">
                      , used in {stat.uses} {stat.uses === 1 ? "milestone" : "milestones"}
                    </span>
                  </>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      {block.type === "certification" && block.credentialUrl ? (
        <p className="deck-credential">
          <a href={block.credentialUrl} rel="noopener noreferrer nofollow" target="_blank">
            Check this credential with {hostOf(block.credentialUrl)}
            <span className="sw-visually-hidden"> (opens in a new tab)</span>
          </a>
        </p>
      ) : null}
      {block.sampleUrl ? (
        <p className="deck-credential">
          <a href={block.sampleUrl} rel="noopener noreferrer nofollow" target="_blank">
            See the work on {hostOf(block.sampleUrl)}
            <span className="sw-visually-hidden"> (opens in a new tab)</span>
          </a>
        </p>
      ) : null}
      {proven ? (
        <ul className="deck-proof" aria-label={`Verification for ${block.title}`}>
          {domains.map((d) => (
            <li key={d}>
              <ProofMark />
              Verified with work email at {d}
            </li>
          ))}
          {vouches.map((v, i) => (
            <li key={`${v}-${String(i)}`}>
              <ProofMark />
              Vouched for by {VOUCHED_BY[v] ?? VOUCHED_BY.other}
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function ProofMark() {
  return (
    <svg className="proof-mark" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path d="M8 1.5 13.5 4v4c0 3.2-2.3 5.6-5.5 6.5C4.8 13.6 2.5 11.2 2.5 8V4z" />
      <path d="m5.5 8.2 1.8 1.8 3.4-3.6" fill="none" />
    </svg>
  );
}

const MEDAL: Record<string, string> = {
  "first-block": "1",
  stories: "¶",
  measured: "%",
  signature: "★",
  range: "◆",
  builder: "▲",
  learner: "§",
  giving: "♥",
  "whole-story": "∞",
  certified: "◈",
  checkable: "↗",
  verified: "✓",
  vouched: "“",
  complete: "●",
};

/** The badges that say the most about a person, shown first when only a few are featured. */
const RANK = [
  "verified",
  "vouched",
  "complete",
  "checkable",
  "certified",
  "measured",
  "whole-story",
  "signature",
  "giving",
  "range",
  "builder",
  "learner",
  "stories",
  "first-block",
];
const rankOf = (id: string) => {
  const i = RANK.indexOf(id);
  return i < 0 ? RANK.length : i;
};

export function AchievementList({
  items,
  showLocked = false,
  feature,
}: {
  items: CardSummary["achievements"];
  showLocked?: boolean;
  /** Show only this many in full (the most telling); the rest as a quiet line of names. */
  feature?: number;
}) {
  const shown = showLocked ? items : items.filter((a) => a.earned);
  if (!shown.length) return <p className="sw-muted sw-small">No achievements yet.</p>;
  const ordered = feature ? [...shown].sort((x, y) => rankOf(x.id) - rankOf(y.id)) : shown;
  const full = feature ? ordered.slice(0, feature) : ordered;
  const rest = feature ? ordered.slice(feature) : [];
  return (
    <>
      <ul className="achievements">
        {full.map((a) => (
          <li key={a.id} className={a.earned ? "achievement is-earned" : "achievement is-locked"}>
            <span className="medal" aria-hidden="true">
              {MEDAL[a.id] ?? "•"}
            </span>
            <span>
              <strong>{a.name}</strong>
              {showLocked && !a.earned ? (
                <span className="sw-visually-hidden"> (locked)</span>
              ) : null}
              <span className="achievement-desc">{a.description}</span>
            </span>
          </li>
        ))}
      </ul>
      {rest.length ? (
        <ul className="achievements-rest" aria-label="More badges">
          {rest.map((a) => (
            <li key={a.id} className="achievement is-earned is-compact" title={a.description}>
              <strong>{a.name}</strong>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}
