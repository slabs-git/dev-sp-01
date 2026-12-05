import type { ReactNode } from "react";

/** Empty and zero-result states. Carries the arch motif; garden language is allowed here. */
export function EmptyState({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="sw-empty">
      <div className="sw-empty-arch" aria-hidden="true" />
      <h2 className="sw-h2">{title}</h2>
      {children ? <p>{children}</p> : null}
      {action}
    </div>
  );
}
