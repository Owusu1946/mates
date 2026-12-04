import { rideInput, runRideRequest } from "./rides-tool.js";
import { withSail, type createSailAdapter } from "./sail.js";
import type { RideService, TripPoint } from "./sail.js";

type Sail = ReturnType<typeof createSailAdapter>;
type RunSail = <T>(run: (sail: Sail) => Promise<T>, signal?: AbortSignal) => Promise<T>;

export const ridesEnabled = () => process.env.RIDES_ENABLED === "true";

const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const text = (value: unknown, max = 120): string | undefined => typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined;
const number = (value: unknown): number | undefined => typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;

/** Only the fields needed to answer enter model history; coordinates and raw responses stay out. */
function summarize(result: unknown, mode: "best" | "rides" | "transit", service: RideService) {
  const root = object(result);
  const rideBranch = mode === "best" ? object(root.rides) : {};
  const rideData = mode === "rides" ? root : object(rideBranch.data);
  const transitBranch = mode === "best" ? object(root.trotro ?? root.transit) : {};
  const transitData = mode === "transit" ? root : object(transitBranch.data);
  const allOptions = Array.isArray(rideData.options) ? rideData.options.flatMap((value) => {
    const option = object(value), price = object(option.price);
    const provider = text(option.provider), name = text(option.name), amount = number(price.amount), currency = text(price.currency, 3);
    return provider && name ? [{ provider, name, price: amount !== undefined && currency ? { amount, currency } : null, ...(number(option.etaMinutes) !== undefined ? { etaMinutes: number(option.etaMinutes) } : {}), ...(option.available === undefined ? { availability: "unknown" } : {}) }] : [];
  }) : [];
  const options = allOptions.slice(0, 8);
  const routes = Array.isArray(transitData.routes) ? transitData.routes.slice(0, 2).flatMap((value) => {
    const route = object(value), duration = object(route.durationRangeMinutes);
    const fare = number(route.totalFare), currency = text(route.currency, 3);
    if (fare === undefined || !currency) return [];
    const steps = Array.isArray(route.steps) ? route.steps.slice(0, 12).flatMap((step) => {
      const item = object(step), instruction = text(item.instruction, 250), routeName = text(item.route);
      return instruction || routeName ? [{ ...(instruction ? { instruction } : {}), ...(routeName ? { route: routeName } : {}), ...(text(item.type) ? { type: text(item.type) } : {}), ...(number(item.fare) !== undefined ? { fare: number(item.fare) } : {}), ...(number(item.stopCount) !== undefined ? { stopCount: number(item.stopCount) } : {}) }] : [];
    }) : [];
    return [{ fare, currency, ...(number(duration.min) !== undefined && number(duration.max) !== undefined ? { minutes: { min: number(duration.min), max: number(duration.max) } } : {}), steps }];
  }) : [];
  return { provider: "Sail", mode, service, ...(text(root.status) ? { status: text(root.status) } : {}), ...(mode !== "transit" ? { rides: options, ...(text(rideBranch.status) ? { ridesStatus: text(rideBranch.status) } : {}), ...(rideData.complete === false ? { ridesComplete: false } : {}), ...(allOptions.length > options.length ? { ridesTruncated: true } : {}) } : {}), ...(mode !== "rides" ? { transit: routes, ...(text(transitBranch.status) ? { transitStatus: text(transitBranch.status) } : {}), ...(transitData.complete === false ? { transitComplete: false } : {}), ...(routes.length && text(transitData.network, 30) ? { transitNetwork: text(transitData.network, 30) } : {}) } : {}), note: "Only routes with a fare are included. Estimates can change. Mates cannot book rides or deliveries." };
}

export type RideSummary = ReturnType<typeof summarize> & { from: string; to: string; country: "gh" | "gb"; fetchedAt: string };

function formatRidePrice(amount: number, currency: string) {
  try { return new Intl.NumberFormat("en-GH", { style: "currency", currency }).format(amount); }
  catch { return `${currency} ${amount.toFixed(2)}`; }
}

/** Build a short, factual chat reply from the same priced results shown in the card. */
export function rideResultReply(result: RideSummary) {
  const optionLabel = result.service === "delivery" ? "delivery quotes" : result.mode === "transit" ? "public-transport routes" : "ride options";
  const pricedRides = (result.rides ?? []).flatMap((ride) => ride.price ? [{ ...ride, amount: ride.price.amount, currency: ride.price.currency }] : []);
  const cheapestRide = pricedRides.reduce<(typeof pricedRides)[number] | undefined>(
    (cheapest, ride) => !cheapest || ride.amount < cheapest.amount ? ride : cheapest,
    undefined,
  );
  const pickupTimes = pricedRides.flatMap((ride) => ride.etaMinutes === undefined ? [] : [ride.etaMinutes]);
  const minPickup = Math.min(...pickupTimes);
  const maxPickup = Math.max(...pickupTimes);
  const pickupSummary = pickupTimes.length
    ? minPickup === maxPickup ? `, with pickup around ${minPickup} min` : `, with pickups around ${minPickup}–${maxPickup} min`
    : "";
  const rideSentence = cheapestRide
    ? `${cheapestRide.provider} ${cheapestRide.name} has the lowest ${result.service === "delivery" ? "delivery estimate" : "estimate"} at ${formatRidePrice(cheapestRide.amount, cheapestRide.currency)}${pickupSummary}.`
    : "";
  const pricedTransit = (result.transit ?? []).filter((route) => route.fare !== undefined && Boolean(route.currency));
  const cheapestTransit = pricedTransit.reduce<(typeof pricedTransit)[number] | undefined>(
    (cheapest, route) => !cheapest || (route.fare ?? Infinity) < (cheapest.fare ?? Infinity) ? route : cheapest,
    undefined,
  );
  const transitLabel = result.transitNetwork === "trotro" ? "Trotro" : result.transitNetwork === "bus" ? "Bus" : "Public transport";
  const transitSentence = cheapestTransit?.fare !== undefined && cheapestTransit.currency
    ? `${transitLabel} is estimated at ${formatRidePrice(cheapestTransit.fare, cheapestTransit.currency)}.`
    : "";
  const summary = [rideSentence, transitSentence].filter(Boolean).join(" ");
  if (summary) return `${result.from} to ${result.to}: ${summary} See the card for the breakdown.`;
  const incomplete = [result.status, result.ridesStatus, result.transitStatus].some((status) => status === "failed" || status === "unavailable" || status === "partial") || result.ridesComplete === false || result.transitComplete === false;
  if (incomplete) return `I couldn't fully check ${optionLabel} from ${result.from} to ${result.to}. Please try again.`;
  if ((result.rides ?? []).length) return `I found ${optionLabel} from ${result.from} to ${result.to}, but no prices were available. See the card for details.`;
  return `I couldn't find priced ${optionLabel} from ${result.from} to ${result.to}.`;
}

/** This batch supports named places; location consent and explicit place-selection cards come later. */
export async function executeRideConversation(args: unknown, context: { signal?: AbortSignal; run?: RunSail; onSailCall?: () => void; onResolvedTrip?: (trip: { from: TripPoint; to: TripPoint }) => void } = {}) {
  const parsed = rideInput.safeParse(args);
  if (!parsed.success) return { error: "Please provide a destination and valid trip details." };
  const { from, to, service } = parsed.data;
  const mode = service === "delivery" ? "rides" : parsed.data.mode;
  // This is input validation, not a guarantee that model arguments have not already been persisted.
  if (/[-+]?\d+\.\d+\s*[, ]\s*[-+]?\d+\.\d+/.test(`${from ?? ""} ${to}`)) return { error: "Please use a place name or address." };
  const country = parsed.data.country;
  if (!country) return { needs: "country", message: "Is the trip in Ghana or Great Britain?" };
  const unresolved = /^(?:here|current location|my current location|my location|home|my home|work|my work|office|my office)$/i;
  if (!from || unresolved.test(from)) return { needs: "from", message: "Where are you starting from?" };
  if (unresolved.test(to)) return { needs: "to", message: "What is the destination's address or place name?" };
  try {
    return await (context.run ?? withSail)(async (sail) => {
      context.onSailCall?.();
      const result = await runRideRequest(sail, { from: { kind: "search", query: from }, to: { kind: "search", query: to }, country, mode, service });
      if (result.kind === "place_not_found") return { needs: result.field, message: "I couldn't find that place. Please provide a more specific name or address." };
      if (result.kind === "place_choice") return { needs: result.field, choices: result.choices.map(({ name, address }) => ({ name: text(name), ...(address ? { address: text(address) } : {}) })), message: "Ask the user which place they mean." };
      context.onResolvedTrip?.({ from: result.from, to: result.to });
      return { from: text(result.from.name) ?? from, to: text(result.to.name) ?? to, country, fetchedAt: new Date().toISOString(), ...summarize(result.result, mode, service) };
    }, context.signal);
  } catch {
    context.signal?.throwIfAborted();
    return { status: "unavailable" as const, error: service === "delivery" ? "Delivery quotes aren't available right now. Please try again." : "Ride and transit information isn't available right now. Please try again." };
  }
}
