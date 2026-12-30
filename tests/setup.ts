import "dotenv/config";
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  "postgresql://skillforge:skillforge_test@127.0.0.1:55433/skillforge_test";
if (!new URL(process.env.DATABASE_URL).pathname.endsWith("_test"))
  throw new Error("Refusing tests against a non-test database");
process.env.GENERATION_DEFAULT = "agent";
process.env.SKILLFORGE_MASTER_KEY = Buffer.alloc(32, 7).toString("base64");
process.env.MODEL_PROVIDER = "mock";
process.env.MOCK_MODE = "true";
process.env.BASE_URL = "http://localhost:3000";
