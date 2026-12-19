// Preloaded by act in an isolated container with networking disabled.
import assert from "node:assert/strict";

let requests = 0;
globalThis.fetch = async (target, options) => {
  requests++;
  const url = new URL(target);
  assert.equal(url.origin, "https://discord.invalid");
  assert.equal(url.searchParams.get("with_components"), "true");
  assert.equal(url.searchParams.get("wait"), "true");
  assert.equal(options.method, "POST");
  const message = JSON.parse(options.body);
  assert.equal(message.flags, 1 << 15);
  assert.deepEqual(message.allowed_mentions, { parse: [] });
  const components = message.components[0].components;
  const length = components.reduce((sum, item) => sum + (item.content?.length ?? 0), 0);
  assert.ok(length > 0 && length <= 4000);
  console.log("Verified offline webhook request.");
  return new Response("{}", { status: 200 });
};

process.on("exit", () => assert.equal(requests, 1, "Expected one Discord notification"));
