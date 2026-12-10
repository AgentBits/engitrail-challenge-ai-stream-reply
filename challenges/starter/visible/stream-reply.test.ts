import { afterEach, beforeEach, expect, it } from "vitest";
import { ModelError } from "../../../src/model-client";
import { createSseParser, streamReply } from "../../../src/stream-reply";
import {
  startFakeModelServer,
  type FakeModelServer,
} from "../../../test/support/fake-model-server";

let server: FakeModelServer;
beforeEach(async () => {
  server = await startFakeModelServer();
});
afterEach(async () => {
  await server.close();
});

it("parses events, even when a chunk ends in the middle of one", () => {
  const parser = createSseParser();
  expect(parser.push('event: ping\ndata: {"type":"pi')).toEqual([]);
  expect(parser.push('ng"}\n\nevent: done\ndata: 1\n\n')).toEqual([
    { event: "ping", data: '{"type":"ping"}' },
    { event: "done", data: "1" },
  ]);
});

it("calls onText for each piece and returns the whole reply", async () => {
  server.reply({
    text: "Streams arrive in pieces.",
    chunks: ["Streams ", "arrive ", "in pieces."],
  });
  const seen: string[] = [];
  const result = await streamReply("Hi", {
    baseUrl: server.url,
    apiKey: server.apiKey,
    onText: (t) => seen.push(t),
  });
  expect(seen).toEqual(["Streams ", "arrive ", "in pieces."]);
  expect(result.text).toBe("Streams arrive in pieces.");
  expect(result.stopReason).toBe("end_turn");
});

it("throws an incomplete error when the stream is cut off", async () => {
  server.reply({ text: "one two three", chunks: ["one ", "two ", "three"], cutAfter: 1 });
  const err = await streamReply("Hi", { baseUrl: server.url, apiKey: server.apiKey }).catch(
    (e) => e,
  );
  expect(err).toBeInstanceOf(ModelError);
  expect(err.kind).toBe("incomplete");
});
