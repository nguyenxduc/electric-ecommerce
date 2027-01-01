export const RETURN_WINDOW_DAYS = 15;
// How long the buyer can take a refused return to the marketplace
export const DISPUTE_WINDOW_DAYS = 7;

/** Last moment a return can be requested, or null when the order was never delivered. */
export const returnUntil = (order) =>
  order.delivered_at
    ? new Date(order.delivered_at.getTime() + RETURN_WINDOW_DAYS * 86_400_000)
    : null;
