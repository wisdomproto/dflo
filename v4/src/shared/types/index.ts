// ================================================
// 공통 타입 정의 - 187 성장케어 v4
// ================================================

export type Gender = 'male' | 'female';
export type UserRole = 'parent' | 'doctor' | 'admin';
export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack';
export type SleepQuality = 'good' | 'normal' | 'bad';
export type Mood = 'happy' | 'normal' | 'sad' | 'tired' | 'sick';

// ================================================
// Database Models
// ================================================

export interface User {
  id: string;
  auth_id?: string;
  email: string;
  name: string;
  phone?: string;
  role: UserRole;
  /** legacy plaintext password (users 테이블 컬럼). admin 로그인 시 select('*')로 적재 — 서버 재검증용. */
  password?: string;
  memo?: string;
  created_at: string;
  updated_at: string;
  last_login_at?: string;
  is_active: boolean;
}

export interface Child {
  id: string;
  parent_id: string;
  name: string;
  name_en?: string;
  gender: Gender;
  birth_date: string;
  birth_week?: number;
  birth_weight?: number;
  birth_notes?: string;
  father_height?: number;
  mother_height?: number;
  desired_height?: number;
  chart_number: string;
  password?: string;
  grade?: string;
  class_height_rank?: string;
  /** 성장곡선 표준 선택 전용 (한국/중국 LMS). 일반 국적은 `country` 사용. */
  nationality?: 'KR' | 'CN';
  /** 환자 국적(범용) — 분류·필터·통계용. ISO 3166-1 alpha-2 코드 또는 'OTHER'. migration 017. */
  country?: string;
  intake_survey?: IntakeSurvey | null;
  is_patient?: boolean;
  /** 환자관리 즐겨찾기(별표). DB children.is_favorite (migration 063). */
  is_favorite?: boolean;
  /** 의사가 수동으로 토글하는 환자 단계.
   *  - 'consultation' (기본) — 상담만 한 환자, 치료 시작 유도 대상
   *  - 'treatment'           — 실제 진료 중인 환자
   *  - 'completed'           — 치료 완료 (환자앱에선 treatment 와 동일 취급)
   */
  treatment_status?: 'consultation' | 'treatment' | 'completed';
  created_at: string;
  updated_at: string;
  is_active: boolean;
}

// ================================================
// Initial Intake Survey (admin 기본 정보 탭)
// ================================================
export interface GrowthHistoryEntry {
  age: number;           // 8..16
  height: number | null; // cm; null = unknown
}

export type ShortStatureCause =
  | 'parents_short'
  | 'parents_height_gap'
  | 'picky_eating'
  | 'parents_early_stop'
  | 'insufficient_sleep'
  | 'chronic_illness';

export type TannerStage = 1 | 2 | 3 | 4 | 5;

export interface IntakeSurvey {
  /** Q4: 과거 성장 기록 (8~16세 9항목) */
  growth_history: GrowthHistoryEntry[];
  /** Q4 체크박스 */
  growth_flags: {
    rapid_growth: boolean;
    slowed: boolean;
    puberty_concern: boolean;
  };
  /** Q9 과거 성장 클리닉 상담 여부 */
  past_clinic_consult: boolean | null;
  /** Q10 양측 부모 관심 여부 */
  parents_interested: boolean | null;
  /** Q12 체육 특기생 여부 */
  sports_athlete: boolean | null;
  /** Q12 종목 */
  sports_event: string;
  /** Q13 아이 본인 관심 여부 */
  child_interested: boolean | null;
  /** Q14 과거/지속 치료중 질환 */
  chronic_conditions: string;
  /** Q15 사춘기(Tanner) 단계 1~5 */
  tanner_stage: TannerStage | null;
  /** Q16 키가 작은 원인 (다중 선택) */
  short_stature_causes: ShortStatureCause[];
  /** Q16 기타 원인 자유 서술 */
  short_stature_other: string;
  /** 유입 경로 */
  acquisition_channel: string | null;
  /** 검색해서 온 경우 실제로 친 검색어. GSC 가 검색어의 90%+ 를 가려 이게 유일한 원본이다. */
  acquisition_keyword?: string | null;
  /** 성장 기준 국가(ISO) — 부모가 고른 나라 그대로 */
  growth_ref_country?: string | null;
  mother_growth_ref_country?: string | null;
  father_growth_ref_country?: string | null;
  /** 위 나라가 뜻하는 성장 표준. 접수 시점 매핑을 굳혀 둔다(규칙이 바뀌어도 소급 왜곡 없음) */
  growth_standard?: 'KR' | 'TH' | 'CN' | 'US' | 'ID' | 'WHO' | null;
  /** 출생: 임신 주수 (주) */
  gestational_weeks?: string;
  /** 출생: 몸무게 (kg) */
  birth_weight?: string;
  /** 출생: 특이사항 */
  birth_note?: string;
  /** 최근 1년간 자란 키 (cm) */
  yearly_growth?: string;
  /** 생활: 취침 시간 (HH:mm) */
  sleep_time?: string;
  /** 생활: 기상 시간 (HH:mm) */
  wake_time?: string;
  /** 생활: 운동 빈도 — none | week1_2 | week3_4 | daily */
  exercise_frequency?: string;
  /** 생활: 우유/유제품 섭취 — none | sometimes | daily1 | daily2plus */
  milk_daily?: string;
  /** 생활: 식사 규칙성 — irregular | mostly_regular | very_regular */
  meal_regularity?: string;
  /** 사춘기(남): 변성기 — none | started | done */
  voice_change?: string;
  /** 사춘기(남): 수염/체모 — none | fuzz | clear */
  facial_hair?: string;
  /** 사춘기(여): 초경 — none | recent6m | over1y */
  menarche?: string;
  /** 사춘기(여): 유방 발달 — none | budding | clear */
  breast_development?: string;
  /** 현재 복용 중인 약/영양제 */
  current_medications?: string;
  /** 추가 메모 */
  additional_notes?: string;
  /** ISO timestamp, 마지막 저장 시각 */
  updated_at: string;
  /** 스캔 초진기록지(손글씨)에서 추출 → 후보 매칭으로 연결된 미검증 데이터 */
  scanned_intake?: ScannedIntake;
}

/** 스캔 초진기록지에서 OCR 추출해 후보 환자에 연결한 미검증 데이터(검증 전 참고용) */
export interface ScannedIntake {
  scanned: boolean;
  match_type: string;
  source: string[];
  page_refs: string[];
  name_read: string | null;
  birth_read: string | null;
  fields: Record<string, unknown>;
  low_confidence: string[];
  needs_review: string[];
  verified: boolean;
  linked_at: string;
}

export type LabTestType = 'allergy' | 'organic_acid' | 'blood' | 'attachment';

export interface Visit {
  id: string;
  child_id: string;
  visit_date: string;
  doctor_id?: string;
  chief_complaint?: string;
  plan?: string;
  /** Nullable so the "clear memo" path can write explicit null. */
  notes?: string | null;
  is_intake?: boolean;
  created_at: string;
  updated_at: string;
}

export interface HospitalMeasurement {
  id: string;
  visit_id: string;
  child_id: string;
  measured_date: string;
  height: number;
  weight?: number;
  actual_age?: number;
  bone_age?: number;
  pah?: number;
  height_percentile?: number;
  weight_percentile?: number;
  bmi?: number;
  notes?: string;
  doctor_notes?: string;
  created_by?: string;
  created_at: string;
  updated_at: string;
}

/** 자유선 한 획. 좌표는 컨테이너 기준 0~1 정규화(화면 크기 무관 복원). */
export interface XrayStroke {
  color: string;
  size: number;
  points: { x: number; y: number }[];
}

/** X-ray 뷰어(줌/패닝/그리기) 저장 상태. offset·stroke 좌표는 0~1 정규화. */
export interface XrayViewState {
  zoom: number;
  offset: { x: number; y: number };
  normalStrokes: XrayStroke[]; // 기본 뷰 마킹
  zoomedStrokes: XrayStroke[]; // 확대 뷰 마킹
}

export interface XrayReading {
  id: string;
  visit_id: string;
  child_id: string;
  xray_date: string;
  image_path?: string;
  bone_age_result?: number;
  atlas_match_younger?: string;
  atlas_match_older?: string;
  doctor_memo?: string;
  view_state?: XrayViewState | null;
  created_at: string;
  updated_at: string;
}

export interface LabTestAttachment {
  url: string;
  name: string;
  mime: string;
}

export interface AllergyLabResult {
  danger: string[];
  caution: string[];
}

export interface LabTest {
  id: string;
  visit_id: string;
  child_id: string;
  test_type: LabTestType;
  collected_date?: string;
  result_date?: string;
  result_data: AllergyLabResult | Record<string, unknown>;
  attachments: LabTestAttachment[];
  doctor_memo?: string;
  created_at: string;
  updated_at: string;
}

export interface Medication {
  id: string;
  code: string;
  name: string;
  default_dose?: string;
  unit?: string;
  notes?: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface Prescription {
  id: string;
  visit_id: string;
  child_id: string;
  medication_id: string;
  dose?: string;
  frequency?: string;
  duration_days?: number;
  notes?: string;
  created_at: string;
  updated_at: string;
}

/** @deprecated Use HospitalMeasurement. Alias kept for backwards compatibility during migration. */
export type Measurement = HospitalMeasurement;

export interface DailyRoutine {
  id: string;
  child_id: string;
  routine_date: string;
  daily_height?: number;
  daily_weight?: number;
  sleep_time?: string;
  wake_time?: string;
  sleep_quality?: SleepQuality;
  sleep_notes?: string;
  water_intake_ml?: number;
  basic_supplements?: string[];
  extra_supplements?: string[];
  growth_injection: boolean;
  injection_time?: string;
  injection_notes?: string;
  daily_notes?: string;
  mood?: Mood;
  created_at: string;
  updated_at: string;
}

export type TreatmentStatus = 'consultation' | 'treatment';

export interface Meal {
  id: string;
  daily_routine_id: string;
  meal_type: MealType;
  meal_time?: string;
  description?: string;
  is_healthy?: boolean;
  portion_size?: string;
  created_at: string;
  updated_at: string;
}

export interface MealPhoto {
  id: string;
  meal_id: string;
  photo_url: string;
  file_name?: string;
  file_size?: number;
  uploaded_at: string;
}

export interface MealAnalysis {
  id: string;
  meal_id: string;
  menu_name: string;
  ingredients: string[];
  calories: number;
  carbs: number;
  protein: number;
  fat: number;
  growth_score: number;
  advice: string;
  created_at: string;
}

export interface Exercise {
  id: string;
  category: string;
  name: string;
  description?: string;
  youtube_url?: string;
  thumbnail_url?: string;
  duration_minutes?: number;
  difficulty?: string;
  target_age_min?: number;
  target_age_max?: number;
  order_index: number;
  is_active: boolean;
}

export interface ExerciseLog {
  id: string;
  daily_routine_id: string;
  exercise_name: string;
  duration_minutes?: number;
  completed: boolean;
  created_at: string;
}

export interface Recipe {
  id: string;
  recipe_number: string;
  title: string;
  image_url: string;
  key_benefits: string;
  main_nutrients?: string[];
  ingredients?: string[];
  steps?: string[];
  tips?: Record<string, unknown>[];
  growth_info?: Record<string, unknown>;
  cooking_time_minutes?: number;
  difficulty?: string;
  order_index: number;
  is_featured?: boolean;
  is_published: boolean;
  created_by?: string;
  created_at?: string;
  updated_at?: string;
}

export interface GrowthCase {
  id: string;
  patient_name: string;
  gender: Gender;
  birth_date?: string;
  father_height?: number;
  mother_height?: number;
  target_height?: number;
  special_notes?: string;
  treatment_memo?: string;
  image_url?: string;
  measurements?: CaseMeasurement[];
  order_index: number;
  is_featured?: boolean;
  is_published?: boolean;
}

export interface CaseMeasurement {
  date: string;
  age: number;
  height: number;
  weight?: number;
  bone_age?: number;
  pah?: number;
  notes?: string;
}

export interface GrowthGuide {
  id: string;
  title: string;
  subtitle?: string;
  icon?: string;
  category?: string;
  image_url?: string;
  content: string;
  banner_color?: string;
  order_index: number;
  is_featured?: boolean;
  is_published: boolean;
  created_by?: string;
  created_at?: string;
  updated_at?: string;
}

// ================================================
// Growth Standard Types
// ================================================

export interface PercentileData {
  age: number;
  p3: number;
  p5: number;
  p10: number;
  p25: number;
  p50: number;
  p75: number;
  p90: number;
  p95: number;
  p97: number;
}

export interface GrowthStandardData {
  male: {
    height: PercentileData[];
    weight: PercentileData[];
  };
  female: {
    height: PercentileData[];
    weight: PercentileData[];
  };
}

// ================================================
// UI Types
// ================================================

export interface Toast {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  message: string;
}

export interface ChildWithMeasurements extends Child {
  measurements: Measurement[];
  latestMeasurement?: Measurement;
}

export type { IntakeSubmission, UploadMeta, IntakeLang } from '@/features/intake/types';
