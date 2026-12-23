// Leave on the duty roster comes from the leave applications: an approved application shows its code, one still waiting
// shows the code with "pending". A Clinical Admin account cannot put a leave code on the roster without an application.

// UPL and MC are older codes typed on the roster; a day from an application shows the Leave system's own code.
export const ROSTER_LEAVE_CODES = new Set(['AL', 'EL', 'ML', 'HOSP', 'MARRG', 'HAJUMR', 'UL', 'ULEL', 'MATN', 'UPL', 'MC']);
// AL that came with a roster upload before the staff member applied: shown as "AL (plan)" until there is an application. The note carries it,
// so it is never a code to choose. A day set by hand does not get it.
export const AL_PLAN_NOTE = 'AL plan';
export const uploadNote = (shift: string, applied: boolean) => !ROSTER_LEAVE_CODES.has(shift) ? '' : shift === 'AL' && !applied ? AL_PLAN_NOTE : shift;

export const OPEN_LEAVE_STATUSES = ['pending', 'supervisor_approved', 'approved'];

export type LeaveApplication = { employee_id: string; leave_type: string; start_date: string; end_date: string; half_day?: string | null; status: string };

const covering = (leaves: LeaveApplication[], employeeId: string, date: string) =>
  leaves.filter((leave) => leave.employee_id === employeeId && leave.start_date <= date && leave.end_date >= date && OPEN_LEAVE_STATUSES.includes(leave.status));

// Whether this code may be put on the roster for the person and day. The older MC is medical leave, the older UPL either unpaid leave.
export function leaveApplied(leaves: LeaveApplication[], employeeId: string, date: string, code: string) {
  return covering(leaves, employeeId, date).some(({ leave_type: applied }) => applied === code || (code === 'MC' && applied === 'ML') || (code === 'UPL' && (applied === 'UL' || applied === 'ULEL')));
}

export type RosterDay = { id: string; date: string; shift: string; works: boolean; note: string; auto?: boolean; pending?: boolean; half?: string; planned?: string };

// Said after a Clinical Admin's upload or paste, for the days that were left out.
export const skippedLeaveNote = (skipped?: { code: string; date: string; shift: string }[]) => skipped?.length
  ? ` ${skipped.length} leave day${skipped.length === 1 ? ' was' : 's were'} left out because no leave has been applied for: ${skipped.slice(0, 8).map((item) => `${item.code} ${item.date.split('-').reverse().join('/')} ${item.shift}`).join(', ')}${skipped.length > 8 ? '…' : ''}. The roster shows the leave by itself once the staff member applies.`
  : '';

// The days shown on the roster screen. A full day of leave replaces the shift (the saved roster is not changed); a half day
// keeps the shift and is marked. A day off, rest day or public holiday inside the leave stays as it is.
export function overlayLeave(days: RosterDay[], leaves: LeaveApplication[], workDaysOf: Map<string, number[]>, start: string, end: string): RosterDay[] {
  const out = new Map(days.map((day) => [`${day.id}|${day.date}`, day]));
  // Approved first, so it wins over an application still waiting for the same day.
  const ordered = [...leaves].filter((leave) => OPEN_LEAVE_STATUSES.includes(leave.status)).sort((a, b) => Number(b.status === 'approved') - Number(a.status === 'approved'));
  const done = new Set<string>();
  for (const leave of ordered) {
    const from = leave.start_date > start ? leave.start_date : start, to = leave.end_date < end ? leave.end_date : end;
    for (let date = from; date <= to; date = new Date(Date.parse(`${date}T00:00:00Z`) + 86400000).toISOString().slice(0, 10)) {
      const key = `${leave.employee_id}|${date}`;
      if (done.has(key)) continue;
      const day = out.get(key);
      const isLeaveDay = day ? day.works || ROSTER_LEAVE_CODES.has(day.shift.toUpperCase()) : Boolean(workDaysOf.get(leave.employee_id)?.includes(new Date(`${date}T00:00:00Z`).getUTCDay()));
      if (!isLeaveDay) continue;
      done.add(key);
      const code = leave.leave_type, pending = leave.status !== 'approved';
      const note = `${pending ? 'Leave applied, pending approval' : 'Approved leave'}${leave.half_day ? ` (${leave.half_day})` : ''}`;
      out.set(key, leave.half_day && day?.works
        ? { ...day, note, pending, half: code }
        : { id: leave.employee_id, date, shift: code, works: false, note, pending, planned: day?.shift });
    }
  }
  return [...out.values()];
}
