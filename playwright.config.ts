import { defineConfig } from "@playwright/test";

const seedEmail = "darsh.dave@cloudeagle.ai";
const seedPassword = "darsh2210";
const seedName = "Darsh Dave";
process.env.SEED_ADMIN_EMAIL = seedEmail;
process.env.SEED_ADMIN_PASSWORD = seedPassword;
process.env.SEED_ADMIN_NAME = seedName;
process.env.SEED_ADMIN_ORG = "CloudEagle";

export default defineConfig({
  testDir: "apps/web/e2e",
  timeout: 60_000,
  workers: 1,
  use: { baseURL: "http://127.0.0.1:3210" },
  webServer: {
    command: "pnpm --filter web start --port 3210",
    url: "http://127.0.0.1:3210",
    reuseExistingServer: false,
    timeout: 180_000,
    env: {
      NEST_DB: "pglite",
      NEST_WORKFLOW: "inline",
      BETTER_AUTH_SECRET: "test-only-better-auth-secret-32chars",
      BETTER_AUTH_URL: "http://127.0.0.1:3210",
      TOKEN_ENCRYPTION_KEY: "test-only-token-key",
      SEED_ADMIN_EMAIL: seedEmail,
      SEED_ADMIN_PASSWORD: seedPassword,
      SEED_ADMIN_NAME: seedName,
      SEED_ADMIN_ORG: "CloudEagle",
    },
  },
});
