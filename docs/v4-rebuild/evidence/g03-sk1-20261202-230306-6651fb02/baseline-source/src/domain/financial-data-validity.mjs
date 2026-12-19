function comparePeriodBoundary(period, asOfDate) {
  const comparisonDate = period.length === 7 ? asOfDate.slice(0, 7) : asOfDate;
  return period.localeCompare(comparisonDate);
}

export function assessDeclaredValidityPeriod({ validFrom = null, validTo = null }, asOfDate) {
  const asOfTime = typeof asOfDate === "string" ? Date.parse(asOfDate + "T00:00:00Z") : NaN;
  if (typeof asOfDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(asOfDate) || Number.isNaN(asOfTime) ||
      new Date(asOfTime).toISOString().slice(0, 10) !== asOfDate) {
    throw new TypeError("A valid as-of date is required to assess a financial fact's declared validity period.");
  }
  if (validFrom !== null && comparePeriodBoundary(validFrom, asOfDate) > 0) return "not_yet_valid";
  if (validTo !== null && comparePeriodBoundary(validTo, asOfDate) < 0) return "expired";
  if (validFrom === null && validTo === null) return "no_declared_period";
  return "within_declared_period";
}
