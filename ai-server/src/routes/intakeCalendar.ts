import { createClient } from '@supabase/supabase-js';
import { Router, type RequestHandler } from 'express';
import rateLimit from 'express-rate-limit';

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
export const intakeStaffDb = SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY
  ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
  : null;
export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const datePattern = /^[1-9]\d{3}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export const intakeCalendarRouter = Router();

const limitStaffFailures = rateLimit({
  windowMs: 60_000,
  limit: 15,
  skipSuccessfulRequests: true,
  message: { error: '잠시 후 다시 시도해 주세요.' },
});
const requireStaffSession: RequestHandler = async (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (!intakeStaffDb) {
    res.status(503).json({ error: '환자 관리 서버에 연결하지 못했습니다.' });
    return;
  }
  const authorization = req.get('Authorization') ?? '';
  if (!authorization.startsWith('Bearer ') || !authorization.slice(7)) {
    res.status(401).json({ error: '관리자로 다시 로그인해 주세요.' });
    return;
  }
  const { data: { user }, error } = await intakeStaffDb.auth.getUser(authorization.slice(7));
  if (error || !user || !user.email_confirmed_at) {
    res.status(401).json({ error: '관리자로 다시 로그인해 주세요.' });
    return;
  }
  const role = user.app_metadata.clinic_staff_role;
  if (role !== 'admin' && role !== 'doctor') {
    res.status(403).json({ error: '환자 관리 권한이 없는 계정입니다.' });
    return;
  }
  next();
};
export const intakeStaffAccess = [limitStaffFailures, requireStaffSession];
intakeCalendarRouter.use(...intakeStaffAccess);

intakeCalendarRouter.get('/:childId', async (req, res) => {
  const { childId } = req.params;
  const { month } = req.query;
  if (!uuid.test(childId) || typeof month !== 'string' || !datePattern.test(`${month}-01`)) {
    return res.status(400).json({ error: '환자 또는 날짜가 올바르지 않습니다.' });
  }
  const { data, error } = await intakeStaffDb!.from('intake_calendar_notes')
    .select('note_date, note')
    .eq('child_id', childId)
    .gte('note_date', `${month}-01`)
    .lte('note_date', `${month}-${new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate()}`);
  if (error) return res.status(500).json({ error: '달력 메모를 불러오지 못했습니다.' });
  return res.json({ notes: data });
});

intakeCalendarRouter.put('/:childId/:date', async (req, res) => {
  const { childId, date } = req.params;
  const note = typeof req.body?.note === 'string' ? req.body.note.trim() : null;
  const timestamp = Date.parse(date);
  if (!uuid.test(childId) || !datePattern.test(date) || !Number.isFinite(timestamp)
    || new Date(timestamp).toISOString().slice(0, 10) !== date || note === null || note.length > 4000) {
    return res.status(400).json({ error: '날짜와 메모 내용을 확인해 주세요.' });
  }
  const { data: submissions, error: lookupError } = await intakeStaffDb!.from('intake_submissions')
    .select('id').eq('child_id', childId).eq('status', 'approved').limit(1);
  if (lookupError) return res.status(500).json({ error: '진료승인 상태를 확인하지 못했습니다.' });
  if (!submissions.length) return res.status(404).json({ error: '진료승인된 환자만 메모를 저장할 수 있습니다.' });

  const table = intakeStaffDb!.from('intake_calendar_notes');
  const { error } = note
    ? await table.upsert({ child_id: childId, note_date: date, note })
    : await table.delete().eq('child_id', childId).eq('note_date', date);
  if (error) return res.status(500).json({ error: '달력 메모를 저장하지 못했습니다.' });
  return res.json({ note });
});
