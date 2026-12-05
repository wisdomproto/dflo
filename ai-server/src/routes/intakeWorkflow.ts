import { Router, type Response } from 'express';
import { intakeStaffAccess, intakeStaffDb, uuid } from './intakeCalendar.js';

const stages = ['conversation', 'survey', 'consultation_booked', 'consultation_done', 'treatment_started'];
const statuses = ['new', 'consulting', 'in_treatment', 'completed', 'dropped'];
const actions = ['schedule', 'confirm', 'remind', 'measure', 'complete', 'cancel'];
const validTimestamp = (value: unknown) => typeof value === 'string'
  && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/.test(value) && Number.isFinite(Date.parse(value));
const optionalTimestamp = (value: unknown) => value === null || validTimestamp(value);

export const intakeWorkflowRouter = Router();
intakeWorkflowRouter.use(...intakeStaffAccess);

function failed(res: Response, error: { code?: string }, invalid: string) {
  if (error.code === '40001') return res.status(409).json({ error: '다른 작업에서 내용이 변경됐습니다. 목록을 새로고침해 주세요.' });
  if (error.code === 'P0002') return res.status(404).json({ error: '접수 기록을 찾을 수 없습니다.' });
  if (error.code === '22023' || error.code === '23514') return res.status(400).json({ error: invalid });
  console.error('[intake workflow] database operation failed', error.code);
  return res.status(500).json({ error: '환자 관리 작업을 완료하지 못했습니다.' });
}

intakeWorkflowRouter.get('/', async (_req, res) => {
  const db = intakeStaffDb!;
  const [workflow, visits, tasks] = await Promise.all([
    db.from('intake_patient_workflows').select('*').order('submission_id'),
    db.from('intake_remote_visits').select('*').eq('status', 'scheduled').order('scheduled_at'),
    db.rpc('intake_workflow_tasks'),
  ]);
  const error = workflow.error || visits.error || tasks.error;
  if (error) return failed(res, error, '');
  return res.json({ workflows: workflow.data, visits: visits.data, tasks: tasks.data });
});

intakeWorkflowRouter.post('/conversations', async (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  if (!name || name.length > 100) return res.status(400).json({ error: '환자 또는 보호자 이름을 입력하세요.' });
  const { data, error } = await intakeStaffDb!.rpc('create_intake_conversation', { patient_name: name });
  if (error) return failed(res, error, '이름을 확인하세요.');
  return res.status(201).json({ id: data });
});

intakeWorkflowRouter.put('/:id', async (req, res) => {
  const { id } = req.params;
  const { stage, status, updatedAt } = req.body ?? {};
  if (!uuid.test(id) || !stages.includes(stage) || !statuses.includes(status) || !optionalTimestamp(updatedAt)) {
    return res.status(400).json({ error: '환자 단계와 상태를 확인하세요.' });
  }
  const { data, error } = await intakeStaffDb!.rpc('save_intake_workflow', {
    target_id: id, new_stage: stage, new_status: status, expected_updated_at: updatedAt,
  });
  if (error) return failed(res, error, '진료 시작은 환자 등록 후에 기록할 수 있습니다. 단계와 상태를 확인하세요.');
  return res.json({ workflow: data });
});

intakeWorkflowRouter.put('/:id/remote-visit', async (req, res) => {
  const { id } = req.params;
  const { action, scheduledAt = null, visitId, updatedAt } = req.body ?? {};
  if (!uuid.test(id) || !actions.includes(action) || (visitId !== null && (typeof visitId !== 'string' || !uuid.test(visitId)))
    || !optionalTimestamp(updatedAt) || (action === 'schedule' && !validTimestamp(scheduledAt))) {
    return res.status(400).json({ error: '원격진료 일정과 작업을 확인하세요.' });
  }
  const { data, error } = await intakeStaffDb!.rpc('save_intake_remote_visit', {
    target_id: id, action, new_time: scheduledAt, expected_visit_id: visitId, expected_updated_at: updatedAt,
  });
  if (error) return failed(res, error, '진료 중인 환자의 미래 일정을 선택하세요. 진료 완료는 예약 시각 이후에 기록할 수 있습니다.');
  return res.json({ visit: data });
});
