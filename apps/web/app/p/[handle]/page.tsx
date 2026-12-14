import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import {
  cardSummary,
  getPublicProfile,
  getPublicSettings,
  SKILL_TYPE_LABEL,
} from "@samepath/members";
import { buttonClasses } from "@samepath/ui";
import { db } from "@/lib/db";
import { currentUserId } from "@/lib/session";
import { siteUrl } from "@/lib/urls";
import { HoloCard } from "../../_components/HoloCard";
import { ShareKit } from "../../_components/ShareKit";
import {
  AchievementList,
  DeckCard,
  EnergyBar,
  hostOf,
  TradingCard,
  TypeGlyph,
} from "../../_components/TradingCard";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ handle: string }> };

const load = cache(async (handle: string) => getPublicProfile(db(), decodeURIComponent(handle)));

const REMOTE: Record<string, string> = {
  remote: "Remote",
  hybrid: "Hybrid",
  onsite: "On-site",
  unknown: "",
};

const monthLabel = (ym: string) =>
  new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const p = await load((await params).handle);
  if (!p) return { title: "Card not found", robots: { index: false } };
  const description =
    p.headline || `${p.displayName}’s skills, outcomes and experience on samepath.`;
  return {
    title: `${p.displayName} (@${p.handle})`,
    description,
    alternates: { canonical: `/p/${p.handle}` },
    // Public, but kept out of search engines unless the owner opts in.
    robots: p.isIndexable ? { index: true, follow: true } : { index: false, follow: false },
    openGraph: {
      title: `${p.displayName} on samepath`,
      description,
      url: `/p/${p.handle}`,
      type: "profile",
    },
    twitter: { card: "summary_large_image", title: `${p.displayName} on samepath`, description },
  };
}

export default async function PublicCardPage({ params }: Props) {
  const p = await load((await params).handle);
  if (!p) notFound();
  const viewer = await currentUserId();
  const isOwner = viewer ? (await getPublicSettings(db(), viewer)).handle === p.handle : false;
  const summary = cardSummary(p);
  const url = `${siteUrl()}/p/${p.handle}`;
  const looking = [
    p.targetTitles.join(", "),
    [p.locations.join(", "), REMOTE[p.remotePref]].filter(Boolean).join(" · "),
  ].filter(Boolean);
  const earned = summary.achievements.filter((a) => a.earned).length;

  return (
    <div className="sw-container card-page" data-finish={p.cardFinish}>
      {isOwner ? (
        <p className="notice owner-notice" role="status">
          This is your public card. Anyone with the link can see it.{" "}
          <Link href="/profile#card">Edit your card</Link>
        </p>
      ) : null}

      <section className="card-hero" aria-label="Card">
        <div className="card-stage">
          <HoloCard>
            <TradingCard
              as="h1"
              name={p.displayName}
              handle={p.handle}
              headline={p.headline}
              finish={p.cardFinish}
              summary={summary}
              memberSince={p.memberSince}
              photoUrl={p.photoVersion ? `/p/${p.handle}/photo?v=${p.photoVersion}` : null}
              flair={p.flair}
            />
          </HoloCard>
        </div>

        <div className="card-side">
          {looking.length ? (
            <section aria-labelledby="looking-heading" className="card-panel">
              <h2 id="looking-heading" className="panel-label">
                Looking for
              </h2>
              {looking.map((l) => (
                <p key={l} className="looking-line">
                  {l}
                </p>
              ))}
            </section>
          ) : null}

          {isOwner ? <ShareKit url={url} handle={p.handle} name={p.displayName} isOwner /> : null}

          <section aria-labelledby="types-heading" className="card-panel">
            <h2 id="types-heading" className="panel-label">
              Skill types
            </h2>
            <EnergyBar mix={summary.mix} legend={false} />
            {summary.mix.length ? (
              <ul className="type-table">
                {summary.mix.map((m) => (
                  <li key={m.type}>
                    <span className={`type-chip type-${m.type}`}>
                      <TypeGlyph type={m.type} />
                      {SKILL_TYPE_LABEL[m.type]}
                    </span>
                    <span className="type-skills">
                      {summary.skills
                        .filter((s) => s.type === m.type)
                        .slice(0, 6)
                        .map((s) => s.name)
                        .join(", ")}
                    </span>
                    <span className="sw-numeric type-share">{Math.round(m.share * 100)}%</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>

          <section aria-labelledby="ach-heading" className="card-panel">
            <h2 id="ach-heading" className="panel-label">
              Badges{" "}
              <span className="sw-numeric">
                {earned}/{summary.achievements.length}
              </span>
            </h2>
            <AchievementList items={summary.achievements} feature={3} />
          </section>

          {summary.certifications.length ? (
            <section aria-labelledby="certs-heading" className="card-panel">
              <h2 id="certs-heading" className="panel-label">
                Certifications <span className="sw-numeric">{summary.certifications.length}</span>
              </h2>
              <ul className="cert-shelf">
                {summary.certifications.map((c) => (
                  <li
                    key={`${c.title}-${c.issued ?? ""}`}
                    className="cert"
                    data-expired={c.expired || undefined}
                  >
                    <span className="cert-seal" aria-hidden="true">
                      ◈
                    </span>
                    <span className="cert-body">
                      <strong>{c.title}</strong>
                      <span className="cert-meta">
                        {[c.issuer, c.issued ? `Issued ${monthLabel(c.issued)}` : null]
                          .filter(Boolean)
                          .join(" · ")}
                        {c.expires ? (
                          <>
                            {" · "}
                            {c.expired ? "Expired" : "Valid until"} {monthLabel(c.expires)}
                          </>
                        ) : null}
                      </span>
                      {c.credentialUrl ? (
                        <a
                          className="cert-check"
                          href={c.credentialUrl}
                          target="_blank"
                          rel="noopener noreferrer nofollow"
                        >
                          Check with {hostOf(c.credentialUrl)}
                          <span className="sw-visually-hidden"> (opens in a new tab)</span>
                        </a>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {/* Visitors meet the card first and the share links last; the owner came to share. */}
          {isOwner ? null : (
            <ShareKit url={url} handle={p.handle} name={p.displayName} isOwner={false} />
          )}
        </div>
      </section>

      <section aria-labelledby="deck-heading" className="deck">
        <div className="deck-head">
          <h2 id="deck-heading" className="sw-h2">
            The deck
          </h2>
          <p className="sw-muted">
            {p.blocks.length
              ? `${p.blocks.length} ${p.blocks.length === 1 ? "card" : "cards"}, most recent first. Stars show how often a skill comes up.`
              : "No cards in this deck yet."}
          </p>
        </div>
        {p.blocks.length ? (
          <ol className="deck-grid">
            {p.blocks.map((b, i) => (
              <DeckCard
                key={b.id}
                block={b}
                index={i}
                total={p.blocks.length}
                skills={summary.skills}
              />
            ))}
          </ol>
        ) : null}
      </section>

      {!viewer ? (
        <aside className="card-cta" aria-labelledby="cta-heading">
          <h2 id="cta-heading" className="sw-h3">
            Make your own card
          </h2>
          <p className="sw-muted">
            Build a profile one milestone at a time, see how you match real jobs that show their
            pay, and share it when you’re ready.
          </p>
          <Link
            className={buttonClasses({ variant: "primary" })}
            href="/signin?next=%2Fprofile%23card"
          >
            Start your profile
          </Link>
        </aside>
      ) : null}
    </div>
  );
}
