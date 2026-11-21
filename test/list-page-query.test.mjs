import test from "node:test";
import assert from "node:assert/strict";
import { readListPageQuery } from "../src/http/list-page-query.mjs";

test("list page query forwards the exact limit and cursor pair for each planning history", () => {
  const cases = [
    ["beforeStartedAt", "beforeReviewSessionId"],
    ["beforeCreatedAt", "beforeActionItemId"],
    ["beforeGeneratedAt", "beforeProjectionRunId"]
  ];

  for (const [beforeTimestampKey, beforeIdKey] of cases) {
    const searchParams = new URLSearchParams({
      limit: "17",
      [beforeTimestampKey]: "2026-11-19T08:30:00.000Z",
      [beforeIdKey]: "synthetic-history-id"
    });
    assert.deepEqual(readListPageQuery(searchParams, { beforeTimestampKey, beforeIdKey }), {
      limit: 17,
      [beforeTimestampKey]: "2026-11-19T08:30:00.000Z",
      [beforeIdKey]: "synthetic-history-id"
    });
  }
});

test("list page query preserves empty, absent, and partial values for capability validation", () => {
  const cursorKeys = { beforeTimestampKey: "beforeGeneratedAt", beforeIdKey: "beforeProjectionRunId" };
  assert.deepEqual(readListPageQuery(new URLSearchParams(), cursorKeys), {});
  assert.deepEqual(readListPageQuery(new URLSearchParams("limit="), cursorKeys), { limit: 0 });
  assert.deepEqual(readListPageQuery(new URLSearchParams("beforeGeneratedAt=2026-11-19T08%3A30%3A00.000Z"), cursorKeys), {
    beforeGeneratedAt: "2026-11-19T08:30:00.000Z"
  });
});
