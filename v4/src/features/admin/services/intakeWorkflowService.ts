import { supabase } from '@/shared/lib/supabase';
import type { IntakeSubmission } from '@/features/intake/types';

export const stages = {
  conversation: '대화 시작',
  survey: '설문지 작성',
  consultation_booked: '원격·방문 상담 예약',
  consultation_done: '실제 상담',
  treatment_started: '실제 진료 시작',
} as const;
export const patientStatuses = {
  new: '접수',
  consulting: '상담 중',
  in_treatment: '진료 중',
  completed: '진료 완료',
  dropped: '이탈',
} as const;
export const taskLabels = {
  schedule: '다음 원격진료 잡기',
  overdue: '지난 일정 결과 기록',
  remind: '진료 리마인드',
  confirm: '예약 확인',
  measure: '키·몸무게 수신 확인',
  visit: '오늘 원격진료',
} as const;

export type PatientStage = keyof typeof stages;
export type PatientStatus = keyof typeof patientStatuses;
export type VisitAction = 'schedule' | 'confirm' | 'remind' | 'measure' | 'complete' | 'cancel';
export interface PatientWorkflow {
  submission_id: string;
  stage: PatientStage;
  patient_status: PatientStatus;
  updated_at: string;
}
export interface RemoteVisit {
  id: string;
  submission_id: string;
  scheduled_at: string;
  confirmed: boolean;
  reminder_sent: boolean;
  measurements_received: boolean;
  updated_at: string;
}
export interface IntakeTask {
  submission_id: string;
  kind: keyof typeof taskLabels;
  scheduled_at: string | null;
}
export interface IntakeWorkflowSnapshot {
  workflows: PatientWorkflow[];
  visits: RemoteVisit[];
  tasks: IntakeTask[];
}

export function defaultPatientStatus(sub: IntakeSubmission): PatientStatus {
  return sub.status === 'consultation_approved' || sub.status === 'approved' ? 'consulting' : 'new';
}

export function defaultPatientStage(sub: IntakeSubmission): PatientStage {
  return sub.intake_survey ? 'survey' : 'conversation';
}

export interface ConversationSummary {
  summary: string;
  updated_at: string;
}

const api = (import.meta.env.VITE_AI_SERVER_URL || 'http://localhost:4000').replace(/\/$/, '') + '/api/intake-workflow';

export class IntakeWorkflowError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function intakeStaffAuthorization(): Promise<string> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) throw new IntakeWorkflowError('관리자로 다시 로그인해 주세요.', 401);
  return `Bearer ${session.access_token}`;
}

async function request<T>(path: string, method = 'GET', payload?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(api + path, {
    method, signal,
    headers: {
      Authorization: await intakeStaffAuthorization(),
      ...(payload == null ? {} : { 'Content-Type': 'application/json' }),
    },
    body: payload == null ? undefined : JSON.stringify(payload),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body) throw new IntakeWorkflowError(body?.error || '환자 관리 서버에 연결하지 못했습니다.', response.status);
  return body as T;
}

export const loadIntakeWorkflows = (signal?: AbortSignal) =>
  request<IntakeWorkflowSnapshot>('', 'GET', undefined, signal);

export const addIntakeConversation = (name: string) => request<{ id: string }>('/conversations', 'POST', { name });

export const loadConversationSummary = (id: string, signal?: AbortSignal) =>
  request<{ record: ConversationSummary | null }>(`/${id}/conversation-summary`, 'GET', undefined, signal);

export const saveConversationSummary = (id: string, summary: string, updatedAt: string | null) =>
  request<{ record: ConversationSummary }>(`/${id}/conversation-summary`, 'PUT', { summary, updatedAt });

export const updatePatientWorkflow = (id: string, stage: PatientStage, status: PatientStatus, updatedAt: string | null) =>
  request<{ workflow: PatientWorkflow }>(`/${id}`, 'PUT', { stage, status, updatedAt });

export const updateRemoteVisit = (id: string, action: VisitAction, current?: RemoteVisit, scheduledAt?: string) =>
  request<{ visit: RemoteVisit }>(`/${id}/remote-visit`, 'PUT', {
    action, scheduledAt, visitId: current?.id ?? null, updatedAt: current?.updated_at ?? null,
  });
