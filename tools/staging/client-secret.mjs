import { emitKeypressEvents } from "node:readline";

// OAuth Basic credentials use form-encoding before base64 (RFC 6749 section 2.3.1).
export function basicClientAuthorization(client, secret) {
  const encode = (value) =>
    new URLSearchParams({ v: value }).toString().slice(2);
  return "Basic " +
    Buffer.from(encode(client) + ":" + encode(secret), "utf8").toString(
      "base64",
    );
}

export function readHiddenSecret(
  input = process.stdin,
  output = process.stdout,
) {
  if (!input.isTTY || typeof input.setRawMode !== "function") {
    return Promise.reject(
      new Error("Use an interactive terminal for secret entry."),
    );
  }
  return new Promise((resolve, reject) => {
    let secret = "";
    const previousRaw = Boolean(input.isRaw);
    const cleanup = () => {
      input.removeListener("keypress", keypress);
      input.removeListener("end", ended);
      input.removeListener("error", ended);
      input.setRawMode(previousRaw);
      input.pause(); // No more input is needed; do not keep the runner alive.
      output.write("\n");
    };
    const ended = () => {
      secret = "";
      cleanup();
      reject(new Error("Secret entry cancelled."));
    };
    const keypress = (text, key = {}) => {
      if (
        (key.ctrl && ["c", "d"].includes(key.name)) || key.name === "escape"
      ) {
        ended();
        return;
      }
      if (key.name === "return" || key.name === "enter") {
        const value = secret;
        secret = "";
        cleanup();
        if (value.length) resolve(value);
        else reject(new Error("Client secret cannot be empty."));
        return;
      }
      if (key.name === "backspace") {
        secret = secret.slice(0, -1);
        return;
      }
      // Reject terminal control characters intentionally; never echo input.
      // deno-lint-ignore no-control-regex
      if (!key.ctrl && !key.meta && text && !/[\x00-\x1f\x7f]/.test(text)) {
        secret += text;
        if (secret.length > 8192) ended();
      }
    };
    emitKeypressEvents(input);
    input.setRawMode(true);
    input.on("keypress", keypress);
    input.once("end", ended);
    input.once("error", ended);
    output.write("Paste fixture CLIENT SECRET (hidden), then press Enter: ");
    input.resume();
  });
}
