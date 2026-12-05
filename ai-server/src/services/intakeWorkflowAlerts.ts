import cron from 'node-cron';
import { intakeStaffDb } from '../routes/intakeCalendar.js';
import { sendTelegram, telegramRecipients } from './notify.js';

const taskLabels: Record<string, string> = {
  schedule: '다음 원격진료 미예약',
  overdue: '예약일 경과 · 완료 처리 필요',
  remind: '3일 이내 진료 리마인드',
  confirm: '내일까지 예정 · 예약 확인 필요',
  measure: '오늘 키·몸무게 수신 확인',
};
const dateFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', dateStyle: 'short' });
const hourFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', hourCycle: 'h23' });

async function sendIntakeDigest(): Promise<void> {
  const db = intakeStaffDb;
  if (!db) return;
  const now = new Date();
  const hour = Number(hourFormat.format(now));
  if (hour < 9 || hour >= 20) return;
  const recipients = telegramRecipients();
  if (!recipients.length || !process.env.TELEGRAM_BOT_TOKEN) return;

  const date = dateFormat.format(now);
  const { data, error } = await db.rpc('intake_workflow_tasks');
  if (error) {
    console.warn('[intake alerts] task lookup failed', error.code);
    return;
  }
  const counts = new Map<string, number>();
  for (const { kind } of data as { kind: string }[]) {
    if (Object.hasOwn(taskLabels, kind)) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  if (!counts.size) return;
  const message = [
    `187 원격진료 오늘 할 일 · ${date}`,
    ...Object.entries(taskLabels).flatMap(([kind, label]) => counts.has(kind) ? [`• ${label} ${counts.get(kind)}건`] : []),
    'https://www.dr187growup.com/admin/intake#today',
  ].join('\n');

  for (const recipient of recipients) {
    const claim = await db.rpc('claim_intake_alert', { target_date: date, target_recipient: recipient });
    if (claim.error) {
      console.warn('[intake alerts] claim failed', claim.error.code);
      continue;
    }
    if (!claim.data) continue;
    try {
      await sendTelegram(message, recipient);
    } catch {
      console.warn('[intake alerts] delivery failed; will retry');
      await db.from('intake_workflow_alerts').update({ claimed_at: null })
        .eq('alert_date', date).eq('recipient', recipient).is('sent_at', null);
      continue;
    }
    const { error: markError } = await db.from('intake_workflow_alerts').update({ sent_at: new Date().toISOString() })
      .eq('alert_date', date).eq('recipient', recipient).is('sent_at', null);
    if (markError) console.warn('[intake alerts] could not record delivery', markError.code);
  }
}

export function startIntakeWorkflowAlerts(): void {
  if (process.env.NODE_ENV !== 'production' || process.env.SCHEDULER_ENABLED === 'false' || !intakeStaffDb) return;
  cron.schedule('*/5 * * * *', () => sendIntakeDigest().catch(() => {
    console.warn('[intake alerts] scheduled task failed');
  }), { noOverlap: true });
}
