// ---------------------------------------------------------------------------
//  Which orders are out of the office right now, and in which direction.
//
//   1. Final Status says whether it is on the road: "In Transit" = out of the
//      office (Delivered / RTO = done, back or with the customer).
//   2. Delivery/RTO Status says the direction:
//        "RTO initiated" / "RTO in Transit"  -> RTO coming back to us
//        "Dispatched" (anything else)        -> going to the customer
//  Older files without Final Status: the order status, and an RTO the
//  OMS status doesn't call returned yet, as before.
// ---------------------------------------------------------------------------
import type { Order } from './types';

export type TransitDirection = 'to_customer' | 'rto';

export function transitDirection(o: Order): TransitDirection | null {
  const fin = (o.details?.finalStatus ?? '').toLowerCase();
  const dr = (o.details?.deliveryRtoStatus ?? '').toLowerCase();
  if (fin) {
    if (!fin.includes('transit')) return null;
    return dr.includes('rto') ? 'rto' : 'to_customer';
  }
  if (o.status === 'in_transit') return dr.includes('rto') ? 'rto' : 'to_customer';
  if (o.status === 'rto' && !(o.details?.omsStatus ?? '').toLowerCase().includes('return')) return 'rto';
  return null;
}
