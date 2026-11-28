import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["src/main.ts", "src/cli.ts"],
      // sendAlerts is a thin wrapper over runAlerts (tested in @samepath/members).
      thresholds: { lines: 80, functions: 80, branches: 75, statements: 80 },
    },
  },
});
