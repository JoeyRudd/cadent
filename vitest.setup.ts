import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// Runs before every test file. Tests must never reach the real database or Garmin token folder, which
// the code falls back to when these are unset (a first account moves the token files, and migrates
// the database). A test that needs its own location stubs these again.
const scratch = mkdtempSync(path.join(tmpdir(), "cadent-test-"));
process.env.CADENT_DB = path.join(scratch, "cadent.db");
process.env.GARMINTOKENS = path.join(scratch, "tokens");
