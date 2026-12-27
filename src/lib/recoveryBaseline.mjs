// The caller supplies aggregate counts only. Do not infer that every missed
// call is a sale. Keep cents through break-even and round only for display.
export const fields = {
  count: "Unique unrecovered enquiries in 14 days",
  value: "Average completed job (C$)",
  cost: "Variable costs per job (C$)",
  close: "Close rate after a conversation (%)",
  low: "Low recovery (%)",
  base: "Base recovery (%)",
  high: "High recovery (%)",
};
export function baseline(input, monthly, setup) {
  const values = {};
  for (const key of Object.keys(fields)) {
    const raw = String(input[key] ?? "").trim();
    if (!raw) return { pending: true };
    const n = Number(raw);
    const money = key === "value" || key === "cost";
    const limit = money ? 1e8 : key === "count" ? 1e6 : 100;
    if (
      !Number.isFinite(n) ||
      n < 0 ||
      n > limit ||
      (key === "count"
        ? !Number.isInteger(n)
        : !/^\d*(?:\.\d{1,2})?$/.test(raw))
    ) {
      return {
        error:
          fields[key] +
          " must be between 0 and " +
          limit +
          (key === "count"
            ? " in whole numbers."
            : " with up to two decimal places."),
      };
    }
    values[key] = n;
  }
  const { count, value, cost, close, low, base, high } = values;
  if (low > base || base > high)
    return { error: "Enter recovery rates in order from low to high." };
  const marginCents = Math.round(value * 100) - Math.round(cost * 100);
  const target = (fee) =>
    fee === 0
      ? 0
      : marginCents <= 0
        ? null
        : Math.ceil(Math.round(fee * 100) / marginCents);
  const eligible = (count * 365) / 168;
  const possible = (eligible * close) / 100;
  const margin = marginCents / 100;
  return {
    values,
    eligible,
    possible,
    margin,
    opportunity: possible * value,
    monthlyJobs: target(monthly),
    firstJobs: target(monthly + setup),
    cases: [low, base, high].map((rate) => {
      const jobs = (possible * rate) / 100;
      const net = jobs * margin - monthly;
      return { jobs, net, first: net - setup };
    }),
  };
}
