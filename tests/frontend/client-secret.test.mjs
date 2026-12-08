import { test } from "node:test";
import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { basicClientAuthorization, readHiddenSecret } from "../../tools/staging/client-secret.mjs";

function terminal() {
  const input = new PassThrough();
  input.isTTY = true;
  input.setRawMode = value => { input.isRaw = value; };
  let printed = "";
  return { input, output: { write: value => { printed += value; } }, printed: () => printed };
}
test("Basic encodes credentials including reserved characters", () => {
  const encoded = basicClientAuthorization("fixture:id", "fake +secret:");
  assert.equal(Buffer.from(encoded.slice(6), "base64").toString(), "fixture%3Aid:fake+%2Bsecret%3A");
});
test("hidden input accepts paste and backspace without echo and restores terminal", async () => {
  const t = terminal();
  const result = readHiddenSecret(t.input, t.output);
  t.input.write("fake-secretX");
  t.input.write("\x7f\r");
  assert.equal(await result, "fake-secret");
  assert.equal(t.printed().includes("fake-secret"), false);
  assert.equal(t.input.isRaw, false);
  assert.equal(t.input.isPaused(), true);
  assert.equal(t.input.listenerCount("keypress"), 0);
});
test("cancellation discards input and restores terminal without echo", async () => {
  const t = terminal();
  const result = readHiddenSecret(t.input, t.output);
  t.input.write("fake-secret\x03");
  await assert.rejects(result, /cancelled/);
  assert.equal(t.input.isRaw, false);
  assert.equal(t.printed().includes("fake-secret"), false);
});
test("empty and non-interactive input fail closed", async () => {
  const t = terminal();
  const result = readHiddenSecret(t.input, t.output);
  t.input.write("\r");
  await assert.rejects(result, /empty/);
  await assert.rejects(readHiddenSecret(new PassThrough(), t.output), /interactive/);
});
