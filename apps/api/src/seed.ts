import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { eq } from "drizzle-orm";
import { authAccount, authUser, memberships, organizations } from "@nest/db";

type Row = Record<string, unknown>;

interface SeedDb {
  select: () => {
    from: (table: unknown) => {
      where: (clause: unknown) => Promise<Row[]>;
    };
  };
  insert: (table: unknown) => {
    values: (value: unknown) => Promise<unknown> & {
      onConflictDoUpdate: (config: unknown) => Promise<unknown>;
    };
  };
  update: (table: unknown) => {
    set: (value: unknown) => {
      where: (clause: unknown) => Promise<unknown>;
    };
  };
}

export async function provisionCredential(
  db: unknown,
  input: { email: string; password: string; name: string },
): Promise<string> {
  const database = db as SeedDb;
  const email = input.email.trim().toLowerCase();
  const now = new Date();
  const hash = await hashPassword(input.password);
  const found = await database.select().from(authUser).where(eq(authUser.email, email));
  const existingId = typeof found[0]?.id === "string" ? found[0].id : "";
  const userId = existingId || randomUUID();
  if (!existingId) {
    await database.insert(authUser).values({
      id: userId,
      name: input.name,
      email,
      emailVerified: true,
      image: null,
      createdAt: now,
      updatedAt: now,
    });
  } else {
    await database.update(authUser).set({ name: input.name, updatedAt: now }).where(eq(authUser.id, userId));
  }
  const accounts = await database.select().from(authAccount).where(eq(authAccount.userId, userId));
  const credential = accounts.find((row) => row.providerId === "credential");
  if (credential && typeof credential.id === "string") {
    await database.update(authAccount).set({ password: hash, updatedAt: now }).where(eq(authAccount.id, credential.id));
  } else {
    await database.insert(authAccount).values({
      id: randomUUID(),
      accountId: userId,
      providerId: "credential",
      userId,
      password: hash,
      createdAt: now,
      updatedAt: now,
    });
  }
  return userId;
}

/** Creates the preview admin when the seed env vars are set. The password stays in the environment. */
export async function ensureSeedAdmin(db: unknown): Promise<void> {
  const email = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;
  const name = process.env.SEED_ADMIN_NAME?.trim();
  if (!email || !password || password.length < 8 || !name) return;
  const database = db as SeedDb;
  const userId = await provisionCredential(db, { email, password, name });
  const domain = email.split("@")[1] || "cloudeagle.ai";
  const orgName = process.env.SEED_ADMIN_ORG?.trim() || "CloudEagle";
  const existingOrg = await database.select().from(organizations).where(eq(organizations.domain, domain));
  let orgId = typeof existingOrg[0]?.id === "string" ? existingOrg[0].id : "";
  if (!orgId) {
    orgId = randomUUID();
    await database.insert(organizations).values({ id: orgId, name: orgName, domain });
  }
  await database
    .insert(memberships)
    .values({ userId, organizationId: orgId, role: "admin" })
    .onConflictDoUpdate({
      target: memberships.userId,
      set: { organizationId: orgId, role: "admin" },
    });
}
