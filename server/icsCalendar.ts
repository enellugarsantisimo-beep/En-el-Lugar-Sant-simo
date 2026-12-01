export interface CalendarActivityEvent {
  id: string;
  uid: string;
  title: string;
  description: string;
  location: string;
  date: string; // YYYY-MM-DD in calendar timezone
  endDate: string; // YYYY-MM-DD inclusive
  startTime: string | null; // HH:mm (24h) or null for all-day
  endTime: string | null; // HH:mm (24h) or null
  allDay: boolean;
}

export interface ParsedCalendarResponse {
  calendarName: string;
  timezone: string;
  year: number;
  month: number;
  events: CalendarActivityEvent[];
}

interface RawVEvent {
  uid: string;
  recurrenceId?: string;
  summary: string;
  description: string;
  location: string;
  dtStartRaw: string;
  dtStartParams: Record<string, string>;
  dtEndRaw?: string;
  dtEndParams: Record<string, string>;
  durationRaw?: string;
  rruleRaw?: string;
  exdates: string[];
  status?: string;
}

interface ParsedDateValue {
  allDay: boolean;
  dateStr: string; // YYYY-MM-DD in target timezone
  timeStr: string | null; // HH:mm in target timezone
  utcMs: number; // epoch ms representing start instant (or UTC midnight for all-day)
}

function unfoldIcsLines(rawText: string): string[] {
  const normalized = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const unfolded = normalized.replace(/\n[ \t]/g, '');
  return unfolded.split('\n');
}

function unescapeIcsText(value: string): string {
  return value
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

function parsePropertyLine(line: string): {
  name: string;
  params: Record<string, string>;
  value: string;
} | null {
  let inQuotes = false;
  let colonIdx = -1;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === ':' && !inQuotes) {
      colonIdx = i;
      break;
    }
  }
  if (colonIdx === -1) return null;

  const left = line.slice(0, colonIdx);
  const value = line.slice(colonIdx + 1);
  const parts = left.split(';');
  const name = parts[0].toUpperCase();
  const params: Record<string, string> = {};

  for (let i = 1; i < parts.length; i++) {
    const eqIdx = parts[i].indexOf('=');
    if (eqIdx !== -1) {
      const pKey = parts[i].slice(0, eqIdx).toUpperCase();
      const pVal = parts[i].slice(eqIdx + 1).replace(/^"|"$/g, '');
      params[pKey] = pVal;
    }
  }

  return { name, params, value };
}

function formatInTimeZone(date: Date, timeZone: string): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  dateStr: string;
  timeStr: string;
} {
  try {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = fmt.formatToParts(date);
    const map: Record<string, string> = {};
    for (const part of parts) {
      if (part.type !== 'literal') {
        map[part.type] = part.value;
      }
    }
    const year = Number(map.year);
    const month = Number(map.month);
    const day = Number(map.day);
    const rawHour = Number(map.hour);
    const hour = rawHour === 24 ? 0 : rawHour;
    const minute = Number(map.minute);
    const pad = (n: number) => String(n).padStart(2, '0');
    return {
      year,
      month,
      day,
      hour,
      minute,
      dateStr: `${year}-${pad(month)}-${pad(day)}`,
      timeStr: `${pad(hour)}:${pad(minute)}`,
    };
  } catch {
    const pad = (n: number) => String(n).padStart(2, '0');
    const year = date.getUTCFullYear();
    const month = date.getUTCMonth() + 1;
    const day = date.getUTCDate();
    const hour = date.getUTCHours();
    const minute = date.getUTCMinutes();
    return {
      year,
      month,
      day,
      hour,
      minute,
      dateStr: `${year}-${pad(month)}-${pad(day)}`,
      timeStr: `${pad(hour)}:${pad(minute)}`,
    };
  }
}

function getTzOffsetMs(utcGuessMs: number, timeZone: string): number {
  const inTz = formatInTimeZone(new Date(utcGuessMs), timeZone);
  const asUtc = Date.UTC(inTz.year, inTz.month - 1, inTz.day, inTz.hour, inTz.minute, 0);
  return asUtc - utcGuessMs;
}

function zonedDateTimeToUtcMs(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  timeZone: string
): number {
  const guess = Date.UTC(year, month - 1, day, hour, minute, second);
  const offset1 = getTzOffsetMs(guess, timeZone);
  const refined = guess - offset1;
  const offset2 = getTzOffsetMs(refined, timeZone);
  return guess - offset2;
}

function parseIcsDateValue(
  rawValue: string,
  params: Record<string, string>,
  calendarTz: string
): ParsedDateValue | null {
  const val = rawValue.trim();
  if (/^\d{8}$/.test(val) || params.VALUE === 'DATE') {
    const match = val.match(/^(\d{4})(\d{2})(\d{2})/);
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const pad = (n: number) => String(n).padStart(2, '0');
    return {
      allDay: true,
      dateStr: `${year}-${pad(month)}-${pad(day)}`,
      timeStr: null,
      utcMs: Date.UTC(year, month - 1, day, 0, 0, 0),
    };
  }

  const dtMatch = val.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/);
  if (!dtMatch) return null;

  const year = Number(dtMatch[1]);
  const month = Number(dtMatch[2]);
  const day = Number(dtMatch[3]);
  const hour = Number(dtMatch[4]);
  const minute = Number(dtMatch[5]);
  const second = Number(dtMatch[6]);
  const isUtc = dtMatch[7] === 'Z';

  let utcMs: number;
  if (isUtc) {
    utcMs = Date.UTC(year, month - 1, day, hour, minute, second);
  } else {
    const sourceTz = params.TZID || calendarTz;
    utcMs = zonedDateTimeToUtcMs(year, month, day, hour, minute, second, sourceTz);
  }

  const target = formatInTimeZone(new Date(utcMs), calendarTz);
  return {
    allDay: false,
    dateStr: target.dateStr,
    timeStr: target.timeStr,
    utcMs,
  };
}

function parseDurationMs(durationRaw: string): number {
  const match = durationRaw.match(
    /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i
  );
  if (!match) return 0;
  const sign = match[1] === '-' ? -1 : 1;
  const weeks = Number(match[2] || 0);
  const days = Number(match[3] || 0);
  const hours = Number(match[4] || 0);
  const minutes = Number(match[5] || 0);
  const seconds = Number(match[6] || 0);
  return (
    sign *
    (((weeks * 7 + days) * 24 * 3600 + hours * 3600 + minutes * 60 + seconds) * 1000)
  );
}

function addDaysToDateStr(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

function getDaysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

const WEEKDAY_MAP: Record<string, number> = {
  SU: 0,
  MO: 1,
  TU: 2,
  WE: 3,
  TH: 4,
  FR: 5,
  SA: 6,
};

function expandRecurringStarts(
  startParsed: ParsedDateValue,
  rruleRaw: string,
  windowStartMs: number,
  windowEndMs: number,
  exdateSet: Set<string>,
  calendarTz: string
): number[] {
  const parts: Record<string, string> = {};
  for (const segment of rruleRaw.split(';')) {
    const eq = segment.indexOf('=');
    if (eq !== -1) {
      parts[segment.slice(0, eq).toUpperCase()] = segment.slice(eq + 1).toUpperCase();
    }
  }

  const freq = parts.FREQ;
  if (!freq) return [startParsed.utcMs];

  const interval = Math.max(1, Number(parts.INTERVAL || 1));
  const count = parts.COUNT ? Number(parts.COUNT) : undefined;
  let untilMs = Infinity;
  if (parts.UNTIL) {
    const parsedUntil = parseIcsDateValue(parts.UNTIL, {}, calendarTz);
    if (parsedUntil) {
      untilMs = parsedUntil.allDay
        ? parsedUntil.utcMs + 86400000 - 1
        : parsedUntil.utcMs;
    }
  }

  const effectiveLimit = Math.min(windowEndMs, untilMs);
  const baseDate = new Date(startParsed.utcMs);
  const startInTz = startParsed.allDay
    ? {
        year: baseDate.getUTCFullYear(),
        month: baseDate.getUTCMonth() + 1,
        day: baseDate.getUTCDate(),
        hour: 0,
        minute: 0,
      }
    : formatInTimeZone(baseDate, calendarTz);

  const makeUtcMs = (y: number, m: number, d: number) => {
    if (startParsed.allDay) {
      return Date.UTC(y, m - 1, d, 0, 0, 0);
    }
    return zonedDateTimeToUtcMs(
      y,
      m,
      d,
      startInTz.hour,
      startInTz.minute,
      0,
      calendarTz
    );
  };

  const results: number[] = [];
  let emittedCount = 0;

  const tryEmit = (ms: number): boolean => {
    if (ms > untilMs) return false;
    if (count !== undefined && emittedCount >= count) return false;
    emittedCount++;
    const key = startParsed.allDay
      ? new Date(ms).toISOString().slice(0, 10)
      : formatInTimeZone(new Date(ms), calendarTz).dateStr;
    if (!exdateSet.has(key) && ms >= windowStartMs && ms <= windowEndMs) {
      results.push(ms);
    }
    return ms <= effectiveLimit;
  };

  const MAX_ITER = 2000;

  if (freq === 'DAILY') {
    for (let i = 0; i < MAX_ITER; i++) {
      const dt = new Date(Date.UTC(startInTz.year, startInTz.month - 1, startInTz.day + i * interval));
      const ms = makeUtcMs(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
      if (ms > effectiveLimit) break;
      if (!tryEmit(ms)) break;
    }
  } else if (freq === 'WEEKLY') {
    const baseDow = new Date(Date.UTC(startInTz.year, startInTz.month - 1, startInTz.day)).getUTCDay();
    const byDayList = parts.BYDAY
      ? parts.BYDAY.split(',')
          .map((d) => WEEKDAY_MAP[d.slice(-2)])
          .filter((n) => n !== undefined)
      : [baseDow];
    const uniqueDays = Array.from(new Set(byDayList)).sort((a, b) => a - b);

    // Week start (Sunday of start week)
    const week0Sunday = new Date(
      Date.UTC(startInTz.year, startInTz.month - 1, startInTz.day - baseDow)
    );

    for (let w = 0; w < MAX_ITER; w++) {
      let exceeded = false;
      for (const dow of uniqueDays) {
        const dt = new Date(week0Sunday.getTime());
        dt.setUTCDate(week0Sunday.getUTCDate() + w * interval * 7 + dow);
        const ms = makeUtcMs(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
        if (ms < startParsed.utcMs) continue;
        if (ms > effectiveLimit) {
          exceeded = true;
          break;
        }
        if (!tryEmit(ms)) {
          exceeded = true;
          break;
        }
      }
      if (exceeded) break;
    }
  } else if (freq === 'MONTHLY') {
    const byDayRaw = parts.BYDAY ? parts.BYDAY.split(',')[0] : undefined;
    const byMonthDay = parts.BYMONTHDAY ? Number(parts.BYMONTHDAY) : startInTz.day;

    for (let mOffset = 0; mOffset < MAX_ITER; mOffset++) {
      const totalMonths = startInTz.year * 12 + (startInTz.month - 1) + mOffset * interval;
      const curYear = Math.floor(totalMonths / 12);
      const curMonth = (totalMonths % 12) + 1;
      const daysInMonth = getDaysInMonth(curYear, curMonth);

      let targetDay: number | null = null;
      if (byDayRaw) {
        const match = byDayRaw.match(/^([+-]?\d+)?([A-Z]{2})$/);
        if (match) {
          const nth = match[1] ? Number(match[1]) : 1;
          const dow = WEEKDAY_MAP[match[2]];
          if (dow !== undefined) {
            const matchingDays: number[] = [];
            for (let d = 1; d <= daysInMonth; d++) {
              if (new Date(Date.UTC(curYear, curMonth - 1, d)).getUTCDay() === dow) {
                matchingDays.push(d);
              }
            }
            if (nth > 0 && nth <= matchingDays.length) {
              targetDay = matchingDays[nth - 1];
            } else if (nth < 0 && Math.abs(nth) <= matchingDays.length) {
              targetDay = matchingDays[matchingDays.length + nth];
            }
          }
        }
      } else if (byMonthDay > 0 && byMonthDay <= daysInMonth) {
        targetDay = byMonthDay;
      }

      if (targetDay !== null) {
        const ms = makeUtcMs(curYear, curMonth, targetDay);
        if (ms >= startParsed.utcMs) {
          if (ms > effectiveLimit) break;
          if (!tryEmit(ms)) break;
        }
      }
    }
  } else if (freq === 'YEARLY') {
    for (let yOffset = 0; yOffset < 50; yOffset++) {
      const curYear = startInTz.year + yOffset * interval;
      const daysInMonth = getDaysInMonth(curYear, startInTz.month);
      if (startInTz.day <= daysInMonth) {
        const ms = makeUtcMs(curYear, startInTz.month, startInTz.day);
        if (ms > effectiveLimit) break;
        if (!tryEmit(ms)) break;
      }
    }
  }

  return results;
}

export function parseIcsForMonth(
  icsText: string,
  year: number,
  month: number,
  defaultTz = 'America/Bogota'
): ParsedCalendarResponse {
  const lines = unfoldIcsLines(icsText);
  let calendarName = 'CRONOGRAMA ACTIVIDADES';
  let calendarTz = defaultTz;

  const rawEvents: RawVEvent[] = [];
  let currentEvent: RawVEvent | null = null;
  let insideSubComponent = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    if (trimmed === 'BEGIN:VEVENT') {
      currentEvent = {
        uid: '',
        summary: '',
        description: '',
        location: '',
        dtStartRaw: '',
        dtStartParams: {},
        dtEndParams: {},
        exdates: [],
      };
      insideSubComponent = false;
      continue;
    }

    if (trimmed === 'END:VEVENT') {
      if (currentEvent && currentEvent.dtStartRaw && currentEvent.status !== 'CANCELLED') {
        rawEvents.push(currentEvent);
      }
      currentEvent = null;
      continue;
    }

    if (currentEvent && trimmed.startsWith('BEGIN:')) {
      insideSubComponent = true;
      continue;
    }
    if (currentEvent && trimmed.startsWith('END:')) {
      insideSubComponent = false;
      continue;
    }
    if (insideSubComponent) continue;

    const parsed = parsePropertyLine(trimmed);
    if (!parsed) continue;

    if (!currentEvent) {
      if (parsed.name === 'X-WR-CALNAME') {
        calendarName = unescapeIcsText(parsed.value) || calendarName;
      } else if (parsed.name === 'X-WR-TIMEZONE') {
        calendarTz = parsed.value.trim() || calendarTz;
      }
      continue;
    }

    switch (parsed.name) {
      case 'UID':
        currentEvent.uid = parsed.value.trim();
        break;
      case 'RECURRENCE-ID':
        currentEvent.recurrenceId = parsed.value.trim();
        break;
      case 'SUMMARY':
        currentEvent.summary = unescapeIcsText(parsed.value);
        break;
      case 'DESCRIPTION':
        currentEvent.description = unescapeIcsText(parsed.value);
        break;
      case 'LOCATION':
        currentEvent.location = unescapeIcsText(parsed.value);
        break;
      case 'DTSTART':
        currentEvent.dtStartRaw = parsed.value.trim();
        currentEvent.dtStartParams = parsed.params;
        break;
      case 'DTEND':
        currentEvent.dtEndRaw = parsed.value.trim();
        currentEvent.dtEndParams = parsed.params;
        break;
      case 'DURATION':
        currentEvent.durationRaw = parsed.value.trim();
        break;
      case 'RRULE':
        currentEvent.rruleRaw = parsed.value.trim();
        break;
      case 'EXDATE':
        for (const item of parsed.value.split(',')) {
          const exParsed = parseIcsDateValue(item.trim(), parsed.params, calendarTz);
          if (exParsed) currentEvent.exdates.push(exParsed.dateStr);
        }
        break;
      case 'STATUS':
        currentEvent.status = parsed.value.trim().toUpperCase();
        break;
      default:
        break;
    }
  }

  // Month bounds in target timezone (expanded ±1 day to capture spanning multi-day events cleanly)
  const daysInMonth = getDaysInMonth(year, month);
  const monthStartMs = zonedDateTimeToUtcMs(year, month, 1, 0, 0, 0, calendarTz) - 86400000;
  const monthEndMs =
    zonedDateTimeToUtcMs(year, month, daysInMonth, 23, 59, 59, calendarTz) + 86400000;
  const pad = (n: number) => String(n).padStart(2, '0');
  const monthPrefix = `${year}-${pad(month)}-`;

  // Collect recurrence overrides (UID + date)
  const overrideKeys = new Set<string>();
  for (const ev of rawEvents) {
    if (ev.recurrenceId && ev.uid) {
      const recParsed = parseIcsDateValue(ev.recurrenceId, ev.dtStartParams, calendarTz);
      if (recParsed) overrideKeys.add(`${ev.uid}::${recParsed.dateStr}`);
    }
  }

  const outputEvents: CalendarActivityEvent[] = [];

  for (const ev of rawEvents) {
    const startParsed = parseIcsDateValue(ev.dtStartRaw, ev.dtStartParams, calendarTz);
    if (!startParsed) continue;

    let durationMs = 0;
    if (ev.dtEndRaw) {
      const endParsed = parseIcsDateValue(ev.dtEndRaw, ev.dtEndParams, calendarTz);
      if (endParsed) {
        durationMs = Math.max(0, endParsed.utcMs - startParsed.utcMs);
      }
    } else if (ev.durationRaw) {
      durationMs = Math.max(0, parseDurationMs(ev.durationRaw));
    }

    const exdateSet = new Set(ev.exdates);
    let occurrenceStarts: number[];

    if (ev.rruleRaw) {
      // Allow lookback by duration so multi-day recurring events starting slightly before monthStart still show
      occurrenceStarts = expandRecurringStarts(
        startParsed,
        ev.rruleRaw,
        monthStartMs - Math.min(durationMs, 31 * 86400000),
        monthEndMs,
        exdateSet,
        calendarTz
      );
    } else {
      occurrenceStarts = [startParsed.utcMs];
    }

    for (const occStartMs of occurrenceStarts) {
      const occEndMs = occStartMs + durationMs;
      if (occEndMs < monthStartMs || occStartMs > monthEndMs) continue;

      let startDateStr: string;
      let endDateStr: string;
      let startTime: string | null = null;
      let endTime: string | null = null;

      if (startParsed.allDay) {
        startDateStr = new Date(occStartMs).toISOString().slice(0, 10);
        // RFC-5545 all-day DTEND is exclusive; subtract 1ms if duration > 0
        const inclusiveEndMs = durationMs >= 86400000 ? occEndMs - 86400000 : occStartMs;
        endDateStr = new Date(inclusiveEndMs).toISOString().slice(0, 10);
      } else {
        const sTz = formatInTimeZone(new Date(occStartMs), calendarTz);
        const eTz = formatInTimeZone(
          new Date(durationMs > 0 ? occEndMs : occStartMs),
          calendarTz
        );
        startDateStr = sTz.dateStr;
        startTime = sTz.timeStr;
        endDateStr = eTz.dateStr;
        endTime = durationMs > 0 ? eTz.timeStr : null;
      }

      if (ev.rruleRaw && !ev.recurrenceId && overrideKeys.has(`${ev.uid}::${startDateStr}`)) {
        continue;
      }

      // Emit one entry per covered day inside the requested month
      let cursor = startDateStr;
      let safety = 0;
      while (cursor <= endDateStr && safety < 35) {
        if (cursor.startsWith(monthPrefix)) {
          outputEvents.push({
            id: `${ev.uid || ev.summary}_${occStartMs}_${cursor}`,
            uid: ev.uid,
            title: ev.summary || 'Actividad',
            description: ev.description,
            location: ev.location,
            date: cursor,
            endDate: endDateStr,
            startTime: cursor === startDateStr ? startTime : null,
            endTime: cursor === endDateStr ? endTime : null,
            allDay: startParsed.allDay,
          });
        }
        cursor = addDaysToDateStr(cursor, 1);
        safety++;
      }
    }
  }

  outputEvents.sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    if (a.allDay && !b.allDay) return -1;
    if (!a.allDay && b.allDay) return 1;
    return (a.startTime || '').localeCompare(b.startTime || '');
  });

  return {
    calendarName,
    timezone: calendarTz,
    year,
    month,
    events: outputEvents,
  };
}
