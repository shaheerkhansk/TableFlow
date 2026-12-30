export function money(minor: number | string, currency = "PKR") {
  const n = Number(minor);
  return `${currency === "PKR" ? "Rs" : currency} ${(n / 100).toLocaleString("en-PK", { minimumFractionDigits: n % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
}
export const taxOf = (sub: number, bps: number) => Math.round((sub * bps) / 10000); // display only; the database recalculates
