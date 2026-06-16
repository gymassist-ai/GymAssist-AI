import { NextResponse } from 'next/server';
import {
  addDays,
  clampAttendanceThreshold,
  daysBetweenInclusive,
  getLocalDateOnly,
  normalizeAttendanceStatus,
  normalizeDateOnly,
  type AttendanceStatus,
} from '@/lib/attendance';
import { supabase } from '@/lib/supabase';
import { resolveActiveRequestOwner, resolveGymMemberTable } from '@/lib/gymMemberTables';

const ATTENDANCE_RECORDS_TABLE = 'gymassist_attendance_records';
const ATTENDANCE_SESSIONS_TABLE = 'gymassist_attendance_sessions';

type AttendanceRecord = {
  id?: string;
  member_record_id: string;
  member_id?: string | null;
  member_name: string;
  phone?: string | null;
  attendance_date: string;
  status: AttendanceStatus;
  notes?: string | null;
};

function isAttendanceSchemaMissing(error: any) {
  return ['42P01', 'PGRST106', 'PGRST205', 'PGRST202'].includes(error?.code) || String(error?.message || '').includes('schema cache');
}

function attendanceMigrationMessage() {
  return 'Attendance tables are not installed yet. Run supabase/attendance_tracking.sql in Supabase SQL Editor, then retry.';
}

function mapMemberRow(row: any, ownerId: string) {
  const name = String(row.name || row.member_name || '').trim();

  return {
    id: name,
    gym_owner_id: ownerId,
    member_id: row.member_id || null,
    member_name: name,
    phone: row.phone || '',
    membership_plan: row['plan type'] || row.membership_plan || '',
    membership_start: row['start date'] || row.membership_start || '',
    membership_end: row['end date'] || row.membership_end || '',
    status: row.status || '',
  };
}

function toRecordDate(value: unknown) {
  return normalizeDateOnly(value, getLocalDateOnly());
}

function normalizeRange(searchParams: URLSearchParams) {
  const date = toRecordDate(searchParams.get('date'));
  const endDate = normalizeDateOnly(searchParams.get('end'), date);
  const windowDays = Math.max(1, Number(searchParams.get('windowDays') || 1));
  const startFallback = addDays(endDate, -(windowDays - 1));
  const startDate = normalizeDateOnly(searchParams.get('start'), startFallback);

  if (startDate > endDate) {
    return { error: 'Start date cannot be after end date.' };
  }

  return { date, endDate, startDate };
}

async function getOwnerAndMemberTable(request: Request) {
  if (!supabase) {
    return { error: NextResponse.json({ error: 'Supabase credentials not configured' }, { status: 500 }) };
  }

  const resolvedOwner = await resolveActiveRequestOwner(request);
  if (resolvedOwner.error) return { error: resolvedOwner.error };

  try {
    const memberTable = await resolveGymMemberTable(resolvedOwner.owner!.userId);
    return { memberTable, owner: resolvedOwner.owner };
  } catch (err: any) {
    return { error: NextResponse.json({ error: err.message }, { status: 500 }) };
  }
}

async function loadMembers(memberTable: string, ownerId: string) {
  const { data, error } = await supabase!.from(memberTable).select('*');
  if (error) throw new Error(error.message);
  return (data || []).map((row) => mapMemberRow(row, ownerId)).filter((member) => member.member_name);
}

function buildAttendanceSummary({
  date,
  endDate,
  members,
  records,
  startDate,
  threshold,
}: {
  date: string;
  endDate: string;
  members: ReturnType<typeof mapMemberRow>[];
  records: AttendanceRecord[];
  startDate: string;
  threshold: number;
}) {
  const recordsByMember = new Map<string, AttendanceRecord[]>();
  const recordForSelectedDate = new Map<string, AttendanceRecord>();

  for (const record of records) {
    const list = recordsByMember.get(record.member_record_id) || [];
    list.push(record);
    recordsByMember.set(record.member_record_id, list);

    if (record.attendance_date === date) {
      recordForSelectedDate.set(record.member_record_id, record);
    }
  }

  const memberSummaries = members.map((member) => {
    const memberRecordId = member.id || member.member_name;
    const memberRecords = recordsByMember.get(memberRecordId) || [];
    const presentCount = memberRecords.filter((record) => record.status === 'present').length;
    const lateCount = memberRecords.filter((record) => record.status === 'late').length;
    const absentCount = memberRecords.filter((record) => record.status === 'absent').length;
    const excusedCount = memberRecords.filter((record) => record.status === 'excused').length;
    const markedDays = presentCount + lateCount + absentCount + excusedCount;
    const attendedDays = presentCount + lateCount;
    const attendancePercentage = markedDays > 0 ? Math.round((attendedDays / markedDays) * 100) : null;
    const selectedDateRecord = recordForSelectedDate.get(memberRecordId);

    return {
      ...member,
      member_record_id: memberRecordId,
      record_id: selectedDateRecord?.id || null,
      status_for_date: selectedDateRecord?.status || 'unmarked',
      notes: selectedDateRecord?.notes || '',
      present_count: presentCount,
      late_count: lateCount,
      absent_count: absentCount,
      excused_count: excusedCount,
      marked_days: markedDays,
      attended_days: attendedDays,
      attendance_percentage: attendancePercentage,
      is_low_attendance: attendancePercentage !== null && attendancePercentage < threshold,
    };
  });

  const selectedDateCounts = memberSummaries.reduce(
    (acc, member) => {
      const status = member.status_for_date;
      if (status === 'present') acc.present += 1;
      else if (status === 'absent') acc.absent += 1;
      else if (status === 'late') acc.late += 1;
      else if (status === 'excused') acc.excused += 1;
      else acc.unmarked += 1;
      return acc;
    },
    { absent: 0, excused: 0, late: 0, present: 0, unmarked: 0 },
  );
  const markedToday = members.length - selectedDateCounts.unmarked;
  const attendedToday = selectedDateCounts.present + selectedDateCounts.late;

  return {
    date,
    end_date: endDate,
    start_date: startDate,
    total_days: daysBetweenInclusive(startDate, endDate),
    total_members: members.length,
    marked_today: markedToday,
    unmarked_today: selectedDateCounts.unmarked,
    daily_attendance_percentage: markedToday > 0 ? Math.round((attendedToday / markedToday) * 100) : null,
    counts: selectedDateCounts,
    low_attendance_count: memberSummaries.filter((member) => member.is_low_attendance).length,
    threshold,
    member_summaries: memberSummaries,
    low_attendance: memberSummaries
      .filter((member) => member.is_low_attendance)
      .sort((a, b) => Number(a.attendance_percentage || 0) - Number(b.attendance_percentage || 0)),
  };
}

function normalizeAttendanceEntry(entry: any, date: string, ownerId: string) {
  const status = normalizeAttendanceStatus(entry.status);
  const memberRecordId = String(entry.member_record_id || entry.id || entry.member_name || entry.member_id || '').trim();
  const memberName = String(entry.member_name || entry.name || memberRecordId).trim();

  if (!memberRecordId || !memberName || !status) return null;

  return {
    gym_owner_id: ownerId,
    member_record_id: memberRecordId,
    member_id: entry.member_id || null,
    member_name: memberName,
    phone: entry.phone || null,
    attendance_date: date,
    status,
    notes: entry.notes || null,
    marked_by: ownerId,
    marked_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

type AttendanceUpsertRow = NonNullable<ReturnType<typeof normalizeAttendanceEntry>>;

export async function GET(request: Request) {
  const resolved = await getOwnerAndMemberTable(request);
  if (resolved.error) return resolved.error;

  try {
    const url = new URL(request.url);
    const range = normalizeRange(url.searchParams);
    if ('error' in range) {
      return NextResponse.json({ error: range.error }, { status: 400 });
    }

    const threshold = clampAttendanceThreshold(url.searchParams.get('threshold'));
    const members = await loadMembers(resolved.memberTable!, resolved.owner!.userId);
    const { data, error } = await supabase!
      .from(ATTENDANCE_RECORDS_TABLE)
      .select('*')
      .eq('gym_owner_id', resolved.owner!.userId)
      .gte('attendance_date', range.startDate)
      .lte('attendance_date', range.endDate)
      .order('attendance_date', { ascending: false })
      .order('member_name', { ascending: true });

    if (error) {
      if (isAttendanceSchemaMissing(error)) {
        return NextResponse.json({
          configured: false,
          error: attendanceMigrationMessage(),
          ...buildAttendanceSummary({
            date: range.date,
            endDate: range.endDate,
            members,
            records: [],
            startDate: range.startDate,
            threshold,
          }),
        });
      }

      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({
      configured: true,
      records: data || [],
      ...buildAttendanceSummary({
        date: range.date,
        endDate: range.endDate,
        members,
        records: (data || []) as AttendanceRecord[],
        startDate: range.startDate,
        threshold,
      }),
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const resolved = await getOwnerAndMemberTable(request);
  if (resolved.error) return resolved.error;

  try {
    const body = await request.json();
    const attendanceDate = toRecordDate(body.attendance_date || body.date);
    const rawEntries: any[] = Array.isArray(body.records) ? body.records : [body];

    if (!rawEntries.length || rawEntries.length > 1000) {
      return NextResponse.json({ error: 'Attendance request must include 1 to 1000 records.' }, { status: 400 });
    }

    const rows = rawEntries
      .map((entry: any) => normalizeAttendanceEntry(entry, attendanceDate, resolved.owner!.userId))
      .filter(Boolean) as Array<ReturnType<typeof normalizeAttendanceEntry>>;

    if (rows.length !== rawEntries.length) {
      return NextResponse.json({ error: 'Each attendance record needs a member, date, and valid status.' }, { status: 400 });
    }

    const { data: session, error: sessionError } = await supabase!
      .from(ATTENDANCE_SESSIONS_TABLE)
      .upsert(
        [
          {
            attendance_date: attendanceDate,
            created_by: resolved.owner!.userId,
            gym_owner_id: resolved.owner!.userId,
            updated_at: new Date().toISOString(),
          },
        ],
        { onConflict: 'gym_owner_id,attendance_date' },
      )
      .select('id')
      .single();

    if (sessionError) {
      const message = isAttendanceSchemaMissing(sessionError) ? attendanceMigrationMessage() : sessionError.message;
      return NextResponse.json({ error: message }, { status: 500 });
    }

    const { data, error } = await supabase!
      .from(ATTENDANCE_RECORDS_TABLE)
      .upsert(
        (rows as AttendanceUpsertRow[]).map((row) => ({ ...row, session_id: session.id })),
        { onConflict: 'gym_owner_id,member_record_id,attendance_date' },
      )
      .select('*');

    if (error) {
      const message = isAttendanceSchemaMissing(error) ? attendanceMigrationMessage() : error.message;
      return NextResponse.json({ error: message }, { status: 500 });
    }

    return NextResponse.json({ records: data || [] });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
