import { test } from "node:test";
import assert from "node:assert/strict";
import { tokenDiagnostic } from "../../tools/staging/oauth-diagnostic.mjs";
test("diagnostic never echoes unknown fields or server secrets", () => {
  assert.equal(tokenDiagnostic({error: "SECRET", error_description: "SECRET", access_token: "SECRET"}), "unclassified_error");
  assert.equal(tokenDiagnostic(null), "unclassified_error");
});
test("diagnostic returns only fixed categories for recognized failures", () => {
  assert.equal(tokenDiagnostic({error: "invalid_grant", error_description: "PKCE verifier SECRET expired"}), "invalid_grant [pkce_validation, expired_or_reused_code]");
  assert.equal(tokenDiagnostic({message: "No API key SECRET"}), "unclassified_error [api_key_requirement]");
});
