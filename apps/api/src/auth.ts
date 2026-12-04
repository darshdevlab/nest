import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { authAccount, authSession, authUser, authVerification } from "@nest/db";
import { GatewayError } from "@nest/gateway";
import { getBackend } from "./store";

type Auth = ReturnType<typeof betterAuth>;

let cached: Promise<Auth> | null = null;

export function resetAuth(): void {
  cached = null;
}

export async function getAuth(): Promise<Auth> {
  if (!cached) {
    cached = create().catch((error: unknown) => {
      cached = null;
      throw error;
    });
  }
  return cached;
}

async function create(): Promise<Auth> {
  const secret = process.env.BETTER_AUTH_SECRET ?? "";
  if (secret.length < 32) {
    throw new GatewayError("BETTER_AUTH_SECRET is not configured.", "config");
  }
  const { db } = await getBackend();
  const baseURL = process.env.BETTER_AUTH_URL || "http://127.0.0.1:3210";
  return betterAuth({
    database: drizzleAdapter(db as never, {
      provider: "pg",
      schema: {
        user: authUser,
        session: authSession,
        account: authAccount,
        verification: authVerification,
      },
    }),
    secret,
    baseURL,
    basePath: "/api/auth",
    emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 8 },
    rateLimit: { enabled: process.env.NEST_DB !== "pglite" },
    trustedOrigins: [
      baseURL,
      "http://127.0.0.1:3210",
      "http://localhost:3000",
      "https://nest.darshdave.com",
      "https://nest-darsh-s-team.vercel.app",
      "https://*.vercel.app",
    ],
  });
}
