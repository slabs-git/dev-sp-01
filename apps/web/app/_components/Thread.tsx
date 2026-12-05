import type { ThreadMessage } from "@samepath/employers";

const stamp = (d: Date) =>
  d.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
    timeZoneName: "short",
  });

/** A conversation, oldest first. The reader's own messages sit on the right. */
export function Thread({
  messages,
  mineIsCandidate,
}: {
  messages: ThreadMessage[];
  /** The reader is the candidate (true) or the hiring team (false). */
  mineIsCandidate: boolean;
}) {
  if (!messages.length) return null;
  return (
    <ol className="thread" aria-label="Messages">
      {messages.map((m) => {
        const mine = m.fromCandidate === mineIsCandidate;
        return (
          <li key={m.id} className={mine ? "msg is-mine" : "msg"}>
            <p className="msg-meta sw-small">
              <strong>{m.sender}</strong> <span className="sw-muted">{stamp(m.at)}</span>
            </p>
            <p className="msg-body">{m.body}</p>
          </li>
        );
      })}
    </ol>
  );
}
