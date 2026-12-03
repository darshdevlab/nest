export type IntegrationStatus =
  | "Live"
  | "Building"
  | "Waiting approval"
  | "Needs token"
  | "Waiting for GitHub"
  | "Failing"
  | "Halted";
