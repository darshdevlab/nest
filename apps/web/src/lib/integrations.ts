export type IntegrationStatus =
  | "Live"
  | "Starting"
  | "Building"
  | "Waiting approval"
  | "Needs token"
  | "Waiting for GitHub"
  | "Failing"
  | "Halted";
