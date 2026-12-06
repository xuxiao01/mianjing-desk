import { minuteMs, tomatoFor, type FocusRecord } from './focusModel';
import { calendarFocusRange, shiftLocalDay } from './focusStats';

const practiceSchedules = [
  [25, 55, 37],
  [20, 45],
  [48, 25, 34, 26],
  [12, 35, 25],
  [25, 27, 50, 25, 35],
  [24, 58, 42],
];

export function createDemoFocusRecords(today: number): FocusRecord[] {
  const { start } = calendarFocusRange(today, 'month', -13);
  const records: FocusRecord[] = [];
  for (let day = start, index = 0; day <= today; day = shiftLocalDay(day, 1), index++) {
    const date = new Date(day);
    const week = Math.floor(index / 7);
    if (day !== today && (date.getDay() === 0 || (index + week * 3) % 11 < 2)) continue;

    const schedule = practiceSchedules[(index + week) % practiceSchedules.length]!;
    schedule.forEach((minutes, session) => {
      date.setHours(9 + session * 2, (index * 7 + session * 11) % 60, 0, 0);
      const endedAt = date.getTime();
      const elapsedMs = minutes * minuteMs;
      const endedEarly = (index + session) % 13 === 0;
      records.push({
        id: `demo-${day}-${session}`,
        mode: endedEarly || session % 2 ? 'countdown' : 'count-up',
        openedAt: endedAt - elapsedMs,
        endedAt,
        elapsedMs,
        status: endedEarly ? 'ended-early' : 'completed',
        reward: endedEarly ? null : tomatoFor(elapsedMs),
      });
    });
  }
  return records;
}
