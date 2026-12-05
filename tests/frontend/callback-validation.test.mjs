import { test } from "node:test";
import assert from "node:assert/strict";
import { callbackOutcome } from "../../tools/staging/callback-validation.mjs";
const outcome = (query, started = true, consumed = false) => callbackOutcome(new URLSearchParams(query), "expected", started, consumed);
test("callback rejects spoofed, duplicate, absent, unstarted and consumed state", () => {
  for (const query of ["code=fake", "state=wrong&code=fake", "state=expected&state=expected&code=fake"]) assert.equal(outcome(query), "invalid_state");
  assert.equal(outcome("state=expected&code=fake", false), "invalid_state");
  assert.equal(outcome("state=expected&code=fake", true, true), "invalid_state");
});
test("denial is distinguished from malformed or other OAuth errors", () => {
  assert.equal(outcome("state=expected&error=access_denied"), "denied");
  for (const suffix of ["error=server_error", "error=access_denied&code=fake", "error=access_denied&error=access_denied"]) assert.equal(outcome("state=expected&" + suffix), "oauth_error");
});
test("token exchange requires exactly one nonempty code", () => {
  assert.equal(outcome("state=expected&code=fake"), "code");
  for (const suffix of ["", "&code=", "&code=one&code=two"]) assert.equal(outcome("state=expected" + suffix), "invalid_code");
});
