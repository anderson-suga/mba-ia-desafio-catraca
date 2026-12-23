/**
 * Reserved empty slots on the event manage page.
 * F04 (dashboard), F05 (cancellation) and F06 (check-in) replace the internals.
 * Keep the wrapper elements and `data-slot` attributes stable.
 */

import { CancelEventPanel } from '../features/cancellation/CancelEventPanel.js';

export function EventDashboardSlot() {
  return null;
}

export function CheckInSlot() {
  return null;
}

export function CancelEventSlot() {
  return <CancelEventPanel />;
}
