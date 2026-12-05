import type { WorkflowCard } from "@expojet/api-contract";

type RideData = NonNullable<WorkflowCard["rides"]>;
const failedStatus = (status?: string) => status === "failed" || status === "unavailable";
const priced = (amount: number | undefined, currency: string | undefined) => typeof amount === "number" && Number.isFinite(amount) && amount >= 0 && Boolean(currency?.trim());

/** Keep provider failures separate from empty results, and links attached to their original option. */
export function ridePresentation(data: RideData) {
  const delivery = data.service === "delivery";
  const includeRides = data.mode !== "transit" || delivery;
  const includeTransit = data.mode !== "rides" && !delivery;
  const rides = includeRides ? (data.rides ?? []).flatMap((option, index) => priced(option.price?.amount, option.price?.currency)
    ? [{ option, handoff: delivery ? null : data.handoffs?.[index] }]
    : []) : [];
  const routes = includeTransit ? Array.from(new Map((data.transit ?? [])
    .filter((route) => priced(route.fare, route.currency))
    .map((route) => [JSON.stringify([route.fare, route.currency, route.minutes, route.steps]), route])).values()) : [];
  const rideFailed = includeRides && failedStatus(data.ridesStatus);
  const transitFailed = includeTransit && failedStatus(data.transitStatus);
  const failed = failedStatus(data.status) || rideFailed || transitFailed;
  const partial = data.status === "partial" || (includeRides && (data.ridesStatus === "partial" || data.ridesComplete === false)) || (includeTransit && (data.transitStatus === "partial" || data.transitComplete === false));
  const title = delivery ? "Delivery quotes" : data.mode === "rides" ? "Rides" : data.mode === "transit" ? "Public transport" : "Travel options";
  const noResults = rides.length === 0 && routes.length === 0;
  const subject = delivery ? "Delivery quotes" : data.mode === "rides" ? "Ride quotes" : data.mode === "transit" ? "Public-transport routes" : "Travel options";
  const emptyMessage = failed ? `${subject} couldn't be fully checked. Try again.`
    : partial ? "Only partial results were returned, with no priced matches. Try again."
      : `No priced ${subject.toLowerCase()} were returned for this trip.`;
  const notices: string[] = [];
  if (!noResults) {
    if (rideFailed) notices.push(delivery ? "Delivery quotes couldn't be fully checked." : "Ride quotes couldn't be fully checked.");
    if (transitFailed) notices.push("Public transport couldn't be checked.");
    if ((partial || failed) && !notices.length) notices.push("Some results couldn't be loaded. Showing the quotes returned.");
    if (includeRides && data.ridesTruncated) notices.push("Showing the first 8 returned quotes.");
  }
  return { delivery, title, rides, routes, failed, partial, noResults, emptyMessage, notices };
}

export function quoteCheckedAt(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? `Checked ${date.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}` : "Check time unavailable";
}
