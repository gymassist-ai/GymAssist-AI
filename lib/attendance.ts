export const ATTENDANCE_STATUSES = ['present', 'absent', 'late', 'excused'] as const;

export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

export const DEFAULT_ATTENDANCE_THRESHOLD = 60;
export const DEFAULT_ATTENDANCE_WINDOW_DAYS = 30;
export const MAX_ATTENDANCE_WINDOW_DAYS = 365;

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function getLocalDateOnly(date = new Date()) {
  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return localDate.toISOString().slice(0, 10);
}

export function isDateOnly(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_ONLY_PATTERN.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function normalizeDateOnly(value: unknown, fallback = getLocalDateOnly()) {
  return isDateOnly(value) ? value : fallback;
}

export function addDays(dateOnly: string, days: number) {
  const date = new Date(`${dateOnly}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function daysBetweenInclusive(startDate: string, endDate: string) {
  const start = new Date(`${startDate}T00:00:00.000Z`).getTime();
  const end = new Date(`${endDate}T00:00:00.000Z`).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 0;
  return Math.floor((end - start) / 86400000) + 1;
}

export function normalizeAttendanceStatus(value: unknown): AttendanceStatus | null {
  const status = String(value || '').trim().toLowerCase();
  return ATTENDANCE_STATUSES.includes(status as AttendanceStatus) ? (status as AttendanceStatus) : null;
}

export function clampAttendanceThreshold(value: unknown) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return DEFAULT_ATTENDANCE_THRESHOLD;
  return Math.min(100, Math.max(1, Math.round(parsed)));
}

export function clampAttendanceWindowDays(value: unknown) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return DEFAULT_ATTENDANCE_WINDOW_DAYS;
  return Math.min(MAX_ATTENDANCE_WINDOW_DAYS, Math.max(1, Math.round(parsed)));
}

export function normalizePhoneForWhatsApp(phone: unknown) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
  return digits;
}

export function buildLowAttendanceReminderMessage({
  attendancePercentage,
  gymName,
  memberName,
  periodEnd,
  periodStart,
}: {
  attendancePercentage: number;
  gymName?: string | null;
  memberName: string;
  periodEnd: string;
  periodStart: string;
}) {
  const sender = gymName?.trim() || 'your gym';
  return [
    `Hi ${memberName},`,
    '',
    `This is a friendly attendance reminder from ${sender}. Your attendance from ${periodStart} to ${periodEnd} is ${attendancePercentage}%.`,
    '',
    'Consistency matters for results. Please try to attend your sessions regularly this week.',
    '',
    `Regards,`,
    sender,
  ].join('\n');
}

export function buildWhatsAppUrl(phone: unknown, message: string) {
  const normalizedPhone = normalizePhoneForWhatsApp(phone);
  if (!normalizedPhone) return '';
  return `https://wa.me/${normalizedPhone}?text=${encodeURIComponent(message)}`;
}

export function csvEscape(value: unknown) {
  const text = String(value ?? '');
  if (!/[",\r\n]/.test(text)) return text;
  return `"${text.replace(/"/g, '""')}"`;
}
