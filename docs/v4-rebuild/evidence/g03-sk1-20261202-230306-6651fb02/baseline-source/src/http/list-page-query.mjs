export function readListPageQuery(searchParams, { beforeTimestampKey, beforeIdKey }) {
  if (!searchParams || typeof searchParams.get !== "function" ||
      typeof beforeTimestampKey !== "string" || typeof beforeIdKey !== "string") {
    throw new TypeError("List page query requires URLSearchParams and cursor field names.");
  }

  const input = {};
  const limitText = searchParams.get("limit");
  const beforeTimestamp = searchParams.get(beforeTimestampKey);
  const beforeId = searchParams.get(beforeIdKey);
  if (limitText !== null) input.limit = Number(limitText);
  if (beforeTimestamp !== null) input[beforeTimestampKey] = beforeTimestamp;
  if (beforeId !== null) input[beforeIdKey] = beforeId;
  return input;
}
