import { renderToStaticMarkup as html } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  Badge,
  Button,
  ButtonLink,
  Card,
  Checkbox,
  EmptyState,
  Input,
  Select,
  StatCard,
  Wordmark,
} from "../src/index";

describe("components", () => {
  it("Button defaults to a secondary md button with type=button", () => {
    expect(html(<Button>Save</Button>)).toBe(
      '<button type="button" class="sw-btn sw-btn-secondary sw-btn-md">Save</button>',
    );
  });
  it("Button renders variant, size, block and an aria-hidden icon", () => {
    const out = html(
      <Button variant="primary" size="sm" block icon={<svg />} type="submit">
        Go
      </Button>,
    );
    expect(out).toContain('class="sw-btn sw-btn-primary sw-btn-sm sw-btn-block"');
    expect(out).toContain('type="submit"');
    expect(out).toContain('<span class="sw-btn-icon" aria-hidden="true"><svg></svg></span>');
  });
  it("ButtonLink is an anchor with button styling", () => {
    expect(
      html(
        <ButtonLink href="/jobs" variant="quiet" icon={<svg />}>
          Browse
        </ButtonLink>,
      ),
    ).toContain('<a class="sw-btn sw-btn-quiet sw-btn-md" href="/jobs">');
  });
  it("Badge has a dot unless turned off", () => {
    expect(html(<Badge tone="fern">Remote</Badge>)).toBe(
      '<span class="sw-badge sw-badge-fern"><span class="sw-badge-dot" aria-hidden="true"></span>Remote</span>',
    );
    expect(html(<Badge dot={false}>Draft</Badge>)).toBe(
      '<span class="sw-badge sw-badge-neutral">Draft</span>',
    );
  });
  it("StatCard colours by direction and goodWhen", () => {
    expect(
      html(
        <StatCard
          label="AHT"
          value="5:40"
          delta="-12s"
          trend="down"
          goodWhen="down"
          target="≤ 6:00"
        />,
      ),
    ).toContain("sw-stat-good");
    expect(html(<StatCard label="SL" value={82} unit="%" delta="-3" trend="down" />)).toContain(
      "sw-stat-bad",
    );
    expect(html(<StatCard label="Views" value={10} delta="0" />)).toContain("sw-stat-flat");
    expect(html(<StatCard label="Views" value={10} />)).not.toContain("sw-stat-foot");
  });
  it("Card supports flat", () => {
    expect(html(<Card flat>x</Card>)).toBe('<div class="sw-card sw-card-flat">x</div>');
  });
  it("Input links its label, hint and error", () => {
    const hinted = html(<Input id="q" label="Keyword" hint="Title or skill" />);
    expect(hinted).toContain('<label for="q" class="sw-field-label">Keyword</label>');
    expect(hinted).toContain('aria-describedby="q-hint"');
    const errored = html(<Input id="e" label="Email" hideLabel error="Enter an email" />);
    expect(errored).toContain('class="sw-field-label sw-visually-hidden"');
    expect(errored).toContain('aria-invalid="true"');
    expect(errored).toContain('aria-describedby="e-error"');
    expect(html(<Input label="Auto id" />)).toMatch(
      /<label for="([^"]+)"[^>]*>Auto id<\/label><input id="\1"/,
    );
  });
  it("Select renders options", () => {
    const out = html(
      <Select
        id="s"
        label="Remote"
        options={[
          { value: "", label: "Any" },
          { value: "remote", label: "Remote" },
        ]}
        defaultValue="remote"
      />,
    );
    expect(out).toContain('<option value="remote" selected="">Remote</option>');
    expect(html(<Select label="x" options={[]} error="Pick one" />)).toContain(
      'aria-invalid="true"',
    );
  });
  it("Checkbox wraps its input in the label", () => {
    expect(html(<Checkbox label="Remote only" name="remote" />)).toBe(
      '<label class="sw-check"><input type="checkbox" name="remote"/><span>Remote only</span></label>',
    );
  });
  it("EmptyState and Wordmark", () => {
    expect(
      html(
        <EmptyState title="No jobs yet" action={<a href="/">Home</a>}>
          Try fewer filters.
        </EmptyState>,
      ),
    ).toContain("<p>Try fewer filters.</p>");
    expect(html(<EmptyState title="Empty" />)).not.toContain("<p>");
    expect(html(<Wordmark />)).toContain('aria-label="samepath home"');
  });
});
