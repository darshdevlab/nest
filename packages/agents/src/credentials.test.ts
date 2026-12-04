import { describe, expect, it } from "vitest";
import { credentialFieldsFromDocs, integrationSecretHost, missingCredentialFields, reusableVendorSecret, testOnlyIntegrationIds } from "./credentials";

describe("credentialFieldsFromDocs", () => {
  it("names one key for the service and the endpoints in the docs", () => {
    const fields = credentialFieldsFromDocs("Calendly API documentation for GET /users/me.");
    expect(fields.map((field) => field.label)).toEqual(["Calendly API key"]);
    expect(fields[0]?.endpoints).toEqual(["GET /users/me"]);
  });

  it("reads a personal access token as its own field", () => {
    const fields = credentialFieldsFromDocs("Auth is a personal access token on Authorization: Bearer.");
    expect(fields.map((field) => field.label)).toEqual(["Personal access token"]);
    expect(fields.map((field) => field.id)).toEqual(["personal-access-token"]);
    expect(fields[0]?.purpose).toBe("used to call this API");
  });

  it("names the purpose of a Calendly key from the documented reads", () => {
    const fields = credentialFieldsFromDocs("Calendly API\nGET /users/me\nGET /organization_memberships");
    expect(fields[0]?.label).toBe("Calendly API key");
    expect(fields[0]?.purpose).toBe("used to read users and memberships");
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

  it("uses one field per endpoint when each endpoint needs its own key", () => {
    const fields = credentialFieldsFromDocs("Each endpoint needs its own key. GET /users and GET /events.");
    expect(fields.map((field) => field.label)).toEqual(["GET /users API key", "GET /events API key"]);
  });

  it("covers the Calendly read group with one key", () => {
    const fields = credentialFieldsFromDocs("Calendly API\nGET /users/me\nGET /organization_memberships\nBearer token in the Tool Gateway");
    expect(fields.map((field) => field.label)).toEqual(["Calendly API key"]);
    expect(fields[0]?.endpoints).toEqual(["GET /users/me", "GET /organization_memberships"]);
  });

  it("asks only for a personal access token when the docs also mention OAuth and per-endpoint keys", () => {
    const fields = credentialFieldsFromDocs(
      [
        "GitHub REST API",
        "Authenticate with a personal access token. You can also create an OAuth app with a client id and client secret.",
        "Each endpoint needs its own key.",
        "GET /user",
        "GET /orgs/{org}/members",
        "GET /repos/{owner}/{repo}",
      ].join("\n"),
    );
    expect(fields.map((field) => field.id)).toEqual(["personal-access-token"]);
    expect(fields.map((field) => field.label)).toEqual(["Personal access token"]);
  });

  it("treats a saved API key as the personal access token", () => {
    const fields = credentialFieldsFromDocs("Auth is a personal access token on Authorization: Bearer.");
    const integrationId = "int-1";
    const secrets = [{ host: integrationSecretHost(integrationId, "api-key") }];
    expect(missingCredentialFields(fields, secrets, integrationId)).toEqual([]);
    expect(missingCredentialFields(fields, [], integrationId).map((field) => field.id)).toEqual(["personal-access-token"]);
  });
});


describe("reusableVendorSecret", () => {
  const testCalendly = { id: "test-1", app: "Calendly", name: "Calendly", host: "api.calendly.com", docsUrl: "https://developer.calendly.com/api-docs" };
  const liveCalendly = { id: "live-1", app: "Calendly", name: "Calendly Live", host: "api.calendly.com", docsUrl: "https://developer.calendly.com/api-docs" };
  const liveGithub = { id: "live-2", app: "GitHub", name: "GitHub Live", host: "docs.github.com", docsUrl: "https://docs.github.com/en/rest/users/users" };

  it("finds the Test key for the same vendor and ignores a different vendor", () => {
    const secrets = [{ host: integrationSecretHost("test-1", "api-key"), hint: "••••6LFA" }];
    const found = reusableVendorSecret(liveCalendly, [testCalendly, liveCalendly, liveGithub], secrets, ["test-1"]);
    expect(found).toMatchObject({ sourceIntegrationId: "test-1", sourceName: "Calendly", hint: "••••6LFA", fieldId: "api-key" });
    expect(reusableVendorSecret(liveGithub, [testCalendly, liveGithub], secrets, ["test-1"])).toBeNull();
  });

  it("does not reuse a sample or a Live sibling key", () => {
    const sample = { ...testCalendly, id: "sample-1", sample: true };
    const secrets = [{ host: integrationSecretHost("sample-1", "api-key"), hint: "••••demo" }];
    expect(reusableVendorSecret(liveCalendly, [sample, liveCalendly], secrets, ["sample-1"])).toBeNull();
    expect(testOnlyIntegrationIds([
      { integrationId: "test-1", simulated: true },
      { integrationId: "live-1", simulated: false },
      { integrationId: "both", simulated: true },
      { integrationId: "both", simulated: false },
    ])).toEqual(["test-1"]);
  });
});
