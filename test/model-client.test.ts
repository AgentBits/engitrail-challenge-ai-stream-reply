import { afterEach, beforeEach, expect, it } from "vitest";
import { ModelError, openStream } from "../src/model-client";
import { startFakeModelServer, type FakeModelServer } from "./support/fake-model-server";

let server: FakeModelServer;
beforeEach(async () => {
  server = await startFakeModelServer();
});
afterEach(async () => {
  await server.close();
});

it("openStream asks for a stream and returns an event stream", async () => {
  const response = await openStream("Hi", { baseUrl: server.url, apiKey: server.apiKey });
  expect(response.headers.get("content-type")).toContain("text/event-stream");
  expect((server.requests[0].body as { stream?: boolean }).stream).toBe(true);
  await response.body?.cancel();
});

it("openStream throws a ModelError when the endpoint refuses", async () => {
  const err = await openStream("Hi", { baseUrl: server.url, apiKey: "wrong" }).catch((e) => e);
  expect(err).toBeInstanceOf(ModelError);
  expect(err.kind).toBe("auth");
  expect(err.status).toBe(401);
});
