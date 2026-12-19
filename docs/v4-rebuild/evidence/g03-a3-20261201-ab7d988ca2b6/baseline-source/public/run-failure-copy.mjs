export function readableRunFailure(error) {
  const raw = typeof error?.message === "string" ? error.message : "";
  return raw
    .replace(/（(?:HTTP \d{3}|代碼|參考編號)[^）]*）$/u, "")
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, 220);
}
