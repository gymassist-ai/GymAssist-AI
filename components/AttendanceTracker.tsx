'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarCheck,
  Check,
  Clock3,
  Download,
  MessageCircle,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  UserCheck,
  UserX,
} from 'lucide-react';
import { motion } from 'motion/react';
import {
  addDays,
  ATTENDANCE_STATUSES,
  clampAttendanceThreshold,
  clampAttendanceWindowDays,
  DEFAULT_ATTENDANCE_THRESHOLD,
  DEFAULT_ATTENDANCE_WINDOW_DAYS,
  getLocalDateOnly,
  type AttendanceStatus,
} from '@/lib/attendance';
import { cn } from '@/lib/utils';
import type { Member } from './MemberModal';

type ToastPayload = { message: string; type: 'success' | 'error' };

type AttendanceSummaryMember = Member & {
  absent_count: number;
  attended_days: number;
  attendance_percentage: number | null;
  excused_count: number;
  is_low_attendance: boolean;
  late_count: number;
  marked_days: number;
  member_record_id: string;
  notes?: string;
  present_count: number;
  record_id?: string | null;
  status_for_date: AttendanceStatus | 'unmarked';
};

type AttendancePayload = {
  configured?: boolean;
  counts: Record<AttendanceStatus | 'unmarked', number>;
  daily_attendance_percentage: number | null;
  date: string;
  end_date: string;
  error?: string;
  low_attendance: AttendanceSummaryMember[];
  low_attendance_count: number;
  marked_today: number;
  member_summaries: AttendanceSummaryMember[];
  start_date: string;
  threshold: number;
  total_days: number;
  total_members: number;
  unmarked_today: number;
};

type ReminderDraft = {
  id: string;
  member_name: string;
  message: string;
  phone: string;
  whatsapp_url: string;
};

const STATUS_META: Record<AttendanceStatus, { icon: typeof Check; label: string; tone: string }> = {
  absent: { icon: UserX, label: 'Absent', tone: 'border-red-300/20 bg-red-400/10 text-red-100 hover:border-red-300/40' },
  excused: { icon: ShieldCheck, label: 'Excused', tone: 'border-sky-300/20 bg-sky-400/10 text-sky-100 hover:border-sky-300/40' },
  late: { icon: Clock3, label: 'Late', tone: 'border-amber-300/20 bg-amber-300/10 text-amber-100 hover:border-amber-300/40' },
  present: { icon: UserCheck, label: 'Present', tone: 'border-emerald-300/20 bg-emerald-300/10 text-emerald-100 hover:border-emerald-300/40' },
};

function GlassPanel({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn('rounded-lg border border-white/10 bg-white/[0.055] shadow-[0_18px_60px_rgba(0,0,0,0.24)] backdrop-blur-xl', className)}>
      {children}
    </div>
  );
}

function MetricTile({ icon: Icon, label, value, helper }: { icon: typeof CalendarCheck; label: string; value: string; helper: string }) {
  return (
    <GlassPanel className="p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm text-white/45">{label}</p>
          <p className="mt-2 truncate text-3xl font-semibold text-white">{value}</p>
          <p className="mt-1 text-xs text-white/35">{helper}</p>
        </div>
        <div className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-emerald-300/10 text-emerald-200">
          <Icon className="h-5 w-5" />
        </div>
      </div>
    </GlassPanel>
  );
}

function statusLabel(status: AttendanceSummaryMember['status_for_date']) {
  if (status === 'unmarked') return 'Unmarked';
  return STATUS_META[status].label;
}

function statusTone(status: AttendanceSummaryMember['status_for_date']) {
  if (status === 'present') return 'border-emerald-300/20 bg-emerald-300/10 text-emerald-100';
  if (status === 'late') return 'border-amber-300/20 bg-amber-300/10 text-amber-100';
  if (status === 'absent') return 'border-red-300/20 bg-red-400/10 text-red-100';
  if (status === 'excused') return 'border-sky-300/20 bg-sky-400/10 text-sky-100';
  return 'border-white/10 bg-white/[0.06] text-white/55';
}

export default function AttendanceTracker({
  getAuthHeaders,
  gymName,
  members,
  onToast,
}: {
  getAuthHeaders: () => Record<string, string>;
  gymName: string;
  members: Member[];
  onToast: (toast: ToastPayload) => void;
}) {
  const [attendanceDate, setAttendanceDate] = useState(getLocalDateOnly());
  const [threshold, setThreshold] = useState(DEFAULT_ATTENDANCE_THRESHOLD);
  const [windowDays, setWindowDays] = useState(DEFAULT_ATTENDANCE_WINDOW_DAYS);
  const [searchQuery, setSearchQuery] = useState('');
  const [data, setData] = useState<AttendancePayload | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [preparedReminders, setPreparedReminders] = useState<ReminderDraft[]>([]);

  const periodStart = useMemo(() => addDays(attendanceDate, -(windowDays - 1)), [attendanceDate, windowDays]);

  const loadSettings = useCallback(async () => {
    try {
      const res = await fetch('/api/attendance/settings', {
        headers: getAuthHeaders(),
      });
      const payload = await res.json().catch(() => ({}));
      if (res.ok && payload.settings) {
        setThreshold(clampAttendanceThreshold(payload.settings.low_attendance_threshold));
        setWindowDays(clampAttendanceWindowDays(payload.settings.attendance_window_days));
      }
    } catch (error) {
      console.error('Failed to load attendance settings', error);
    }
  }, [getAuthHeaders]);

  const loadAttendance = useCallback(async () => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams({
        date: attendanceDate,
        end: attendanceDate,
        start: periodStart,
        threshold: String(threshold),
        windowDays: String(windowDays),
      });
      const res = await fetch(`/api/attendance?${params.toString()}`, {
        headers: getAuthHeaders(),
      });
      const payload = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(payload.error || 'Attendance could not be loaded.');
      }

      setData(payload);
      if (payload.configured === false && payload.error) {
        onToast({ message: payload.error, type: 'error' });
      }
    } catch (error: any) {
      setData(null);
      onToast({ message: error.message || 'Attendance could not be loaded.', type: 'error' });
    } finally {
      setIsLoading(false);
    }
  }, [attendanceDate, getAuthHeaders, onToast, periodStart, threshold, windowDays]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  useEffect(() => {
    loadAttendance();
  }, [loadAttendance]);

  const visibleMembers = useMemo(() => {
    const source = data?.member_summaries?.length
      ? data.member_summaries
      : members.map((member) => ({
          ...member,
          absent_count: 0,
          attended_days: 0,
          attendance_percentage: null,
          excused_count: 0,
          is_low_attendance: false,
          late_count: 0,
          marked_days: 0,
          member_record_id: member.id || member.member_name,
          present_count: 0,
          status_for_date: 'unmarked' as const,
        }));
    const query = searchQuery.trim().toLowerCase();
    if (!query) return source;
    return source.filter((member) =>
      [member.member_name, member.member_id, member.phone]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(query)),
    );
  }, [data?.member_summaries, members, searchQuery]);

  const saveSettings = async () => {
    setSavingKey('settings');
    try {
      const res = await fetch('/api/attendance/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify({
          attendance_window_days: windowDays,
          low_attendance_threshold: threshold,
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Attendance settings could not be saved.');
      onToast({ message: 'Attendance settings saved.', type: 'success' });
      await loadAttendance();
    } catch (error: any) {
      onToast({ message: error.message || 'Attendance settings could not be saved.', type: 'error' });
    } finally {
      setSavingKey(null);
    }
  };

  const markAttendance = async (member: AttendanceSummaryMember, status: AttendanceStatus) => {
    const key = `${member.member_record_id}-${status}`;
    setSavingKey(key);
    try {
      const res = await fetch('/api/attendance', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify({
          attendance_date: attendanceDate,
          member_id: member.member_id || null,
          member_name: member.member_name,
          member_record_id: member.member_record_id,
          phone: member.phone || null,
          status,
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Attendance could not be saved.');
      await loadAttendance();
    } catch (error: any) {
      onToast({ message: error.message || 'Attendance could not be saved.', type: 'error' });
    } finally {
      setSavingKey(null);
    }
  };

  const bulkMark = async (status: AttendanceStatus) => {
    if (!visibleMembers.length) return;
    setSavingKey(`bulk-${status}`);
    try {
      const res = await fetch('/api/attendance', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify({
          attendance_date: attendanceDate,
          records: visibleMembers.map((member) => ({
            member_id: member.member_id || null,
            member_name: member.member_name,
            member_record_id: member.member_record_id,
            phone: member.phone || null,
            status,
          })),
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Bulk attendance could not be saved.');
      onToast({ message: `${visibleMembers.length} attendance records updated.`, type: 'success' });
      await loadAttendance();
    } catch (error: any) {
      onToast({ message: error.message || 'Bulk attendance could not be saved.', type: 'error' });
    } finally {
      setSavingKey(null);
    }
  };

  const exportCsv = async () => {
    setSavingKey('export');
    try {
      const params = new URLSearchParams({
        end: attendanceDate,
        start: periodStart,
        windowDays: String(windowDays),
      });
      const res = await fetch(`/api/attendance/export?${params.toString()}`, {
        headers: getAuthHeaders(),
      });

      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        throw new Error(payload.error || 'Attendance export failed.');
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `gymassist-attendance-${periodStart}-to-${attendanceDate}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      onToast({ message: 'Attendance CSV exported.', type: 'success' });
    } catch (error: any) {
      onToast({ message: error.message || 'Attendance export failed.', type: 'error' });
    } finally {
      setSavingKey(null);
    }
  };

  const prepareReminders = async (targetMembers: AttendanceSummaryMember[]) => {
    if (!targetMembers.length) return;
    setSavingKey('reminders');
    try {
      const res = await fetch('/api/attendance/reminders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify({
          endDate: attendanceDate,
          gymName,
          members: targetMembers,
          startDate: periodStart,
          threshold,
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'WhatsApp reminders could not be prepared.');

      setPreparedReminders(payload.reminders || []);
      onToast({ message: `${payload.reminders?.length || 0} WhatsApp reminder drafts prepared.`, type: 'success' });
      if (payload.reminders?.length === 1 && payload.reminders[0].whatsapp_url) {
        window.open(payload.reminders[0].whatsapp_url, '_blank', 'noopener,noreferrer');
      }
    } catch (error: any) {
      onToast({ message: error.message || 'WhatsApp reminders could not be prepared.', type: 'error' });
    } finally {
      setSavingKey(null);
    }
  };

  const lowAttendanceMembers = data?.low_attendance || [];
  const dailyPercentage = data?.daily_attendance_percentage;
  const countText = (value?: number | null) => (value === null || value === undefined ? '-' : String(value));

  return (
    <motion.div
      key="attendance"
      initial={{ opacity: 0, x: 16 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -16 }}
      className="space-y-6"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-emerald-300/80">Attendance</p>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-white sm:text-3xl">Manual Attendance Tracker</h2>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={loadAttendance}
            disabled={isLoading}
            className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.05] px-3 py-2 text-sm font-semibold text-white/60 transition hover:bg-white/10 hover:text-white disabled:opacity-50"
          >
            <RefreshCw className={cn('h-4 w-4', isLoading && 'animate-spin')} />
            Refresh
          </button>
          <button
            onClick={exportCsv}
            disabled={savingKey === 'export'}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-300 px-3 py-2 text-sm font-semibold text-emerald-950 transition hover:bg-emerald-200 disabled:bg-white/10 disabled:text-white/35"
          >
            <Download className="h-4 w-4" />
            Export CSV
          </button>
        </div>
      </div>

      {data?.configured === false && (
        <GlassPanel className="border-amber-300/20 bg-amber-300/[0.08] p-4">
          <div className="flex gap-3">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-200" />
            <p className="text-sm leading-6 text-amber-50/85">{data.error}</p>
          </div>
        </GlassPanel>
      )}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <MetricTile icon={CalendarCheck} label="Marked Today" value={`${countText(data?.marked_today)} / ${countText(data?.total_members ?? members.length)}`} helper={`${countText(data?.unmarked_today)} unmarked`} />
        <MetricTile icon={UserCheck} label="Today Attendance" value={dailyPercentage === null || dailyPercentage === undefined ? '-' : `${dailyPercentage}%`} helper={`${countText(data?.counts?.present)} present, ${countText(data?.counts?.late)} late`} />
        <MetricTile icon={UserX} label="Absent Today" value={countText(data?.counts?.absent)} helper={`${countText(data?.counts?.excused)} excused`} />
        <MetricTile icon={MessageCircle} label="Low Attendance" value={countText(data?.low_attendance_count)} helper={`Below ${threshold}% in ${windowDays} days`} />
      </div>

      <GlassPanel className="p-4">
        <div className="grid gap-3 lg:grid-cols-[1fr_auto_auto] lg:items-end">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.14em] text-white/45">Date</label>
              <input
                type="date"
                value={attendanceDate}
                onChange={(event) => setAttendanceDate(event.target.value)}
                className="w-full rounded-lg border border-white/10 bg-black/25 px-3 py-2.5 text-sm text-white outline-none transition focus:border-emerald-300/50 focus:ring-4 focus:ring-emerald-300/10"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.14em] text-white/45">Low threshold</label>
              <input
                min="1"
                max="100"
                type="number"
                value={threshold}
                onChange={(event) => setThreshold(clampAttendanceThreshold(event.target.value))}
                className="w-full rounded-lg border border-white/10 bg-black/25 px-3 py-2.5 text-sm text-white outline-none transition focus:border-emerald-300/50 focus:ring-4 focus:ring-emerald-300/10"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.14em] text-white/45">Window days</label>
              <select
                value={windowDays}
                onChange={(event) => setWindowDays(clampAttendanceWindowDays(event.target.value))}
                className="w-full rounded-lg border border-white/10 bg-black/25 px-3 py-2.5 text-sm text-white outline-none transition focus:border-emerald-300/50 focus:ring-4 focus:ring-emerald-300/10"
              >
                {[7, 15, 30, 60, 90].map((days) => (
                  <option key={days} className="bg-[#0c120e]" value={days}>
                    {days} days
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.14em] text-white/45">Search</label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/35" />
                <input
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder="Member or phone"
                  className="w-full rounded-lg border border-white/10 bg-black/25 py-2.5 pl-10 pr-3 text-sm text-white outline-none transition placeholder:text-white/30 focus:border-emerald-300/50 focus:ring-4 focus:ring-emerald-300/10"
                />
              </div>
            </div>
          </div>
          <button
            onClick={saveSettings}
            disabled={savingKey === 'settings'}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/10 px-4 py-2.5 text-sm font-semibold text-white/65 transition hover:bg-white/10 hover:text-white disabled:opacity-50"
          >
            <Settings className="h-4 w-4" />
            Save Settings
          </button>
          <div className="flex gap-2">
            <button onClick={() => bulkMark('present')} disabled={savingKey === 'bulk-present'} className="rounded-lg bg-emerald-300 px-4 py-2.5 text-sm font-semibold text-emerald-950 transition hover:bg-emerald-200 disabled:opacity-50">
              All Present
            </button>
            <button onClick={() => bulkMark('absent')} disabled={savingKey === 'bulk-absent'} className="rounded-lg border border-red-300/20 px-4 py-2.5 text-sm font-semibold text-red-100 transition hover:bg-red-400/10 disabled:opacity-50">
              All Absent
            </button>
          </div>
        </div>
      </GlassPanel>

      <div className="grid gap-6 xl:grid-cols-[1fr_0.86fr]">
        <GlassPanel className="overflow-hidden">
          <div className="flex items-center justify-between gap-4 border-b border-white/10 p-5">
            <div>
              <h3 className="text-lg font-semibold text-white">Daily Marker</h3>
              <p className="mt-1 text-xs text-white/38">{attendanceDate} attendance sheet</p>
            </div>
            <span className="rounded-full border border-white/10 bg-white/[0.06] px-2.5 py-1 text-xs font-semibold text-white/55">
              {visibleMembers.length} shown
            </span>
          </div>

          <div className="hidden overflow-x-auto lg:block">
            <table className="w-full min-w-[980px] text-left">
              <thead>
                <tr className="border-b border-white/10 bg-white/[0.04] text-xs uppercase tracking-[0.16em] text-white/38">
                  <th className="px-5 py-4 font-semibold">Member</th>
                  <th className="px-5 py-4 font-semibold">Today</th>
                  <th className="px-5 py-4 font-semibold">Period</th>
                  <th className="px-5 py-4 text-right font-semibold">Mark</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/8">
                {visibleMembers.map((member) => (
                  <tr key={member.member_record_id} className="transition hover:bg-emerald-300/[0.035]">
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-3">
                        <div className="grid h-10 w-10 place-items-center rounded-lg border border-white/10 bg-white/[0.06] text-sm font-semibold text-emerald-100">
                          {member.member_name.charAt(0)}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-white">{member.member_name}</p>
                          <p className="truncate text-xs text-white/40">{member.phone}{member.member_id ? ` - ${member.member_id}` : ''}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-4">
                      <span className={cn('inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold', statusTone(member.status_for_date))}>
                        {statusLabel(member.status_for_date)}
                      </span>
                    </td>
                    <td className="px-5 py-4">
                      <p className={cn('text-sm font-semibold', member.is_low_attendance ? 'text-amber-100' : 'text-white')}>
                        {member.attendance_percentage === null ? '-' : `${member.attendance_percentage}%`}
                      </p>
                      <p className="text-xs text-white/35">{member.attended_days}/{member.marked_days} marked days</p>
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex justify-end gap-2">
                        {ATTENDANCE_STATUSES.map((status) => {
                          const meta = STATUS_META[status];
                          const Icon = meta.icon;
                          const isActive = member.status_for_date === status;
                          return (
                            <button
                              key={status}
                              onClick={() => markAttendance(member, status)}
                              disabled={savingKey === `${member.member_record_id}-${status}`}
                              title={meta.label}
                              className={cn(
                                'inline-flex h-9 w-9 items-center justify-center rounded-lg border transition disabled:opacity-50',
                                isActive ? meta.tone : 'border-white/10 text-white/45 hover:border-white/20 hover:bg-white/10 hover:text-white',
                              )}
                            >
                              <Icon className="h-4 w-4" />
                            </button>
                          );
                        })}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="grid gap-3 p-3 lg:hidden">
            {visibleMembers.map((member) => (
              <div key={member.member_record_id} className="rounded-lg border border-white/10 bg-black/20 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-white">{member.member_name}</p>
                    <p className="text-xs text-white/40">{member.phone || 'No phone'}</p>
                  </div>
                  <span className={cn('shrink-0 rounded-full border px-2.5 py-1 text-xs font-semibold', statusTone(member.status_for_date))}>
                    {statusLabel(member.status_for_date)}
                  </span>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <p className="text-white/35">Period</p>
                    <p className="mt-1 font-semibold text-white">{member.attendance_percentage === null ? '-' : `${member.attendance_percentage}%`}</p>
                  </div>
                  <div>
                    <p className="text-white/35">Marked</p>
                    <p className="mt-1 font-semibold text-white">{member.attended_days}/{member.marked_days}</p>
                  </div>
                </div>
                <div className="mt-4 grid grid-cols-4 gap-2">
                  {ATTENDANCE_STATUSES.map((status) => {
                    const meta = STATUS_META[status];
                    const Icon = meta.icon;
                    return (
                      <button
                        key={status}
                        onClick={() => markAttendance(member, status)}
                        disabled={savingKey === `${member.member_record_id}-${status}`}
                        className={cn(
                          'grid h-10 place-items-center rounded-lg border transition disabled:opacity-50',
                          member.status_for_date === status ? meta.tone : 'border-white/10 text-white/45',
                        )}
                        title={meta.label}
                      >
                        <Icon className="h-4 w-4" />
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          {!visibleMembers.length && (
            <div className="p-10 text-center text-sm text-white/45">No members match this attendance view.</div>
          )}
        </GlassPanel>

        <div className="space-y-6">
          <GlassPanel className="p-5">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h3 className="text-lg font-semibold text-white">Low Attendance</h3>
                <p className="mt-1 text-xs text-white/38">{periodStart} to {attendanceDate}</p>
              </div>
              <button
                onClick={() => prepareReminders(lowAttendanceMembers)}
                disabled={!lowAttendanceMembers.length || savingKey === 'reminders'}
                className="inline-flex items-center gap-2 rounded-lg bg-[#25D366] px-3 py-2 text-xs font-bold text-[#062f15] transition hover:bg-[#8bf4af] disabled:bg-white/10 disabled:text-white/35"
              >
                <MessageCircle className="h-4 w-4" />
                Prepare All
              </button>
            </div>

            <div className="mt-5 space-y-3">
              {lowAttendanceMembers.slice(0, 8).map((member) => (
                <div key={member.member_record_id} className="rounded-lg border border-amber-300/15 bg-amber-300/[0.07] p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-white">{member.member_name}</p>
                      <p className="mt-1 text-xs text-white/45">{member.attendance_percentage}% attendance - {member.attended_days}/{member.marked_days} marked days</p>
                    </div>
                    <button
                      onClick={() => prepareReminders([member])}
                      disabled={!member.phone || savingKey === 'reminders'}
                      className="shrink-0 rounded-lg border border-white/10 px-3 py-2 text-xs font-semibold text-white/60 transition hover:bg-white/10 hover:text-white disabled:opacity-45"
                    >
                      WhatsApp
                    </button>
                  </div>
                </div>
              ))}
              {!lowAttendanceMembers.length && (
                <div className="rounded-lg border border-dashed border-white/10 p-8 text-center text-sm text-white/45">
                  No low-attendance members in this period.
                </div>
              )}
            </div>
          </GlassPanel>

          {preparedReminders.length > 0 && (
            <GlassPanel className="p-5">
              <h3 className="text-lg font-semibold text-white">Prepared WhatsApp Drafts</h3>
              <div className="mt-4 space-y-3">
                {preparedReminders.map((reminder) => (
                  <div key={reminder.id} className="rounded-lg border border-white/10 bg-black/20 p-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-white">{reminder.member_name}</p>
                        <p className="truncate text-xs text-white/35">{reminder.phone}</p>
                      </div>
                      <a
                        href={reminder.whatsapp_url}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-lg bg-[#25D366] px-3 py-2 text-xs font-bold text-[#062f15] transition hover:bg-[#8bf4af]"
                      >
                        Open
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            </GlassPanel>
          )}
        </div>
      </div>
    </motion.div>
  );
}
