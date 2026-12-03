let profile: { name: string; email: string } | null = null;

export function rememberProfile(next: { name: string; email: string }) {
  if (next.name) profile = { name: next.name, email: next.email };
}

export function rememberedProfile() {
  return profile;
}
