// Copied from AgentBits/engitrail-challenge-ai-inference-server by scripts/sync.mjs. Don't edit here.
// A local stand-in for a model inference endpoint, for EngiTrail AI challenges.
//
// It speaks the same wire format as a real Messages API:
//   POST /v1/messages  with headers `x-api-key`, `anthropic-version`, `content-type: application/json`
// and answers with a real-looking message, a real-looking error, or a server-sent event stream.
// Tests script what it does next (slow replies, 429s, 503s, broken JSON, streams that cut off), so
// challenges stay free and deterministic: no paid model calls and no network beyond localhost.
//
// This file is the source of truth. It's copied into each challenge template at
// `test/support/fake-model-server.ts` by `scripts/sync.mjs`; don't edit the copies.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export const API_VERSION = "2023-06-01";

/** What the server does for one request. Anything left out takes the normal default. */
export interface ScriptedReply {
  /** HTTP status. Default 200. A non-2xx status sends an error body (see `error`). */
  status?: number;
  /** The assistant's text for a 200. Default: an echo of the last user message. */
  text?: string;
  /** Several content blocks instead of one, for example `[{type:"text",text:"a"},{type:"tool_use",...}]`. */
  content?: Array<Record<string, unknown>>;
  /** stop_reason for a 200. Default "end_turn". */
  stopReason?: string;
  /** Error type and message for a non-2xx status. Defaults follow the status. */
  error?: { type?: string; message?: string };
  /** Extra response headers, for example `{ "retry-after": "2" }`. */
  headers?: Record<string, string>;
  /** Wait this long before answering. */
  delayMs?: number;
  /** Send this exact body instead (for broken or odd replies). */
  raw?: string;
  /** For a streamed request: the text split into these pieces. Default: about 3 words a piece. */
  chunks?: string[];
  /** For a streamed request: drop the connection after this many text pieces. */
  cutAfter?: number;
  /** Usage to report. Default: roughly 4 characters a token. */
  usage?: { input_tokens: number; output_tokens: number };
}

/** One request the server received, for tests to check. */
export interface RecordedRequest {
  method: string;
  path: string;
  headers: Record<string, string | undefined>;
  body: unknown;
}

/** A reply, or a function that picks the reply from the request (for answers that depend on the prompt). */
export type Reply = ScriptedReply | ((request: RecordedRequest) => ScriptedReply);

export interface FakeModelServer {
  /** Base URL, for example `http://127.0.0.1:53121`. Requests go to `${url}/v1/messages`. */
  url: string;
  /** The only key the server accepts. */
  apiKey: string;
  /** Every request received, oldest first. */
  requests: RecordedRequest[];
  /** Queue replies; each request takes the next one. With the queue empty, the default reply. */
  reply(...replies: Reply[]): void;
  /** Use this for every request once the queue is empty (instead of the echo). */
  replyAlways(reply: Reply): void;
  close(): Promise<void>;
}

export interface FakeModelServerOptions {
  apiKey?: string;
  port?: number;
}

const ERROR_TYPES: Record<number, string> = {
  400: "invalid_request_error",
  401: "authentication_error",
  403: "permission_error",
  404: "not_found_error",
  413: "request_too_large",
  429: "rate_limit_error",
  500: "api_error",
  529: "overloaded_error",
  503: "overloaded_error",
};

const ERROR_MESSAGES: Record<string, string> = {
  invalid_request_error: "The request isn't valid.",
  authentication_error: "invalid x-api-key",
  permission_error: "This key can't use that resource.",
  not_found_error: "Not found.",
  request_too_large: "The request is too large.",
  rate_limit_error: "Too many requests. Slow down and try again.",
  api_error: "Internal server error.",
  overloaded_error: "The model is overloaded. Try again shortly.",
};

/** Roughly 4 characters a token, never 0 for non-empty text. */
export const estimateTokens = (text: string): number => (text ? Math.ceil(text.length / 4) : 0);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const parts: Buffer[] = [];
    req.on("data", (c: Buffer) => parts.push(c));
    req.on("end", () => resolve(Buffer.concat(parts).toString("utf8")));
    req.on("error", reject);
  });
}

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content))
    return content
      .map((b) => (b && typeof b === "object" && "text" in b ? String(b.text) : ""))
      .join("");
  return "";
}

/** Checks the request body the way a real endpoint does; returns an error message or null. */
function invalid(body: unknown): string | null {
  if (!body || typeof body !== "object" || Array.isArray(body))
    return "The body must be a JSON object.";
  const b = body as Record<string, unknown>;
  if (typeof b.model !== "string" || !b.model) return "model: Field required.";
  if (!Number.isInteger(b.max_tokens) || (b.max_tokens as number) < 1)
    return "max_tokens: must be a positive whole number.";
  if (!Array.isArray(b.messages) || b.messages.length === 0)
    return "messages: at least one message is required.";
  for (const [i, m] of (b.messages as unknown[]).entries()) {
    const msg = m as Record<string, unknown> | null;
    if (!msg || (msg.role !== "user" && msg.role !== "assistant"))
      return `messages.${i}.role: must be "user" or "assistant".`;
    if (typeof msg.content !== "string" && !Array.isArray(msg.content))
      return `messages.${i}.content: must be a string or a list of blocks.`;
  }
  if ((b.messages as Array<{ role: string }>)[0].role !== "user")
    return "messages: the first message must use the user role.";
  return null;
}

function sendError(res: ServerResponse, status: number, reply?: ScriptedReply) {
  const type = reply?.error?.type ?? ERROR_TYPES[status] ?? "api_error";
  const message = reply?.error?.message ?? ERROR_MESSAGES[type] ?? "Error.";
  res.writeHead(status, { "content-type": "application/json", ...reply?.headers });
  res.end(JSON.stringify({ type: "error", error: { type, message } }));
}

let messageCounter = 0;

export async function startFakeModelServer(
  options: FakeModelServerOptions = {},
): Promise<FakeModelServer> {
  const apiKey = options.apiKey ?? "test-key-not-secret";
  const requests: RecordedRequest[] = [];
  const queue: Reply[] = [];
  let always: Reply | undefined;

  const server = createServer(async (req, res) => {
    res.on("error", () => {});
    // The caller gave up (for example its timeout fired) before we answered.
    let gone = false;
    res.on("close", () => void (gone = !res.writableFinished));
    const raw = await readBody(req).catch(() => "");
    let body: unknown = undefined;
    try {
      body = raw ? JSON.parse(raw) : undefined;
    } catch {
      body = raw;
    }
    const headers: Record<string, string | undefined> = {};
    for (const [k, v] of Object.entries(req.headers))
      headers[k] = Array.isArray(v) ? v.join(",") : v;
    requests.push({ method: req.method ?? "", path: req.url ?? "", headers, body });

    // Routing and auth come before any scripted reply, as on a real endpoint.
    if (req.url !== "/v1/messages") return sendError(res, 404);
    if (req.method !== "POST")
      return sendError(res, 405, {
        error: { type: "invalid_request_error", message: "Use POST." },
      });
    if (headers["x-api-key"] !== apiKey) return sendError(res, 401);
    if (!headers["anthropic-version"])
      return sendError(res, 400, { error: { message: "anthropic-version: header is required." } });
    if (typeof body === "string" || body === undefined)
      return sendError(res, 400, { error: { message: "The body must be valid JSON." } });
    const problem = invalid(body);
    if (problem) return sendError(res, 400, { error: { message: problem } });

    const next = queue.shift() ?? always ?? {};
    const reply: ScriptedReply =
      typeof next === "function" ? next(requests[requests.length - 1]) : next;
    if (reply.delayMs) await sleep(reply.delayMs);
    if (gone) return;

    if (reply.raw !== undefined) {
      res.writeHead(reply.status ?? 200, { "content-type": "application/json", ...reply.headers });
      return res.end(reply.raw);
    }
    const status = reply.status ?? 200;
    if (status >= 300) return sendError(res, status, reply);

    const b = body as {
      model: string;
      messages: Array<{ role: string; content: unknown }>;
      stream?: boolean;
      system?: unknown;
    };
    const lastUser = [...b.messages].reverse().find((m) => m.role === "user");
    const text = reply.text ?? `You said: ${textOf(lastUser?.content)}`;
    const content = reply.content ?? [{ type: "text", text }];
    const inputText = b.messages.map((m) => textOf(m.content)).join(" ") + textOf(b.system);
    const usage = reply.usage ?? {
      input_tokens: estimateTokens(inputText),
      output_tokens: estimateTokens(content.map((c) => textOf([c])).join("")),
    };
    const id = `msg_fake_${++messageCounter}`;
    const stopReason = reply.stopReason ?? "end_turn";

    if (b.stream === true) {
      res.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-cache",
        ...reply.headers,
      });
      const event = (name: string, data: unknown) =>
        res.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
      event("message_start", {
        type: "message_start",
        message: {
          id,
          type: "message",
          role: "assistant",
          model: b.model,
          content: [],
          stop_reason: null,
          usage: { input_tokens: usage.input_tokens, output_tokens: 0 },
        },
      });
      event("content_block_start", {
        type: "content_block_start",
        index: 0,
        content_block: { type: "text", text: "" },
      });
      const pieces = reply.chunks ?? text.match(/(\S+\s*){1,3}|\s+/g) ?? [text];
      for (const [i, piece] of pieces.entries()) {
        if (reply.cutAfter !== undefined && i >= reply.cutAfter) {
          res.destroy();
          return;
        }
        event("content_block_delta", {
          type: "content_block_delta",
          index: 0,
          delta: { type: "text_delta", text: piece },
        });
        await sleep(1);
        if (gone) return;
      }
      event("content_block_stop", { type: "content_block_stop", index: 0 });
      event("message_delta", {
        type: "message_delta",
        delta: { stop_reason: stopReason },
        usage: { output_tokens: usage.output_tokens },
      });
      event("message_stop", { type: "message_stop" });
      return res.end();
    }

    res.writeHead(200, { "content-type": "application/json", ...reply.headers });
    res.end(
      JSON.stringify({
        id,
        type: "message",
        role: "assistant",
        model: b.model,
        content,
        stop_reason: stopReason,
        usage,
      }),
    );
  });

  await new Promise<void>((resolve) => server.listen(options.port ?? 0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    apiKey,
    requests,
    reply: (...replies) => void queue.push(...replies),
    replyAlways: (reply) => void (always = reply),
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
