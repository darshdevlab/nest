"use client";

import { createContext, useContext, type ReactNode } from "react";

interface Profile {
  name: string;
  email: string;
}

const ProfileContext = createContext<Profile>({ name: "", email: "" });

export function ProfileProvider({ name, email, children }: Profile & { children: ReactNode }) {
  return <ProfileContext.Provider value={{ name, email }}>{children}</ProfileContext.Provider>;
}

export function useProfile() {
  return useContext(ProfileContext);
}
