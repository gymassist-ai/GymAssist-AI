import { NextResponse } from 'next/server';
import { addDays, clampAttendanceWindowDays, csvEscape, getLocalDateOnly, normalizeDateOnly } from '@/lib/attendance';
import { resolveActiveRequestOwner } from '@/lib/gymMemberTables';
import { supabase } from '@/lib/supabase';

const ATTENDANCE_RECORDS_TABLE = 'gymassist_attendance_records';

function isAttendanceSchemaMissing(error: any) {
  return ['42P01', 'PGRST106', 'PGRST205', 'PGRST202'].includes(error?.code) || String(error?.message || '').includes('schema cache');
}

function attendanceMigrationMessage() {
  return 'Attendance tables are not installed yet. Run supabase/attendance_tracking.sql in Supabase SQL Editor, then retry.';
}

function normalizeRange(searchParams: URLSearchParams) {
  const today = getLocalDateOnly();
  const endDate = normalizeDateOnly(searchParams.get('end') || searchParams.get('date'), today);
  const windowDays = clampAttendanceWindowDays(searchParams.get('windowDays'));
  const startDate = normalizeDateOnly(searchParams.get('start'), addDays(endDate, -(windowDays - 1)));

  if (startDate > endDate) {
    return { error: 'Start date cannot be after end date.' };
  }

  return { endDate, startDate };
}

export async function GET(request: Request) {
  if (!supabase) {
    return NextResponse.json({ error: 'Supabase credentials not configured' }, { status: 500 });
  }

  const resolvedOwner = await resolveActiveRequestOwner(request);
  if (resolvedOwner.error) return resolvedOwner.error;

  try {
    const url = new URL(request.url);
    const range = normalizeRange(url.searchParams);
    if ('error' in range) {
      return NextResponse.json({ error: range.error }, { status: 400 });
    }

    const { data, error } = await supabase
      .from(ATTENDANCE_RECORDS_TABLE)
      .select('attendance_date, member_record_id, member_id, member_name, phone, status, notes, marked_by, marked_at')
      .eq('gym_owner_id', resolvedOwner.owner!.userId)
      .gte('attendance_date', range.startDate)
      .lte('attendance_date', range.endDate)
      .order('attendance_date', { ascending: true })
      .order('member_name', { ascending: true });

    if (error) {
      const message = isAttendanceSchemaMissing(error) ? attendanceMigrationMessage() : error.message;
      return NextResponse.json({ error: message }, { status: 500 });
    }

    const headers = [
      'Date',
      'Member Record ID',
      'Member ID',
      'Member Name',
      'Phone',
      'Status',
      'Notes',
      'Marked By',
      'Marked At',
    ];
    const rows = (data || []).map((record: any) => [
      record.attendance_date,
      record.member_record_id,
      record.member_id || '',
      record.member_name,
      record.phone || '',
      record.status,
      record.notes || '',
      record.marked_by || '',
      record.marked_at || '',
    ]);
    const csv = [headers, ...rows].map((row) => row.map(csvEscape).join(',')).join('\r\n');
    const filename = `gymassist-attendance-${range.startDate}-to-${range.endDate}.csv`;

    return new NextResponse(csv, {
      headers: {
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Content-Type': 'text/csv; charset=utf-8',
      },
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
