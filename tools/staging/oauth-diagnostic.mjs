// Only fixed labels may leave the process; never echo server response text.
export function tokenDiagnostic(body) {
  const allowed = [
    "invalid_request",
    "invalid_client",
    "invalid_grant",
    "unauthorized_client",
    "unsupported_grant_type",
    "invalid_scope",
    "server_error",
  ];
  const code = allowed.includes(body?.error)
    ? body.error
    : "unclassified_error";
  const text = [body?.error_description, body?.msg, body?.message].filter((x) =>
    typeof x === "string"
  ).join(" ").toLowerCase();
  const hints = [];
  if (/api.?key/.test(text)) hints.push("api_key_requirement");
  if (/pkce|verifier|challenge/.test(text)) hints.push("pkce_validation");
  if (/client.secret|client authentication/.test(text)) {
    hints.push("client_authentication");
  }
  if (/redirect/.test(text)) hints.push("redirect_validation");
  if (/expired|already used|already been used/.test(text)) {
    hints.push("expired_or_reused_code");
  }
  return code + (hints.length ? " [" + hints.join(", ") + "]" : "");
}
