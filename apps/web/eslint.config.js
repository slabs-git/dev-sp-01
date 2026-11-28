import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import jsxA11y from "eslint-plugin-jsx-a11y";

const config = [
  { ignores: [".next/**", "next-env.d.ts", "playwright-report/**", "test-results/**"] },
  ...nextVitals,
  ...nextTs,
  // Accessibility is a quality-bar item: escalate the a11y rules from warnings to errors.
  {
    // Only where Next's config registers the jsx-a11y plugin (not .cjs config files).
    files: ["**/*.{js,jsx,mjs,ts,tsx}"],
    rules: {
      ...Object.fromEntries(Object.keys(jsxA11y.configs.strict.rules).map((r) => [r, "error"])),
      // Deprecated: demands a label both wrap and reference its control. label-has-associated-control
      // (still on) covers the real requirement, and axe checks rendered pages in e2e.
      "jsx-a11y/label-has-for": "off",
      // Can't see htmlFor/id pairs across elements; axe verifies every control's name at runtime.
      "jsx-a11y/control-has-associated-label": "off",
    },
  },
];

export default config;
