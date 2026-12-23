import { CheckInPanel } from '../features/checkin/CheckInPanel.js';

/**
 * Reserved empty slots on the event manage page.
 * F04 (check-in), F05 (cancellation) and F06 (dashboard) replace the internals.
 * Keep the wrapper elements and `data-slot` attributes stable.
 */

import { EventDashboardPanel } from '../features/dashboard/EventDashboardPanel.js';
import { CancelEventPanel } from '../features/cancellation/CancelEventPanel.js';

export function EventDashboardSlot() {
  return <EventDashboardPanel />;
}

export function CheckInSlot() {
  return <CheckInPanel />;
}

export function CancelEventSlot() {
  return <CancelEventPanel />;
}
