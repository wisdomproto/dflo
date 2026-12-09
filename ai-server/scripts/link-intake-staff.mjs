import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)) });

const [authId, legacyEmail] = process.argv.slice(2);
const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
if (!uuid.test(authId ?? '')) {
  console.error('사용법: node scripts/link-intake-staff.mjs <Supabase Auth 사용자 UUID> [기존 차트 관리자 이메일]');
  process.exit(1);
}
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('SUPABASE_URL과 SUPABASE_SERVICE_ROLE_KEY를 설정해 주세요.');
  process.exit(1);
}

const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const { data: { user }, error: userError } = await db.auth.admin.getUserById(authId);
if (userError || !user?.email || !user.email_confirmed_at) {
  console.error('이메일 확인이 끝난 Supabase Auth 계정인지 확인해 주세요.');
  process.exit(1);
}

const { data: profile, error: profileError } = await db.from('users')
  .select('id, name, role').eq('email', legacyEmail ?? user.email)
  .eq('is_active', true).in('role', ['admin', 'doctor']).maybeSingle();
if (profileError || !profile) {
  console.error('연결할 기존 활성 관리자·의사 프로필을 찾지 못했습니다.');
  process.exit(1);
}

const { error: updateError } = await db.auth.admin.updateUserById(authId, {
  app_metadata: {
    ...user.app_metadata,
    clinic_staff_profile_id: profile.id,
    clinic_staff_name: profile.name,
    clinic_staff_role: profile.role,
  },
});
if (updateError) {
  console.error('관리자 권한 연결에 실패했습니다.', updateError.code);
  process.exit(1);
}
console.log('환자 관리 권한을 연결했습니다. 관리자 화면에서 해당 Supabase Auth 계정으로 로그인하세요.');
