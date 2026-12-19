const AMOUNT_PATTERN = /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/u;

export function parseMoneyToCents(input) {
  if (typeof input !== "string") {
    throw new Error("請輸入金額，或將欄位標示為未知。");
  }

  const trimmed = input.trim();
  if (!AMOUNT_PATTERN.test(trimmed)) {
    throw new Error("請輸入非負金額，最多兩位小數；逗號只可用作千位分隔。");
  }

  const normalized = trimmed.replaceAll(",", "");
  const [wholePart, decimalPart = ""] = normalized.split(".");
  const cents = (decimalPart + "00").slice(0, 2);
  const result = (BigInt(wholePart) * 100n) + BigInt(cents);
  if (result > 99_999_999_999n) {
    throw new Error("金額超出本示範支援範圍。");
  }
  return result.toString();
}

export function formatHkd(centsValue) {
  const cents = BigInt(centsValue);
  const negative = cents < 0n;
  const absolute = negative ? -cents : cents;
  const whole = absolute / 100n;
  const fraction = (absolute % 100n).toString().padStart(2, "0");
  const formattedWhole = new Intl.NumberFormat("en-HK", { maximumFractionDigits: 0 }).format(whole);
  return (negative ? "-HK$" : "HK$") + formattedWhole + "." + fraction;
}

export function decimalFromCents(centsValue) {
  const cents = BigInt(centsValue);
  const negative = cents < 0n;
  const absolute = negative ? -cents : cents;
  const whole = absolute / 100n;
  const fraction = (absolute % 100n).toString().padStart(2, "0");
  return (negative ? "-" : "") + whole.toString() + "." + fraction;
}
