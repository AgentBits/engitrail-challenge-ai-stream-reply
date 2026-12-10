// Copied from AgentBits/engitrail-challenge-ai-inference-server by scripts/sync.mjs. Don't edit here.
// Run the fake model endpoint on your machine: `npm run fake-model`.
// Then point your code at it with MODEL_BASE_URL and MODEL_API_KEY, as printed below.
import { startFakeModelServer } from "./fake-model-server.ts";

const server = await startFakeModelServer({ port: Number(process.env.PORT ?? 8787) });
console.log(`Fake model endpoint running. Stop it with Ctrl+C.

  export MODEL_BASE_URL=${server.url}
  export MODEL_API_KEY=${server.apiKey}

It answers POST /v1/messages by echoing your last message. It's only for practice: no real model.`);
