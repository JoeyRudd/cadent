/** The request's body as text, or undefined once it passes `max` bytes: the connector's routes are on the internet, and Next puts no limit on a route handler's body. */
export async function readBody(request: Request, max: number): Promise<string | undefined> {
  const reader = request.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (let next = await reader?.read(); next?.value; next = await reader?.read()) {
    size += next.value.byteLength;
    if (size > max) {
      // The rest is never read.
      await reader?.cancel();
      return undefined;
    }
    chunks.push(next.value);
  }
  return Buffer.concat(chunks).toString("utf8");
}
