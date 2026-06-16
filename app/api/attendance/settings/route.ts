import { NextResponse } from 'next/server';
import { clampAttendanceThreshold, clampAttendanceWindowDays, DEFAULT_ATTENDANCE_THRESHOLD, DEFAULT_ATTENDANCE_WINDOW_DAYS } from '@/lib/attendance';
import { resolveActiveRequestOwner } from '@/lib/gymMemberTables';
import { supabase } from '@/lib/supabase';

const ATTENDANCE_SETTINGS_TABLE = 'gymassist_attendance_settings';

function isAttendanceSchemaMissing(error: any) {
  return ['42P01', 'PGRST106', 'PGRST205', 'PGRST202'].includes(error?.code) || String(error?.message || '').includes('schema cache');
}

function attendanceMigrationMessage() {
  return 'Attendance tables are not installed yet. Run supabase/attendance_tracking.sql in Supabase SQL Editor, then retry.';
}

const DEFAULT_SETTINGS = {
  attendance_window_days: DEFAULT_ATTENDANCE_WINDOW_DAYS,
  low_attendance_threshold: DEFAULT_ATTENDANCE_THRESHOLD,
};

export async function GET(request: Request) {
  if (!supabase) {
    return NextResponse.json({ error: 'Supabase credentials not configured' }, { status: 500 });
  }

  const resolvedOwner = await resolveActiveRequestOwner(request);
  if (resolvedOwner.error) return resolvedOwner.error;

  const { data, error } = await supabase
    .from(ATTENDANCE_SETTINGS_TABLE)
    .select('*')
    .eq('gym_owner_id', resolvedOwner.owner!.userId)
    .maybeSingle();

  if (error) {
    if (isAttendanceSchemaMissing(error)) {
      return NextResponse.json({
        configured: false,
        error: attendanceMigrationMessage(),
        settings: DEFAULT_SETTINGS,
      });
    }

    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({
    configured: true,
    settings: data || DEFAULT_SETTINGS,
  });
}

export async function PUT(request: Request) {
  if (!supabase) {
    return NextResponse.json({ error: 'Supabase credentials not configured' }, { status: 500 });
  }

  const resolvedOwner = await resolveActiveRequestOwner(request);
  if (resolvedOwner.error) return resolvedOwner.error;

  try {
    const body = await request.json();
    const row = {
      attendance_window_days: clampAttendanceWindowDays(body.attendance_window_days ?? body.windowDays),
      gym_owner_id: resolvedOwner.owner!.userId,
      low_attendance_threshold: clampAttendanceThreshold(body.low_attendance_threshold ?? body.threshold),
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await supabase
      .from(ATTENDANCE_SETTINGS_TABLE)
      .upsert([row], { onConflict: 'gym_owner_id' })
      .select('*')
      .single();

    if (error) {
      const message = isAttendanceSchemaMissing(error) ? attendanceMigrationMessage() : error.message;
      return NextResponse.json({ error: message }, { status: 500 });
    }

    return NextResponse.json({ settings: data });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
