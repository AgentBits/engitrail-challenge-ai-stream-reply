# EngiTrail AI challenge: Stream the reply

A practice challenge from the [EngiTrail](https://engitrail.com) AI track. Level: **Beginner**.
Interview type: **coding**.

## The problem

The help-centre chat waits for the model's whole answer before showing anything, so customers
stare at a spinner for ten seconds and many leave. The fix is streaming: the endpoint sends the
reply in small pieces as server-sent events, and the chat shows each piece as soon as it arrives.

`openStream` in `src/model-client.ts` (already built) asks for a streamed reply. Build two things in
`src/stream-reply.ts`:

- `createSseParser()`: turns the raw text, which arrives in chunks of any size, into whole events.
- `streamReply(prompt, options)`: reads the stream, calls `onText` for each piece of text, and
  returns the full text, the stop reason and the token usage. If the stream stops before the
  endpoint says it's finished, it must say so instead of returning half an answer as if it were whole.

The tests run a **fake model endpoint** on your own machine (`test/support/fake-model-server.ts`).
It streams in the real format and can be told to split the text into given pieces or to drop the
connection part-way.

## Constraints

- No new dependencies. Don't change `src/model-client.ts`.
- The parser handles lines ending in `\n` or `\r\n`, chunks that end anywhere (even in the middle of
  a line), `event:` and `data:` fields (several `data:` lines join with `\n`), comment lines that
  start with `:`, and an empty line ending each event. Without an `event:` line the name is
  `message`. Events with no data are skipped.
- `onText` gets each `text_delta` piece in order, as it arrives.
- Usage comes from the stream: `input_tokens` from `message_start`, `output_tokens` and the stop
  reason from `message_delta`. Ignore event types you don't know, such as `ping`.
- Keep the exported names and types in `src/stream-reply.ts` unchanged.

## Done means

- `streamReply` returns `{ text, stopReason, usage }` once `message_stop` arrives.
- A stream that ends or breaks before `message_stop` throws a `ModelError` of kind `incomplete`
  (never a raw network error), after `onText` has had the pieces that did arrive.
- An `error` event throws a `ModelError` of kind `server` with the event's message.
- The parser gives the same events however the text is split into chunks.
- The starter tests and the template's own tests pass, and `npm run typecheck` is clean.

## Getting started

New to this? You need [Node.js](https://nodejs.org) 22.18 or newer. Then:

```sh
npm ci
npm test            # the starter tests fail until you build the parser and streamReply
npm run typecheck
```

`npm run fake-model` starts the fake endpoint by hand. Send it `"stream": true` with `curl -N` to
see what a stream looks like.

1. On GitHub, click **Use this template** to make your own copy of this repository.
2. In EngiTrail, open the challenge and connect your copy.
3. Plan your approach on the challenge's Plan board, then build it on the branch EngiTrail
   creates and open a pull request.

When you submit, EngiTrail runs these tests plus extra checks of the same rules on the commit you
submit. Their code isn't shown, so build to the rules above rather than to the tests.
