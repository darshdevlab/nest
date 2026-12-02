process.env.NEST_DB = "pglite";
process.env.NEST_WORKFLOW = "inline";
process.env.BETTER_AUTH_SECRET = "test-only-better-auth-secret-32chars";
process.env.BETTER_AUTH_URL = "http://127.0.0.1:3210";
process.env.TOKEN_ENCRYPTION_KEY = "test-only-token-key";
delete process.env.OPENROUTER_API_KEY;
delete process.env.DATABASE_URL;
delete process.env.LLM_MODE;
