import type { ResumeDoc } from "@samepath/members";

/**
 * The resume as it will print: one column, plain headings, so what the member sees here is what
 * the PDF and an applicant tracking system will read. `highlight` marks items that match the job.
 */
export function ResumePaper({ doc, highlight = false }: { doc: ResumeDoc; highlight?: boolean }) {
  return (
    <article className="resume-paper" aria-label={`Resume preview for ${doc.name}`}>
      <header>
        <h2 className="resume-name">{doc.name}</h2>
        {doc.headline ? <p className="resume-headline">{doc.headline}</p> : null}
        {doc.contact.length ? <p className="resume-contact">{doc.contact.join("  ·  ")}</p> : null}
      </header>
      {doc.summary ? (
        <section>
          <h3>Summary</h3>
          <p>{doc.summary}</p>
        </section>
      ) : null}
      {doc.sections.map((s) => (
        <section key={s.key}>
          <h3>{s.title}</h3>
          {s.items.map((it) => (
            <div
              key={it.id}
              className={highlight && it.matches > 0 ? "resume-item is-match" : "resume-item"}
            >
              <p className="resume-item-head">
                <strong>{it.title}</strong>
                {it.dates ? <span className="sw-numeric">{it.dates}</span> : null}
              </p>
              {it.org ? <p className="resume-org">{it.org}</p> : null}
              {it.bullets.length ? (
                <ul>
                  {it.bullets.map((b) => (
                    <li key={b}>{b}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          ))}
        </section>
      ))}
      {doc.skills.length ? (
        <section>
          <h3>Skills</h3>
          <p>{doc.skills.join(", ")}</p>
        </section>
      ) : null}
      {doc.languages ? (
        <section>
          <h3>Languages</h3>
          <p>{doc.languages}</p>
        </section>
      ) : null}
    </article>
  );
}
