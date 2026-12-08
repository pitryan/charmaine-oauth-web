// Manual staging-only OAuth probe. Never logs or persists codes or tokens.
import { createServer } from "node:http";
import { createHash, randomBytes } from "node:crypto";
import { tokenDiagnostic } from "./oauth-diagnostic.mjs";
import {
  basicClientAuthorization,
  readHiddenSecret,
} from "./client-secret.mjs";
import { callbackOutcome } from "./callback-validation.mjs";

// The original manual fixture was deleted after testing. Future runs require
// an explicitly created staging fixture ID; never enroll a real surface here.
const client = process.argv[2];
if (
  process.argv.length !== 3 ||
  !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(client ?? "")
) {
  console.error(
    "Usage: node tools/staging/manual-browser-fixture.mjs <staging-fixture-client-id>",
  );
  process.exit(1);
}

let clientSecret;
try {
  clientSecret = await readHiddenSecret();
} catch {
  console.error(
    "Secret entry cancelled or unavailable. Run in an interactive PowerShell window and enter a non-empty secret.",
  );
  process.exit(1);
}

const issuer = "https://vaadbtzszqdirjbptrnd.supabase.co/auth/v1";
const local = "http://127.0.0.1:55430";
const callback = local + "/callback";
const verifier = randomBytes(32).toString("base64url");
const state = randomBytes(32).toString("base64url");
const startPath = "/start/" + randomBytes(24).toString("hex");
const authorization = issuer + "/oauth/authorize?" + new URLSearchParams({
  response_type: "code",
  client_id: client,
  redirect_uri: callback,
  scope: "email",
  state,
  code_challenge_method: "S256",
  code_challenge: createHash("sha256").update(verifier).digest("base64url"),
});
let started = false;
let consumed = false;
let timer;
function finish(status) {
  clientSecret = "";
  clearTimeout(timer);
  process.exitCode = status;
  server.close();
}
function reply(res, status, text) {
  res.writeHead(status, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy":
      "default-src 'none'; script-src 'unsafe-inline'; frame-ancestors 'none'",
  });
  // Static content only; remove the authorization code from the address bar.
  res.end(
    "<!doctype html><meta charset='utf-8'><title>Staging fixture</title>" +
      "<script>history.replaceState(null,'','/result')</script><p>" + text +
      "</p>",
  );
}
const server = createServer(async (req, res) => {
  if (req.method !== "GET" || req.headers.host !== "127.0.0.1:55430") {
    reply(res, 400, "Invalid local request.");
    return;
  }
  const url = new URL(req.url, local);
  if (url.pathname === startPath && !started) {
    started = true;
    res.writeHead(302, {
      Location: authorization,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    });
    res.end();
    return;
  }
  if (url.pathname !== "/callback") {
    reply(res, 404, "Not found.");
    return;
  }
  const outcome = callbackOutcome(url.searchParams, state, started, consumed);
  if (outcome === "invalid_state") {
    reply(res, 400, "Callback rejected: invalid state or already used.");
    return;
  }
  consumed = true;
  if (outcome === "denied" || outcome === "oauth_error") {
    reply(
      res,
      400,
      "Authorization was not granted. No token exchange performed.",
    );
    console.log(
      outcome === "denied"
        ? "DENIED: access_denied with matching state; no token exchange performed."
        : "NOT VERIFIED: OAuth error callback; no token exchange performed.",
    );
    finish(outcome === "denied" ? 0 : 1);
    return;
  }
  if (outcome !== "code") {
    reply(res, 400, "Missing authorization code.");
    finish(1);
    return;
  }
  try {
    const response = await fetch(issuer + "/oauth/token", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(20000),
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Authorization: basicClientAuthorization(client, clientSecret),
      },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        redirect_uri: callback,
        code: url.searchParams.get("code"),
        code_verifier: verifier,
      }),
    });
    if (!response.ok) {
      const diagnostic = tokenDiagnostic(
        await response.json().catch(() => null),
      );
      reply(
        res,
        400,
        "Token exchange failed. See terminal status; do not share codes.",
      );
      console.log(
        "NOT VERIFIED: token endpoint HTTP " + response.status + " - " +
          diagnostic,
      );
      finish(1);
      return;
    }
    const tokens = await response.json();
    if (
      typeof tokens.access_token !== "string" || !tokens.access_token ||
      tokens.token_type?.toLowerCase() !== "bearer"
    ) {
      throw new Error("Unexpected response");
    }
    reply(
      res,
      200,
      "PASS: staging fixture callback state and PKCE token exchange. Tokens discarded. You may close this tab.",
    );
    console.log(
      "PASS: staging fixture callback state and PKCE token exchange.",
    );
    console.log(
      "Tokens discarded. Real client identity, persona routing and MCP access are NOT verified by this probe.",
    );
    finish(0);
  } catch {
    reply(res, 500, "Token exchange could not be verified.");
    console.log("NOT VERIFIED: token exchange network or response failure.");
    finish(1);
  }
});
server.on("error", () => {
  clientSecret = "";
  console.error(
    "Cannot bind local callback port 55430. Close the previous fixture runner and retry.",
  );
  clearTimeout(timer);
  process.exitCode = 1;
});
server.listen(55430, "127.0.0.1", () => {
  console.log(
    "Open this one-time local link in an InPrivate/Incognito window:",
  );
  console.log(local + startPath);
  console.log(
    "Log in with your manual staging fixture account. Check the consent app name before approving.",
  );
  console.log(
    "Waiting up to 10 minutes. Ctrl+C cancels. No password, code or token is logged.",
  );
  timer = setTimeout(() => {
    console.log("NOT VERIFIED: timed out.");
    finish(1);
  }, 600000);
});
process.on("SIGINT", () => {
  console.log("Fixture probe stopped.");
  finish(1);
});
