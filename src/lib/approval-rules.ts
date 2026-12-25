/* Who approves what. Pure functions with no database, covered by tests/app.test.ts. The steps that use them are in lib/approvals.ts.

   Each school sets its own limits (finance_settings); nothing here is a fixed amount.
   Level 1, accountant: up to the accountant's limit (none while that limit is 0).
   Level 2, administrator: up to the administrator's limit, or any amount when the school sets none.
   Level 3, proprietor: above the administrator's limit.
   Someone of a higher level may also approve a lower one. Someone below the level needed may recommend it, which records their check
   and leaves it pending for the level it needs. Nobody approves what they asked for themselves unless the school's policy allows it.
   Platform support never decides a school's expenses. */

export type Level = 1 | 2 | 3;
export const LEVEL_LABEL: Record<number, string> = { 1: "Accountant", 2: "Administrator", 3: "Proprietor" };
const RANK: Record<string, Level> = { accountant: 1, admin: 2, proprietor: 3 };
export const rankOf = (role: string): number => RANK[role] ?? 0;

const cents = (n: number) => Math.round(n * 100 + (n >= 0 ? 1e-7 : -1e-7));
/** The level an amount needs under the school's limits. */
export function levelFor(amount: number, limits: { accountantLimit: number; adminLimit: number | null }): Level {
  const c = cents(amount);
  if (cents(limits.accountantLimit) > 0 && c <= cents(limits.accountantLimit)) return 1;
  if (limits.adminLimit === null || c <= cents(limits.adminLimit)) return 2;
  return 3;
}

export type Decision = { approve: boolean; recommend: boolean; why?: string };
/** What this person may do with an item. `approve` covers rejecting too. */
export function decisionFor(person: { role: string; userId: string; support: boolean }, item: { level: number; requestedBy: string | null; status: string }, policy: { selfApproval: boolean }): Decision {
  const no = (why: string): Decision => ({ approve: false, recommend: false, why });
  if (!["submitted", "pending"].includes(item.status)) return no("It isn't waiting for approval.");
  if (person.support) return no("Platform support can't approve or reject a school's expenses.");
  const rank = rankOf(person.role);
  if (!rank) return no("Only accountants, administrators and the proprietor approve expenses.");
  if (item.requestedBy === person.userId && !policy.selfApproval) return no("You asked for this yourself, so someone else must approve it.");
  if (rank >= item.level) return { approve: true, recommend: false };
  const needs = `This amount needs the approval of the ${LEVEL_LABEL[item.level].toLowerCase()}.`;
  return item.status === "submitted" ? { approve: false, recommend: true, why: needs } : no(`${needs} It has been recommended already.`);
}
