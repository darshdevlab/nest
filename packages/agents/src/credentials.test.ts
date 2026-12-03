import { describe, expect, it } from "vitest";
import { credentialFieldsFromDocs } from "./credentials";

describe("credentialFieldsFromDocs", () => {
  it("asks for one token when the docs do not name a credential", () => {
    const fields = credentialFieldsFromDocs("Calendly API documentation for GET /users/me.");
    expect(fields.map((field) => field.label)).toEqual(["API token"]);
  });

  it("reads a personal access token from the docs", () => {
    const fields = credentialFieldsFromDocs("Auth is a personal access token on Authorization: Bearer.");
    expect(fields.map((field) => field.id)).toEqual(["token"]);
  });

  it("reads an API key and a secret as separate fields", () => {
    const fields = credentialFieldsFromDocs("Send the API key and the API secret on every request.");
    expect(fields.map((field) => field.label)).toEqual(["API key", "API secret"]);
  });

  it("reads client id, client secret, and a workspace id", () => {
    const fields = credentialFieldsFromDocs("OAuth client id and client secret. Also send the workspace id.");
    expect(fields.map((field) => field.id)).toEqual(["client-id", "client-secret", "workspace-id"]);
  });

  it("gives each named API its own key", () => {
    const fields = credentialFieldsFromDocs("Billing API key for invoices. CRM API key for contacts.");
    expect(fields.map((field) => field.label)).toEqual(["Billing API key", "CRM API key"]);
  });
});
