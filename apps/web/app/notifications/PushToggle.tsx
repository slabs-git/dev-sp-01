"use client";

import { Button } from "@samepath/ui";
import { useEffect, useState } from "react";

const toKey = (base64: string) => {
  const raw = atob(
    (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"),
  );
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

type State = "loading" | "unsupported" | "blocked" | "off" | "on";

/** Turn push notifications on or off for this browser. */
export function PushToggle({ publicKey }: { publicKey: string }) {
  const [state, setState] = useState<State>("loading");
  const [message, setMessage] = useState("");

  useEffect(() => {
    // Checked after mount: none of these exist during server rendering.
    const check = async (): Promise<State> => {
      if (
        !("serviceWorker" in navigator) ||
        !("PushManager" in window) ||
        !("Notification" in window)
      )
        return "unsupported";
      if (Notification.permission === "denied") return "blocked";
      const reg = await navigator.serviceWorker.getRegistration("/sw.js");
      return (await reg?.pushManager.getSubscription()) ? "on" : "off";
    };
    void check()
      .catch((): State => "off")
      .then(setState);
  }, []);

  const turnOn = async () => {
    setMessage("");
    try {
      const reg = await navigator.serviceWorker.register("/sw.js");
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "blocked" : "off");
        return;
      }
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: toKey(publicKey),
      });
      const res = await fetch("/api/push", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(sub),
      });
      if (!res.ok) throw new Error("save failed");
      setState("on");
      setMessage("Push notifications are on for this browser.");
    } catch {
      setMessage("We couldn’t turn on notifications. Try again.");
    }
  };

  const turnOff = async () => {
    const reg = await navigator.serviceWorker.getRegistration("/sw.js");
    const sub = await reg?.pushManager.getSubscription();
    if (sub) {
      await fetch("/api/push", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ endpoint: sub.endpoint }),
      });
      await sub.unsubscribe();
    }
    setState("off");
    setMessage("Push notifications are off for this browser.");
  };

  return (
    <div className="push-toggle">
      {state === "unsupported" ? (
        <p className="sw-small sw-muted">
          This browser doesn’t support push notifications. On iPhone, add samepath to your Home
          Screen first.
        </p>
      ) : state === "blocked" ? (
        <p className="sw-small sw-muted">
          Notifications are blocked for samepath in this browser’s settings.
        </p>
      ) : state === "on" ? (
        <Button type="button" variant="secondary" size="sm" onClick={() => void turnOff()}>
          Turn off push on this device
        </Button>
      ) : (
        <Button
          type="button"
          variant="primary"
          size="sm"
          disabled={state === "loading"}
          onClick={() => void turnOn()}
        >
          Turn on push notifications
        </Button>
      )}
      <p className="sw-small" role="status">
        {message}
      </p>
    </div>
  );
}
