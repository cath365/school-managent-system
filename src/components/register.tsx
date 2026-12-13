import type { T } from "@/lib/i18n";
/** One row of attendance choices. Used for students and staff. */
export function StatusPick({ id, value, t, name }: { id: string; value?: string; t: T; name: string }) {
  const o = [["present", "P", "p", "Present"], ["absent", "A", "a", "Absent"], ["late", "L", "l", "Late"], ["excused", "E", "", "Excused"]] as const;
  return <div className="seg" role="radiogroup" aria-label={name}>{o.map(([v, short, c, full]) => <label key={v} title={t(full)}><input type="radio" name={`s_${id}`} value={v} defaultChecked={value === v} aria-label={t(full)} /><span className={c}>{short}</span></label>)}</div>;
}
export const Key = ({ t }: { t: T }) => <p className="small muted">P {t("Present")}, A {t("Absent")}, L {t("Late")}, E {t("Excused")}</p>;
