export function callbackOutcome(params, expectedState, started, consumed) {
  if (
    !started || consumed || params.getAll("state").length !== 1 ||
    params.get("state") !== expectedState
  ) return "invalid_state";
  if (params.has("error")) {
    return params.getAll("error").length === 1 &&
        params.get("error") === "access_denied" && !params.has("code")
      ? "denied"
      : "oauth_error";
  }
  return params.getAll("code").length === 1 && Boolean(params.get("code"))
    ? "code"
    : "invalid_code";
}
