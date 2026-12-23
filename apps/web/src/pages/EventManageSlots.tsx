import { CheckInPanel } from '../features/checkin/CheckInPanel.js';

/**
 * Reserved empty slots on the event manage page.
 * F04 (dashboard), F05 (cancellation) and F06 (check-in) replace the internals.
 * Keep the wrapper elements and `data-slot` attributes stable.
 */

export function EventDashboardSlot() {
  return null;
}

export function CheckInSlot() {
  return <CheckInPanel />;
}

export function CancelEventSlot() {
  return null;
}
