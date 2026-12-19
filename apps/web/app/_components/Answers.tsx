import { ANSWER_QUESTIONS, type Answers } from "@samepath/members";
import Link from "next/link";
import { saveAnswersAction } from "../saved/application-actions";
import { CopyText } from "./CopyText";
import "./answers.css";

/**
 * Answers you reuse: the questions most application forms ask, answered once on the Applications
 * tab. Open by default until there's an answer, or right after a save.
 */
export function AnswersForm({ answers, open }: { answers: Answers; open: boolean }) {
  const count = Object.keys(answers).length;
  return (
    <section id="answers" className="answers" aria-labelledby="answers-heading">
      <div className="answers-head">
        <h2 id="answers-heading" className="sw-h3">
          Answers you reuse
        </h2>
        <span className="sw-small sw-muted">
          {count
            ? `${String(count)} of ${String(ANSWER_QUESTIONS.length)} answered`
            : "Not set up yet"}
        </span>
      </div>
      <p className="sw-small sw-muted answers-lede">
        Most application forms ask these. Answer them once here, then copy them from any job page
        while you apply. Only you can see them.
      </p>
      <details className="answers-edit" open={open || count === 0}>
        <summary className="sw-small">{count ? "Edit answers" : "Write your answers"}</summary>
        <form action={saveAnswersAction} className="answers-form">
          {ANSWER_QUESTIONS.map((q) => {
            const id = `answer-${q.id}`;
            return (
              <div key={q.id} className="answers-field">
                <label htmlFor={id} className="sw-field-label">
                  {q.label}
                </label>
                <textarea
                  id={id}
                  name={id}
                  className="sw-input textarea"
                  rows={q.max > 300 ? 3 : 2}
                  maxLength={q.max}
                  defaultValue={answers[q.id] ?? ""}
                  aria-describedby={`${id}-hint`}
                />
                <p id={`${id}-hint`} className="sw-small sw-muted">
                  {q.hint}
                </p>
              </div>
            );
          })}
          <div className="answers-actions">
            <button type="submit" className="sw-btn sw-btn-primary sw-btn-sm">
              Save answers
            </button>
          </div>
        </form>
      </details>
    </section>
  );
}

/** On a job page: the saved answers, each with Copy, for filling in the employer's form. */
export function AnswersCopy({ answers }: { answers: Answers }) {
  const filled = ANSWER_QUESTIONS.filter((q) => answers[q.id]);
  if (!filled.length) {
    return (
      <p className="sw-small answers-setup">
        <Link href="/saved?tab=applications#answers">Save answers to common questions</Link> to copy
        them into application forms.
      </p>
    );
  }
  return (
    <details className="answers-copy">
      <summary className="sw-small">Your answers to common questions</summary>
      <ul className="answers-copy-list">
        {filled.map((q) => (
          <li key={q.id}>
            <p className="sw-small answers-q">{q.label}</p>
            <p className="sw-small answers-a">{answers[q.id]}</p>
            <CopyText text={answers[q.id] ?? ""} label={`Copy answer: ${q.label}`} />
          </li>
        ))}
      </ul>
      <p className="sw-small">
        <Link href="/saved?tab=applications#answers">Edit answers</Link>
      </p>
    </details>
  );
}
