import test from "node:test";
import assert from "node:assert/strict";
import { readableRunFailure } from "../public/run-failure-copy.mjs";

test("persistent run failure copy keeps the readable reason and hides provider diagnostics", () => {
  assert.equal(
    readableRunFailure({ message: "ChatGPT 用量目前受限制；請稍後再試。（HTTP 429 · 代碼 subscription_sharing_usage_limit_exceeded · 參考編號 req_safe1234）" }),
    "ChatGPT 用量目前受限制；請稍後再試。"
  );
});

test("persistent run failure copy keeps ordinary platform guidance", () => {
  assert.equal(
    readableRunFailure({ message: "資料格式需要核對，沒有保存。請補上日期。" }),
    "資料格式需要核對，沒有保存。請補上日期。"
  );
});

test("persistent run failure copy handles missing and oversized messages", () => {
  assert.equal(readableRunFailure(new Error()), "");
  assert.equal(readableRunFailure({ message: "x".repeat(400) }).length, 220);
});
