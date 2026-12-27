const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const DAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function toDate(value: Date | number | string): Date {
  if (value instanceof Date) return new Date(value.getTime());
  return new Date(value);
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

export function parseISO(dateString: string): Date {
  if (!dateString) return new Date(NaN);
  // Handle YYYY-MM-DD in local time just like date-fns parseISO
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateString.trim());
  if (m) {
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0);
  }
  return new Date(dateString);
}

export function format(dateInput: Date | number | string, pattern: string): string {
  const d = toDate(dateInput);
  if (Number.isNaN(d.getTime())) return '';

  const year = d.getFullYear();
  const monthIdx = d.getMonth();
  const day = d.getDate();
  const dayOfWeek = d.getDay();
  const hours = d.getHours();
  const minutes = d.getMinutes();

  return pattern.replace(
    /EEEE|EEE|MMMM|MMM|MM|yyyy|dd|d|HH|mm/g,
    (token) => {
      switch (token) {
        case 'EEEE':
          return DAY_NAMES[dayOfWeek];
        case 'EEE':
          return DAY_SHORT[dayOfWeek];
        case 'MMMM':
          return MONTH_NAMES[monthIdx];
        case 'MMM':
          return MONTH_SHORT[monthIdx];
        case 'MM':
          return pad2(monthIdx + 1);
        case 'yyyy':
          return String(year);
        case 'dd':
          return pad2(day);
        case 'd':
          return String(day);
        case 'HH':
          return pad2(hours);
        case 'mm':
          return pad2(minutes);
        default:
          return token;
      }
    }
  );
}

export function startOfDay(dateInput: Date | number): Date {
  const d = toDate(dateInput);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function endOfDay(dateInput: Date | number): Date {
  const d = toDate(dateInput);
  d.setHours(23, 59, 59, 999);
  return d;
}

export function startOfWeek(
  dateInput: Date | number,
  options?: { weekStartsOn?: number }
): Date {
  const weekStartsOn = options?.weekStartsOn ?? 0;
  const d = startOfDay(dateInput);
  const day = d.getDay();
  const diff = (day < weekStartsOn ? 7 : 0) + day - weekStartsOn;
  d.setDate(d.getDate() - diff);
  return d;
}

export function endOfWeek(
  dateInput: Date | number,
  options?: { weekStartsOn?: number }
): Date {
  const s = startOfWeek(dateInput, options);
  s.setDate(s.getDate() + 6);
  s.setHours(23, 59, 59, 999);
  return s;
}

export function startOfMonth(dateInput: Date | number): Date {
  const d = toDate(dateInput);
  return new Date(d.getFullYear(), d.getMonth(), 1, 0, 0, 0, 0);
}

export function endOfMonth(dateInput: Date | number): Date {
  const d = toDate(dateInput);
  return new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59, 999);
}

export function startOfYear(dateInput: Date | number): Date {
  const d = toDate(dateInput);
  return new Date(d.getFullYear(), 0, 1, 0, 0, 0, 0);
}

export function endOfYear(dateInput: Date | number): Date {
  const d = toDate(dateInput);
  return new Date(d.getFullYear(), 11, 31, 23, 59, 59, 999);
}

export function addDays(dateInput: Date | number, amount: number): Date {
  const d = toDate(dateInput);
  d.setDate(d.getDate() + amount);
  return d;
}

export function subDays(dateInput: Date | number, amount: number): Date {
  return addDays(dateInput, -amount);
}

export function addWeeks(dateInput: Date | number, amount: number): Date {
  return addDays(dateInput, amount * 7);
}

export function subWeeks(dateInput: Date | number, amount: number): Date {
  return addDays(dateInput, -amount * 7);
}

export function addMonths(dateInput: Date | number, amount: number): Date {
  const d = toDate(dateInput);
  const desiredMonth = d.getMonth() + amount;
  const dateWithDesiredMonth = new Date(d.getFullYear(), desiredMonth, 1, d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds());
  const daysInMonth = new Date(dateWithDesiredMonth.getFullYear(), dateWithDesiredMonth.getMonth() + 1, 0).getDate();
  dateWithDesiredMonth.setDate(Math.min(d.getDate(), daysInMonth));
  return dateWithDesiredMonth;
}

export function subMonths(dateInput: Date | number, amount: number): Date {
  return addMonths(dateInput, -amount);
}

export function addYears(dateInput: Date | number, amount: number): Date {
  return addMonths(dateInput, amount * 12);
}

export function subYears(dateInput: Date | number, amount: number): Date {
  return addMonths(dateInput, -amount * 12);
}

export function eachDayOfInterval(interval: { start: Date | number; end: Date | number }): Date[] {
  const start = startOfDay(interval.start);
  const end = startOfDay(interval.end);
  const days: Date[] = [];
  if (start.getTime() > end.getTime()) return days;
  const cursor = new Date(start.getTime());
  while (cursor.getTime() <= end.getTime()) {
    days.push(new Date(cursor.getTime()));
    cursor.setDate(cursor.getDate() + 1);
  }
  return days;
}

export function isWithinInterval(
  dateInput: Date | number,
  interval: { start: Date | number; end: Date | number }
): boolean {
  const time = toDate(dateInput).getTime();
  const startTime = toDate(interval.start).getTime();
  const endTime = toDate(interval.end).getTime();
  return time >= startTime && time <= endTime;
}

export function isBefore(dateInput: Date | number, dateToCompare: Date | number): boolean {
  return toDate(dateInput).getTime() < toDate(dateToCompare).getTime();
}

export function isSameDay(dateLeft: Date | number, dateRight: Date | number): boolean {
  const a = toDate(dateLeft);
  const b = toDate(dateRight);
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function isSameMonth(dateLeft: Date | number, dateRight: Date | number): boolean {
  const a = toDate(dateLeft);
  const b = toDate(dateRight);
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth();
}

export function isToday(dateInput: Date | number): boolean {
  return isSameDay(dateInput, new Date());
}
