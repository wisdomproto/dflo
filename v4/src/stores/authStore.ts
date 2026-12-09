import { create } from 'zustand';
import type { Child, User } from '@/shared/types';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '@/shared/lib/supabase';
import { logger } from '@/shared/lib/logger';

// ================================================
// Auth Store - 187 성장케어 v4
//
// 두 가지 로그인 모드
// - signInPatient(chartNumber, password)
//     children 테이블의 chart_number + password 매칭.
//     로그인 후 그 자녀(selectedChildId)만 활성화된다.
// - signInAdmin(email, password)
//     환자 관리 기능은 Supabase Auth로 인증된 직원 계정을 사용한다.
//
// 두 모드 모두 user(부모/관리자) 객체를 동일한 user state 에 저장한다.
// 환자 모드에서는 selectedChildId 가 함께 저장된다.
// ================================================

interface AuthState {
  user: User | null;
  session: Session | null;
  selectedChildId: string | null;
  isLoading: boolean;
  isInitialized: boolean;
}

interface AuthActions {
  initialize: () => Promise<void>;
  signInPatient: (chartNumber: string, password: string) => Promise<Child>;
  signInAdmin: (email: string, password: string, requireStaffSession?: boolean) => Promise<void>;
  activateStaffSession: (tokenHash: string) => Promise<void>;
  signOut: () => Promise<void>;
  isAdmin: () => boolean;
}

type AuthStore = AuthState & AuthActions;

const STORED_USER_KEY = '187_growth_user';
const STORED_CHILD_ID_KEY = '187_growth_child_id';

function loadStoredUser(): User | null {
  try {
    const raw = localStorage.getItem(STORED_USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function loadStoredChildId(): string | null {
  try {
    return localStorage.getItem(STORED_CHILD_ID_KEY);
  } catch {
    return null;
  }
}

function staffProfile(session: Session): User | null {
  const { user } = session;
  const { clinic_staff_role, clinic_staff_profile_id, clinic_staff_name } = user.app_metadata;
  if (!user.email || !user.email_confirmed_at || (clinic_staff_role !== 'admin' && clinic_staff_role !== 'doctor')
    || typeof clinic_staff_profile_id !== 'string') return null;

  return {
    id: clinic_staff_profile_id,
    auth_id: user.id,
    email: user.email,
    name: typeof clinic_staff_name === 'string' ? clinic_staff_name : user.email,
    role: clinic_staff_role,
    created_at: user.created_at,
    updated_at: user.updated_at || user.created_at,
    is_active: true,
  };
}

export const useAuthStore = create<AuthStore>((set, get) => ({
  // State
  user: null,
  session: null,
  selectedChildId: null,
  isLoading: true,
  isInitialized: false,

  // Actions
  initialize: async () => {
    try {
      set({ isLoading: true });

      // 1) 로컬스토리지에 저장된 레거시 유저 복원
      const storedUser = loadStoredUser();
      const storedChildId = loadStoredChildId();
      if (storedUser) {
        set({
          user: storedUser,
          selectedChildId: storedChildId,
          session: { user: { id: storedUser.id } } as Session,
          isLoading: false,
          isInitialized: true,
        });
        return;
      }

      // 2) Supabase Auth 직원 세션 복원
      const { data: sessionData, error: sessionError } =
        await supabase.auth.getSession();

      if (sessionError) {
        logger.error('Failed to get session:', sessionError);
        set({ isLoading: false, isInitialized: true });
        return;
      }

      const session = sessionData.session;
      const profile = session ? staffProfile(session) : null;
      set({ session: profile ? session : null, user: profile, isLoading: false, isInitialized: true });
    } catch (err) {
      logger.error('Auth initialization error:', err);
      set({ isLoading: false, isInitialized: true });
    }
  },

  signInPatient: async (chartNumber: string, password: string) => {
    set({ isLoading: true });

    const trimmedChart = chartNumber.trim();
    const trimmedPwd = password.trim();

    // 1) children 테이블에서 chart_number + password 매칭
    const { data: child, error: childErr } = await supabase
      .from('children')
      .select('*')
      .eq('chart_number', trimmedChart)
      .eq('password', trimmedPwd)
      .maybeSingle();

    if (childErr || !child) {
      set({ isLoading: false });
      throw new Error('차트번호 또는 비밀번호가 올바르지 않습니다.');
    }

    const childRow = child as Child;

    // 2) 부모 users 정보 조회 (parent_id)
    const { data: parent, error: parentErr } = await supabase
      .from('users')
      .select('*')
      .eq('id', childRow.parent_id)
      .single();

    if (parentErr || !parent) {
      set({ isLoading: false });
      throw new Error('보호자 정보를 찾을 수 없습니다. 병원에 문의해주세요.');
    }

    const profile = parent as User;
    if (get().session?.access_token) await supabase.auth.signOut({ scope: 'local' });

    // 3) 로컬스토리지 저장
    localStorage.setItem(STORED_USER_KEY, JSON.stringify(profile));
    localStorage.setItem(STORED_CHILD_ID_KEY, childRow.id);

    // 4) last_login_at 업데이트 (best-effort)
    void supabase
      .from('users')
      .update({ last_login_at: new Date().toISOString() })
      .eq('id', profile.id);

    set({
      user: profile,
      selectedChildId: childRow.id,
      session: { user: { id: profile.id } } as Session,
      isLoading: false,
    });

    return childRow;
  },

  signInAdmin: async (email: string, password: string, requireStaffSession = false) => {
    set({ isLoading: true });

    const { data, error: authError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (data.session) {
      const profile = staffProfile(data.session);
      if (profile) {
        localStorage.removeItem(STORED_USER_KEY);
        localStorage.removeItem(STORED_CHILD_ID_KEY);
        set({ user: profile, session: data.session, selectedChildId: null, isLoading: false });
        return;
      }
      await supabase.auth.signOut({ scope: 'local' });
      set({ isLoading: false });
      throw new Error('관리자 권한이 없는 계정입니다.');
    }
    if (authError && authError.code !== 'invalid_credentials') {
      set({ isLoading: false });
      throw new Error(authError.code === 'email_not_confirmed' ? '계정 이메일을 먼저 확인해 주세요.' : '관리자 로그인 서버에 연결하지 못했습니다.');
    }
    if (requireStaffSession) {
      set({ isLoading: false });
      throw new Error('환자 관리용으로 등록된 관리자 계정의 이메일과 비밀번호를 확인해 주세요.');
    }

    // Legacy staff sign-in still opens existing tools while accounts migrate.
    const { data: user, error } = await supabase
      .from('users')
      .select('id,email,name,role,is_active,created_at,updated_at')
      .eq('email', email.trim())
      .eq('password', password)
      .eq('is_active', true)
      .single();

    if (error || !user) {
      set({ isLoading: false });
      throw new Error('이메일 또는 비밀번호가 올바르지 않습니다.');
    }

    const profile = user as User;
    if (profile.role !== 'admin' && profile.role !== 'doctor') {
      set({ isLoading: false });
      throw new Error('관리자 권한이 없는 계정입니다.');
    }

    localStorage.setItem(STORED_USER_KEY, JSON.stringify(profile));
    localStorage.removeItem(STORED_CHILD_ID_KEY);

    void supabase
      .from('users')
      .update({ last_login_at: new Date().toISOString() })
      .eq('id', profile.id);

    set({
      user: profile,
      selectedChildId: null,
      session: { user: { id: profile.id } } as Session,
      isLoading: false,
    });
  },

  activateStaffSession: async (tokenHash: string) => {
    const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: 'email' });
    if (error || !data.session) throw new Error('관리자 연결 링크가 만료됐거나 이미 사용됐습니다.');
    const profile = staffProfile(data.session);
    if (!profile) {
      await supabase.auth.signOut({ scope: 'local' });
      throw new Error('환자 관리 권한이 없는 계정입니다.');
    }
    localStorage.removeItem(STORED_USER_KEY);
    localStorage.removeItem(STORED_CHILD_ID_KEY);
    set({ user: profile, session: data.session, selectedChildId: null, isLoading: false, isInitialized: true });
  },

  signOut: async () => {
    localStorage.removeItem(STORED_USER_KEY);
    localStorage.removeItem(STORED_CHILD_ID_KEY);

    try {
      await supabase.auth.signOut();
    } catch {
      // Supabase Auth 세션이 없어도 무시
    }

    set({ user: null, session: null, selectedChildId: null });

    // childrenStore 도 같이 리셋 — 다음 사용자 로그인 시 옛 children/
    // selectedChildId 가 남지 않도록. 동적 import 로 순환 참조 회피.
    void import('@/stores/childrenStore').then(({ useChildrenStore }) => {
      useChildrenStore.setState({ children: [], selectedChildId: null });
    });
  },

  isAdmin: () => {
    const { user } = get();
    return user?.role === 'admin' || user?.role === 'doctor';
  },
}));
