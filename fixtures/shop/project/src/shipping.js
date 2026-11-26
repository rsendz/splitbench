import { split } from "./money.js";

/** Divides the cost of a delivery between its orders, by weight. */
export function shareDelivery(cost, parcels) {
  const shares = split(cost, parcels.map((parcel) => parcel.weight));
  return Object.fromEntries(parcels.map(({ orderId }, i) => [orderId, shares[i]]));
}
