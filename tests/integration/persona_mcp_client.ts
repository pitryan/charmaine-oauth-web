import assert from "node:assert/strict";
import { apiHeaders, object, type TestConfig, textField } from "./oauth.ts";
import { localFetch } from "./safety.ts";

type Json = Record<string, unknown>;
export class McpClient {
  private nextId = 1;
  private session?: string;
  private protocol = "2025-11-25";
  constructor(private config: TestConfig, private token: string) {}
  async response(
    method: string,
    params: Json = {},
    notification = false,
    extraHeaders: Record<string, string> = {},
  ): Promise<Response> {
    const headers = apiHeaders(this.config, this.token);
    headers.set("Content-Type", "application/json");
    headers.set("Accept", "application/json, text/event-stream");
    headers.set("MCP-Protocol-Version", this.protocol);
    if (this.session) headers.set("Mcp-Session-Id", this.session);
    for (const [key, value] of Object.entries(extraHeaders)) {
      headers.set(key, value);
    }
    return await localFetch(this.config.mcpUrl, {
      method: "POST",
      headers,
      body: JSON.stringify({
        jsonrpc: "2.0",
        ...(notification ? {} : { id: this.nextId++ }),
        method,
        params,
      }),
    });
  }
  async request(method: string, params: Json = {}): Promise<Json> {
    const response = await this.response(method, params);
    const raw = await response.text();
    assert.equal(response.status, 200, `MCP ${method} must succeed`);
    this.session = response.headers.get("Mcp-Session-Id") ?? this.session;
    let envelope: unknown;
    try {
      if (response.headers.get("content-type")?.includes("text/event-stream")) {
        const messages = raw.split(/\r?\n\r?\n/).map((event) =>
          event.split(/\r?\n/).filter((line) => line.startsWith("data:")).map((
            line,
          ) => line.slice(5).trimStart()).join("\n")
        ).filter(Boolean).map((data) => JSON.parse(data));
        envelope = messages.find((message) => message.id === this.nextId - 1);
      } else envelope = JSON.parse(raw);
    } catch {
      throw new Error(`MCP ${method} response was not valid JSON/SSE`);
    }
    const message = object(envelope, `Missing MCP ${method} result`);
    assert.ok(!("error" in message), `MCP ${method} returned a protocol error`);
    return object(message.result, `Missing MCP ${method} result object`);
  }
  async initialize(): Promise<void> {
    const result = await this.request("initialize", {
      protocolVersion: this.protocol,
      capabilities: {},
      clientInfo: { name: "charmaine-local-integration", version: "1.0.0" },
    });
    this.protocol = textField(
      result.protocolVersion,
      "Missing negotiated protocol",
    );
    assert.equal(
      object(result.serverInfo, "Missing server information").name,
      "charmaine-mcp",
    );
    const notification = await this.response(
      "notifications/initialized",
      {},
      true,
    );
    await notification.body?.cancel();
    assert.ok(
      notification.status === 202 || notification.status === 200,
      "Initialization notification must be accepted",
    );
  }
  async tool(name: string, args: Json = {}): Promise<Json> {
    const result = await this.toolResult(name, args);
    assert.ok(!result.isError, `${name} must not return a tool error`);
    return result;
  }
  async toolResult(name: string, args: Json = {}): Promise<Json> {
    return await this.request("tools/call", { name, arguments: args });
  }
}
export function contentText(result: Json): string {
  assert.ok(
    Array.isArray(result.content) && result.content.length > 0,
    "Expected MCP content",
  );
  const block = object(result.content[0], "Expected MCP content block");
  assert.equal(block.type, "text");
  return textField(block.text, "Expected MCP text");
}
export function jsonContent(result: Json): Json {
  let value: unknown;
  try {
    value = JSON.parse(contentText(result));
  } catch {
    throw new Error("MCP tool returned invalid JSON content");
  }
  return object(value, "Expected MCP JSON object");
}
