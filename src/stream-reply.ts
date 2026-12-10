// Stream a model's reply: show each piece of text as it arrives, then return the whole reply.
//
// Two parts:
// 1. createSseParser(): turns raw text, which arrives in chunks of any size, into whole events.
// 2. streamReply(): opens the stream (openStream in src/model-client.ts) and reads it with your
//    parser.
import { ModelError, openStream, type ModelClientOptions } from "./model-client.ts";

/** One server-sent event. */
export interface SseEvent {
  /** From the `event:` line; "message" when there isn't one. */
  event: string;
  /** The `data:` lines, joined with "\n". */
  data: string;
}

export interface SseParser {
  /** Feeds the next chunk of text and returns every event it completed, in order. */
  push(chunk: string): SseEvent[];
}

/**
 * Makes a parser for the server-sent events format. The rules you need:
 * - The text is made of lines ending in "\n" or "\r\n". A chunk can end in the middle of a line,
 *   so keep the unfinished part until the next chunk arrives.
 * - "event: NAME" sets the event's name. "data: TEXT" adds a line of data. Remove one space after
 *   the colon if there is one.
 * - A line starting with ":" is a comment: ignore it. Ignore any other field too.
 * - An empty line ends the event. An event with no data lines is skipped.
 */
export function createSseParser(): SseParser {
  // Hint: keep a `buffer` string, plus the current event name and data lines.
  throw new Error("createSseParser isn't built yet");
}

export interface StreamOptions extends ModelClientOptions {
  /** Called with each piece of text, as soon as it arrives. */
  onText?: (text: string) => void;
}

export interface StreamResult {
  /** All the text pieces joined. */
  text: string;
  /** From message_delta, for example "end_turn" or "max_tokens". */
  stopReason: string | null;
  /** input_tokens from message_start, output_tokens from message_delta. */
  usage: { input_tokens: number; output_tokens: number };
}

/**
 * Streams the reply to `prompt`. Calls `onText` for each text piece and returns the full result.
 * Throws a ModelError of kind "incomplete" if the stream ends (or breaks) before message_stop,
 * and of kind "server" if the stream sends an `error` event.
 */
export async function streamReply(
  prompt: string,
  options: StreamOptions = {},
): Promise<StreamResult> {
  // Hints:
  // - const response = await openStream(prompt, options);
  // - Read response.body with a TextDecoder: `for await (const bytes of response.body!)` and
  //   decoder.decode(bytes, { stream: true }) (a letter like "é" can be split across chunks).
  // - Parse each event's data with JSON.parse and look at its `type`:
  //     message_start        -> message.usage.input_tokens
  //     content_block_delta  -> delta.type "text_delta": delta.text is a piece of text
  //     message_delta        -> delta.stop_reason and usage.output_tokens
  //     message_stop         -> the reply is complete
  //     error                -> error.message says what went wrong
  //   Ignore any other type (for example "ping").
  // - Reading can throw if the connection drops. That's a cut-off stream too, not a crash.
  void ModelError;
  void openStream;
  void prompt;
  void options;
  throw new Error("streamReply isn't built yet");
}
