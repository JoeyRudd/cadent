import { applyPlan, discard, goBackToPlan, undoInDraft } from "@/app/plan/actions";
import { DraftBar, type Change } from "@/components/DraftBar";
import type { Day } from "@/lib/draftplan";
import type { viewDraft } from "@/lib/drafts";
import { clock, dayLabel, distance, runLabel, shortDate, shortDayLabel, targetText, type Prefs } from "@/lib/format";
import type { Plan } from "@/lib/plan";
import { canUndo } from "@/lib/planedit";
import type { Finding } from "@/lib/rules";

export type ShownDraft = NonNullable<ReturnType<typeof viewDraft>>;

/** The draft's foot, from what it changes and what the safety rules say about it. */
export function DraftFoot({ userId, draft, prefs }: { userId: string; draft: ShownDraft; prefs: Prefs }) {
  const { version } = draft;
  const words = (f: Finding) => `${shortDayLabel(f.day)}: ${f.message}`;
  return (
    <DraftBar
      version={version}
      changes={changesIn(draft, prefs)}
      errors={draft.errors.map(words)}
      warnings={draft.warnings.map(words)}
      clashes={draft.clashes.map(shortDayLabel)}
      undo={version !== undefined && canUndo(userId, version) ? undoInDraft.bind(null, version) : undefined}
      apply={applyPlan.bind(null, version ?? "")}
      discard={discard.bind(null, version ?? "")}
      goBack={goBackToPlan}
    />
  );
}

/** What's on a day, in a few words: "Easy run, 60 min + Upper lift". */
function onDay({ runs, lifts }: Day, prefs: Prefs): string {
  return [...runs.map((r) => `${runLabel(r)}, ${targetText(r, prefs)}`), ...lifts.map((l) => `${l.name} lift`)].join(" + ") || "Rest";
}

const WEEK_CHANGES = { added: "Week added", removed: "Week removed", cutback: "Lighter week" };

function changesIn({ diff, plan, live }: ShownDraft, prefs: Prefs): Change[] {
  const raceWords = ({ race }: Plan) => `${dayLabel(race.date)}, ${distance(race.distance_m, prefs.units)}, goal ${clock(race.goal_time_s)}`;
  const details = {
    name: { label: "Name", was: live?.name, now: plan.name },
    race: { label: "Race", was: live && raceWords(live), now: raceWords(plan) },
    zones: { label: "Zones", was: undefined, now: "Heart rate zones changed" },
  };
  return [
    ...diff.details.map((key) => ({ key, ...details[key] })),
    ...diff.weeks.map(({ start, change }) => ({
      key: `week ${start}`,
      label: shortDate(start),
      now: change === "cutback" && !plan.weeks.find((w) => w.start === start)?.cutback ? "No longer a lighter week" : WEEK_CHANGES[change],
    })),
    ...diff.days.map(({ date, before, after }) => {
      const [was, now] = [onDay(before, prefs), onDay(after, prefs)];
      return was === now ? { key: date, label: shortDayLabel(date), now: `${now}, steps changed` } : { key: date, label: shortDayLabel(date), was, now };
    }),
  ];
}
