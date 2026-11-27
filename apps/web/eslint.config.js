import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import jsxA11y from "eslint-plugin-jsx-a11y";

const config = [
  { ignores: [".next/**", "next-env.d.ts", "playwright-report/**", "test-results/**"] },
  ...nextVitals,
  ...nextTs,
  // Accessibility is a quality-bar item: escalate the a11y rules from warnings to errors.
  { rules: Object.fromEntries(Object.keys(jsxA11y.configs.strict.rules).map((r) => [r, "error"])) },
];

export default config;
