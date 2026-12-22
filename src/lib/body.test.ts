import { describe, expect, it } from "vitest";

import { readBody } from "./body";

const post = (body?: BodyInit) => new Request("https://box.example/oauth/token", { method: "POST", body });

describe("readBody", () => {
  it("reads a body up to the limit, counted in bytes", async () => {
    expect(await readBody(post("héllo"), 6)).toBe("héllo");
    expect(await readBody(post("héllo"), 5)).toBeUndefined();
    expect(await readBody(post(), 5)).toBe("");
  });

  it("stops reading once the limit is passed", async () => {
    let sent = 0;
    const endless = new ReadableStream({
      pull(controller) {
        sent++;
        controller.enqueue(new Uint8Array(1000));
      },
    });
    const request = new Request("https://box.example/mcp", { method: "POST", body: endless, duplex: "half" } as RequestInit);
    expect(await readBody(request, 5000)).toBeUndefined();
    expect(sent).toBeLessThan(10);
  });
});
