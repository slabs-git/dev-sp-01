"use client";

import { Button, Input } from "@samepath/ui";
import { useActionState } from "react";
import { createApiKeyAction, revokeApiKeyAction, type CreateKeyState } from "./actions";

export type KeyRow = {
  id: string;
  name: string;
  prefix: string;
  plan: string;
  lastUsed: string | null;
};

/** Create and revoke MCP API keys. A new key's secret is shown once, right after it's made. */
export function ApiKeys({ keys, endpoint }: { keys: KeyRow[]; endpoint: string }) {
  const [state, create, creating] = useActionState<CreateKeyState, FormData>(
    createApiKeyAction,
    null,
  );
  return (
    <div className="sw-stack">
      {state?.token ? (
        <div className="api-key-new" role="status">
          <p>
            <strong>Copy your key now.</strong> We only store a fingerprint of it, so it can’t be
            shown again.
          </p>
          <code className="api-key-secret">{state.token}</code>
          <p className="sw-small sw-muted">
            Use it as <code>Authorization: Bearer …</code>, or for apps that only take a URL:{" "}
            <code>{endpoint}?key=YOUR_KEY</code>
          </p>
        </div>
      ) : null}
      {state?.error ? (
        <p className="sw-field-error" role="alert">
          {state.error}
        </p>
      ) : null}
      {keys.length ? (
        <ul className="api-key-list">
          {keys.map((k) => (
            <li key={k.id}>
              <span>
                <strong>{k.name}</strong> <code>{k.prefix}…</code>{" "}
                <span className="sw-small sw-muted">
                  {k.plan} plan · {k.lastUsed ? `last used ${k.lastUsed}` : "never used"}
                </span>
              </span>
              <form action={revokeApiKeyAction}>
                <input type="hidden" name="id" value={k.id} />
                <Button type="submit" variant="secondary" size="sm">
                  Revoke
                </Button>
              </form>
            </li>
          ))}
        </ul>
      ) : null}
      <form action={create} className="api-key-form">
        <Input name="name" label="Key name" placeholder="Claude desktop" maxLength={60} />
        <div>
          <Button type="submit" disabled={creating}>
            Create API key
          </Button>
        </div>
      </form>
    </div>
  );
}
