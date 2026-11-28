import type { ReactNode } from "react";
import { cx } from "./cx";

export interface StatCardProps {
  label: string;
  value: ReactNode;
  unit?: string | undefined;
  delta?: string | undefined;
  trend?: "up" | "down" | "flat" | undefined;
  /** Which direction is good for this metric. */
  goodWhen?: "up" | "down" | undefined;
  target?: string | undefined;
  className?: string | undefined;
}

const ARROW = { up: "↗", down: "↘", flat: "→" } as const;

export function StatCard({
  label,
  value,
  unit,
  delta,
  trend = "flat",
  goodWhen = "up",
  target,
  className,
}: StatCardProps) {
  const mood = trend === "flat" ? "flat" : trend === goodWhen ? "good" : "bad";
  return (
    <div className={cx("sw-stat", className)}>
      <div className="sw-stat-label">{label}</div>
      <div className="sw-stat-value">
        {value}
        {unit ? <span className="sw-stat-unit">{unit}</span> : null}
      </div>
      {delta || target ? (
        <div className="sw-stat-foot">
          {delta ? (
            <span className={`sw-stat-delta sw-stat-${mood}`}>
              <span aria-hidden="true">{ARROW[trend]} </span>
              {delta}
            </span>
          ) : null}
          {target ? <span className="sw-stat-target">Target {target}</span> : null}
        </div>
      ) : null}
    </div>
  );
}
