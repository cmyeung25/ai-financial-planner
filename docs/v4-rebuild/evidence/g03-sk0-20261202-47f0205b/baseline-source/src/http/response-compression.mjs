import { gzipSync } from "node:zlib";

const DEFAULT_COMPRESSION_THRESHOLD_BYTES = 1024;

function gzipQuality(acceptEncoding) {
  if (typeof acceptEncoding !== "string") return 0;
  const entries = acceptEncoding.split(",").map((entry) => {
    const [name, ...parameters] = entry.trim().split(";");
    const qualityParameter = parameters.map((parameter) => parameter.trim()).find((parameter) => /^q=/iu.test(parameter));
    if (!qualityParameter) return [name.toLowerCase(), 1];
    const value = Number(qualityParameter.slice(2));
    return [name.toLowerCase(), Number.isFinite(value) && value >= 0 && value <= 1 ? value : 0];
  });
  const explicitGzip = entries.filter(([name]) => name === "gzip").at(-1);
  if (explicitGzip) return explicitGzip[1];
  return entries.filter(([name]) => name === "*").at(-1)?.[1] ?? 0;
}

export function encodeHttpResponseBody(body, acceptEncoding, { thresholdBytes = DEFAULT_COMPRESSION_THRESHOLD_BYTES } = {}) {
  const input = Buffer.isBuffer(body) ? body : Buffer.from(body);
  const headers = { "Content-Length": String(input.byteLength), "Vary": "Accept-Encoding" };
  if (input.byteLength < thresholdBytes || gzipQuality(acceptEncoding) <= 0) return { body: input, headers, encoding: "identity" };
  const compressed = gzipSync(input);
  return {
    body: compressed,
    headers: { ...headers, "Content-Encoding": "gzip", "Content-Length": String(compressed.byteLength) },
    encoding: "gzip"
  };
}
