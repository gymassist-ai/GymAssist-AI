import { NextResponse } from 'next/server';
import {
  buildLowAttendanceReminderMessage,
  buildWhatsAppUrl,
  clampAttendanceThreshold,
  normalizeDateOnly,
} from '@/lib/attendance';
import { resolveActiveRequestOwner } from '@/lib/gymMemberTables';
import { supabase } from '@/lib/supabase';

const ATTENDANCE_REMINDERS_TABLE = 'gymassist_attendance_reminders';

function isAttendanceSchemaMissing(error: any) {
  return ['42P01', 'PGRST106', 'PGRST205', 'PGRST202'].includes(error?.code) || String(error?.message || '').includes('schema cache');
}

function attendanceMigrationMessage() {
  return 'Attendance tables are not installed yet. Run supabase/attendance_tracking.sql in Supabase SQL Editor, then retry.';
}

function toReminderMember(value: any) {
  const memberRecordId = String(value?.member_record_id || value?.id || value?.member_name || '').trim();
  const memberName = String(value?.member_name || memberRecordId).trim();
  const phone = String(value?.phone || '').trim();
  const attendancePercentage = Math.max(0, Math.min(100, Math.round(Number(value?.attendance_percentage ?? value?.attendancePercentage ?? 0))));

  if (!memberRecordId || !memberName || !phone) return null;

  return {
    attendancePercentage,
    memberId: value?.member_id || null,
    memberName,
    memberRecordId,
    phone,
  };
}

export async function POST(request: Request) {
  if (!supabase) {
    return NextResponse.json({ error: 'Supabase credentials not configured' }, { status: 500 });
  }

  const resolvedOwner = await resolveActiveRequestOwner(request);
  if (resolvedOwner.error) return resolvedOwner.error;

  try {
    const body = await request.json();
    const members = (Array.isArray(body.members) ? body.members : [body.member || body])
      .map(toReminderMember)
      .filter(Boolean)
      .slice(0, 100);
    const periodStart = normalizeDateOnly(body.period_start || body.startDate);
    const periodEnd = normalizeDateOnly(body.period_end || body.endDate);
    const threshold = clampAttendanceThreshold(body.threshold_percentage ?? body.threshold);
    const gymName = String(body.gymName || body.gym_name || '').trim();

    if (!members.length) {
      return NextResponse.json({ error: 'Select at least one member with a phone number.' }, { status: 400 });
    }

    const reminders = members.map((member: NonNullable<ReturnType<typeof toReminderMember>>) => {
      const message = buildLowAttendanceReminderMessage({
        attendancePercentage: member.attendancePercentage,
        gymName,
        memberName: member.memberName,
        periodEnd,
        periodStart,
      });

      return {
        attendance_percentage: member.attendancePercentage,
        channel: 'whatsapp',
        gym_owner_id: resolvedOwner.owner!.userId,
        member_id: member.memberId,
        member_name: member.memberName,
        member_record_id: member.memberRecordId,
        message,
        period_end: periodEnd,
        period_start: periodStart,
        phone: member.phone,
        status: 'prepared',
        threshold_percentage: threshold,
      };
    });

    const { data, error } = await supabase.from(ATTENDANCE_REMINDERS_TABLE).insert(reminders).select('*');

    if (error) {
      const message = isAttendanceSchemaMissing(error) ? attendanceMigrationMessage() : error.message;
      return NextResponse.json({ error: message }, { status: 500 });
    }

    return NextResponse.json({
      reminders: (data || []).map((reminder: any) => ({
        ...reminder,
        whatsapp_url: buildWhatsAppUrl(reminder.phone, reminder.message),
      })),
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
