// The model client from the hello-model challenge, changed to ask for a streamed reply. It's
// already built: you don't need to change this file. Your work is in src/stream-reply.ts.
//
// openStream sends `"stream": true` and, when the endpoint accepts, returns the Response without
// reading it. The reply then arrives bit by bit as server-sent events (SSE), for example:
//
//   event: message_start
//   data: {"type":"message_start","message":{"usage":{"input_tokens":12,"output_tokens":0},...}}
//
//   event: content_block_delta
//   data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hello"}}
//
//   event: message_delta
//   data: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":5}}
//
//   event: message_stop
//   data: {"type":"message_stop"}

export const API_VERSION = "2023-06-01";
export const DEFAULT_BASE_URL = "https://api.anthropic.com";
export const DEFAULT_MODEL = "claude-haiku-5-5";
export const DEFAULT_MAX_TOKENS = 512;
export const DEFAULT_TIMEOUT_MS = 30_000;

/** Settings for one call. Anything left out comes from the environment or the defaults above. */
export interface ModelClientOptions {
  /** Default: the MODEL_API_KEY environment variable. */
  apiKey?: string;
  /** Default: the MODEL_BASE_URL environment variable, else DEFAULT_BASE_URL. */
  baseUrl?: string;
  model?: string;
  maxTokens?: number;
  /** For the whole call, including reading the stream. */
  timeoutMs?: number;
}

/** What went wrong, so callers can decide what to do. */
export type ModelErrorKind =
  | "config" // no API key
  | "invalid_input" // the prompt is empty
  | "auth" // 401 or 403: the key is wrong or not allowed
  | "bad_request" // any other 4xx: the request itself is wrong
  | "server" // 5xx, the endpoint couldn't be reached, or it sent an error event
  | "timeout" // no reply in time
  | "incomplete"; // the stream ended before message_stop

export class ModelError extends Error {
  readonly kind: ModelErrorKind;
  /** The HTTP status, when the endpoint answered. */
  readonly status?: number;

  constructor(kind: ModelErrorKind, message: string, status?: number) {
    super(message);
    this.kind = kind;
    this.status = status;
    this.name = "ModelError";
  }
}

export const isTimeout = (err: unknown) =>
  err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");

function kindFor(status: number): ModelErrorKind {
  if (status === 401 || status === 403) return "auth";
  if (status >= 500) return "server";
  return "bad_request";
}

/**
 * Sends `prompt` asking for a streamed reply. Returns the Response, whose `body` is the event
 * stream, or throws a ModelError if the endpoint refused (any non-2xx answer) or couldn't be reached.
 */
export async function openStream(
  prompt: string,
  options: ModelClientOptions = {},
): Promise<Response> {
  const apiKey = options.apiKey ?? process.env.MODEL_API_KEY;
  if (!apiKey) throw new ModelError("config", "No API key: set MODEL_API_KEY or pass apiKey.");
  if (typeof prompt !== "string" || prompt.trim() === "")
    throw new ModelError("invalid_input", "The prompt is empty.");

  const baseUrl = (options.baseUrl ?? process.env.MODEL_BASE_URL ?? DEFAULT_BASE_URL).replace(
    /\/+$/,
    "",
  );
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  let response: Response;
  try {
    response = await fetch(`${baseUrl}/v1/messages`, {
      method: "POST",
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": API_VERSION,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: options.model ?? DEFAULT_MODEL,
        max_tokens: options.maxTokens ?? DEFAULT_MAX_TOKENS,
        messages: [{ role: "user", content: prompt }],
        stream: true,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    if (isTimeout(err)) throw new ModelError("timeout", `No reply within ${timeoutMs} ms.`);
    throw new ModelError("server", "Couldn't reach the model endpoint.");
  }

  if (!response.ok) {
    let detail: unknown;
    try {
      detail = ((await response.json()) as { error?: { message?: unknown } })?.error?.message;
    } catch {
      detail = undefined;
    }
    const message =
      typeof detail === "string" ? detail : `The endpoint answered ${response.status}.`;
    throw new ModelError(kindFor(response.status), message, response.status);
  }
  return response;
}
