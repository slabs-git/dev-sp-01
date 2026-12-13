import type { Metadata } from "next";
import { Button, ButtonLink, Card, Input } from "@samepath/ui";
import { BLOCK_TYPE_LABEL } from "@samepath/members";
import Link from "next/link";
import { ResumePaper } from "../../_components/ResumePaper";
import { loadResume } from "@/lib/resume";
import { requireUserId } from "@/lib/session";
import { saveResumeAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your resume", robots: { index: false } };

type Props = { searchParams: Promise<{ saved?: string; error?: string }> };

/**
 * The resume Samepath builds from the member's Milestones. Edit a Milestone and this follows; the
 * form here only chooses what to show around them. Contact details are blank until the member
 * types them, so nothing private appears on a resume by default.
 */
export default async function ResumePage({ searchParams }: Props) {
  const userId = await requireUserId("/profile/resume");
  const sp = await searchParams;
  const loaded = await loadResume(userId);
  if (!loaded) return null;
  const { profile, settings, doc, hidden } = loaded;
  const fallbackName = doc.name;
  const empty = profile.blocks.length === 0;

  return (
    <div className="sw-container">
      <header className="page-head">
        <p className="sw-small">
          <Link href="/profile">← Your profile</Link>
        </p>
        <h1 className="sw-h1">Your resume</h1>
        <p>
          Built from your Milestones, so it’s always up to date. Choose what to show, then download
          it. To tailor it for a job, open the job and choose “Tailor my resume”.
        </p>
      </header>
      {sp.saved ? (
        <p className="notice" role="status">
          Resume saved.
        </p>
      ) : null}

      {empty ? (
        <Card>
          <p>
            Your resume fills in as you add Milestones.{" "}
            <Link href="/profile#import">Start from the resume you have</Link> or{" "}
            <Link href="/profile#add-block">add a Milestone</Link>.
          </p>
        </Card>
      ) : (
        <div className="resume-layout">
          <div className="resume-preview">
            <div className="resume-downloads">
              <ButtonLink href="/profile/resume/download?format=pdf" variant="primary" download>
                Download PDF
              </ButtonLink>
              <ButtonLink href="/profile/resume/download?format=txt" variant="secondary" download>
                Plain text
              </ButtonLink>
            </div>
            <ResumePaper doc={doc} />
          </div>

          <Card id="resume-settings" className="resume-settings" aria-labelledby="rs-heading">
            <h2 id="rs-heading" className="sw-h3">
              What it shows
            </h2>
            {sp.error ? (
              <p className="sw-field-error" role="alert">
                Check the links: up to 4, each under 200 characters.
              </p>
            ) : null}
            <form action={saveResumeAction} className="block-form">
              <fieldset className="resume-pick">
                <legend className="sw-field-label">Milestones on your resume</legend>
                {profile.blocks.map((b) => (
                  <label key={b.id} className="sw-check">
                    <input
                      type="checkbox"
                      name="show"
                      value={b.id}
                      defaultChecked={!hidden.has(b.id)}
                    />
                    <span>
                      {b.title}
                      <span className="sw-muted">
                        {" "}
                        · {[b.org, BLOCK_TYPE_LABEL[b.type]].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                  </label>
                ))}
              </fieldset>
              <Input
                name="name"
                label="Name"
                maxLength={80}
                defaultValue={settings.name}
                placeholder={settings.name ? undefined : fallbackName}
                hint="As you want employers to see it"
              />
              <div className="sw-field">
                <label htmlFor="summary" className="sw-field-label">
                  Summary
                </label>
                <textarea
                  id="summary"
                  name="summary"
                  className="sw-input textarea"
                  rows={3}
                  maxLength={800}
                  defaultValue={settings.summary}
                  aria-describedby="summary-hint"
                />
                <span id="summary-hint" className="sw-field-hint">
                  Two or three sentences on what you do and what you want next. Optional.
                </span>
              </div>
              <p className="sw-small sw-muted">
                Contact details only appear if you add them here. Your headline comes from{" "}
                <Link href="/profile#preferences">your profile</Link>.
              </p>
              <div className="form-row">
                <Input
                  name="email"
                  type="email"
                  label="Email"
                  maxLength={120}
                  defaultValue={settings.email}
                />
                <Input
                  name="phone"
                  type="tel"
                  label="Phone"
                  maxLength={40}
                  defaultValue={settings.phone}
                />
              </div>
              <Input
                name="location"
                label="Location"
                hint="A city is enough"
                maxLength={80}
                defaultValue={settings.location}
              />
              <div className="sw-field">
                <label htmlFor="links" className="sw-field-label">
                  Links, one per line
                </label>
                <textarea
                  id="links"
                  name="links"
                  className="sw-input textarea"
                  rows={2}
                  defaultValue={settings.links.join("\n")}
                  aria-describedby="links-hint"
                />
                <span id="links-hint" className="sw-field-hint">
                  LinkedIn, GitHub, a portfolio. Up to 4.
                </span>
              </div>
              <Input
                name="languages"
                label="Languages"
                hint="For example: English (native), Spanish (fluent)"
                maxLength={200}
                defaultValue={settings.languages}
              />
              <Button type="submit" variant="primary">
                Save resume
              </Button>
            </form>
          </Card>
        </div>
      )}
    </div>
  );
}
