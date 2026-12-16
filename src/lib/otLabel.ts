// Display only. OT is paid in whole hours. Show the whole hours first, and the real clocked time beside them when it differs
// (older requests also kept exact minutes, so those fall back to the stored minutes).
const hm = (minutes: number) => `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} m` : ''}`;
export const otLabel = (minutes: number, clocked?: number): string => {
  const paid = Math.floor(minutes / 60) * 60;
  const real = clocked && clocked > 0 ? clocked : minutes;
  return real === paid ? `OT ${hm(paid)}` : `OT ${hm(paid)} (clocked ${hm(real)})`;
};
