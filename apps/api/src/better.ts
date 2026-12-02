import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";

const memory = {
  user: [] as unknown[],
  session: [] as unknown[],
  account: [] as unknown[],
  verification: [] as unknown[],
};

const secret = process.env.BETTER_AUTH_SECRET || "nest-preview-demo-only-not-a-production-secret";

export const auth = betterAuth({
  database: memoryAdapter(memory),
  secret,
  baseURL: process.env.BETTER_AUTH_URL || "http://127.0.0.1:3210",
  emailAndPassword: { enabled: true },
  trustedOrigins: [
    "http://127.0.0.1:3210",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
  ],
});

let demoUser: Promise<void> | null = null;

export function ensureDemoUser(): Promise<void> {
  demoUser ??= auth.api
    .signUpEmail({
      body: { email: "darsh@acme.com", password: "password", name: "Darsh Dave" },
    })
    .then(() => undefined);
  return demoUser;
}

export async function verifyWorkEmail(email: string, password: string): Promise<boolean> {
  await ensureDemoUser();
  const response = await auth.api.signInEmail({
    body: { email, password },
    asResponse: true,
  });
  return response.ok;
}
