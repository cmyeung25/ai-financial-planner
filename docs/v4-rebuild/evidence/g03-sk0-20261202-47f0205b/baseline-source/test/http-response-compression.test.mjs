import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import test from "node:test";
import { encodeHttpResponseBody } from "../src/http/response-compression.mjs";

test("HTTP response compression negotiates gzip and preserves exact UTF-8 content", () => {
  const source = Buffer.from("家庭財務資料。".repeat(800));
  const encoded = encodeHttpResponseBody(source, "br, gzip;q=0.8");
  assert.equal(encoded.encoding, "gzip");
  assert.equal(encoded.headers["Content-Encoding"], "gzip");
  assert.equal(Number(encoded.headers["Content-Length"]), encoded.body.byteLength);
  assert.equal(encoded.headers.Vary, "Accept-Encoding");
  assert.deepEqual(gunzipSync(encoded.body), source);
});

test("HTTP response compression respects rejection and does not inflate small bodies", () => {
  const source = Buffer.from("short");
  const rejected = encodeHttpResponseBody(Buffer.alloc(2048, 65), "gzip;q=0");
  const small = encodeHttpResponseBody(source, "gzip");
  assert.equal(rejected.encoding, "identity");
  assert.equal(small.encoding, "identity");
  assert.equal(Number(small.headers["Content-Length"]), source.byteLength);
  assert.equal(small.headers.Vary, "Accept-Encoding");
});

test("HTTP response compression honors wildcard encoding preferences", () => {
  const encoded = encodeHttpResponseBody(Buffer.alloc(2048, 66), "br, *;q=1");
  assert.equal(encoded.encoding, "gzip");
  assert.equal(gunzipSync(encoded.body).byteLength, 2048);
});
