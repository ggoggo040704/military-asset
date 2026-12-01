/**
 * Supabase 클라이언트 설정 및 이메일/비밀번호 Auth & 데이터베이스 연동 모듈
 */

const RAW_URL = "https://slrlokhpcrcntwdwqhcj.supabase.co/rest/v1/";
// Base URL 정제 (/rest/v1/ 제거하여 정규 URL 도메인 추출)
const SUPABASE_URL = RAW_URL.replace(/\/rest\/v1\/?$/, "");
const SUPABASE_ANON_KEY = "sb_publishable_pV8EX8c0iidNx6RgdBzBUg_IC2Ctgc2";

let supabaseClient = null;

// ==========================================
// 1. Supabase 클라이언트 초기화
// ==========================================
function initSupabase() {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || SUPABASE_URL.trim() === "" || SUPABASE_ANON_KEY.trim() === "") {
    console.warn("⚠️ Supabase URL 또는 ANON KEY가 설정되지 않았습니다.");
    return false;
  }

  try {
    if (window.supabase && typeof window.supabase.createClient === "function") {
      if (!supabaseClient) {
        supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
          auth: {
            persistSession: true,
            autoRefreshToken: true,
            detectSessionInUrl: true
          }
        });
      }
      return true;
    } else {
      console.warn("Supabase SDK 로드 대기 중...");
      return false;
    }
  } catch (err) {
    console.error("Supabase 초기화 오류:", err);
    return false;
  }
}

// ==========================================
// 2. Supabase Auth (이메일 회원가입 / 로그인 / 로그아웃)
// ==========================================

// 1) 회원가입
async function dbSignUp(email, password) {
  if (!supabaseClient) throw new Error("Supabase 클라이언트가 초기화되지 않았습니다.");
  const { data, error } = await supabaseClient.auth.signUp({
    email: email.trim(),
    password: password
  });

  if (error) {
    console.error("회원가입 실패:", error.message);
    throw error;
  }
  return data;
}

// 2) 로그인 (이메일 + 비밀번호)
async function dbSignIn(email, password) {
  if (!supabaseClient) throw new Error("Supabase 클라이언트가 초기화되지 않았습니다.");
  const { data, error } = await supabaseClient.auth.signInWithPassword({
    email: email.trim(),
    password: password
  });

  if (error) {
    console.error("로그인 실패:", error.message);
    throw error;
  }
  return data;
}

// 3) 로그아웃
async function dbSignOut() {
  if (!supabaseClient) return;
  const { error } = await supabaseClient.auth.signOut();
  if (error) {
    console.error("로그아웃 오류:", error.message);
    throw error;
  }
}

// 4) 현재 세션 및 사용자 정보 조회
async function dbGetCurrentUser() {
  if (!supabaseClient) return null;
  try {
    const { data: { session }, error } = await supabaseClient.auth.getSession();
    if (error || !session) return null;
    return session.user;
  } catch (err) {
    console.error("세션 조회 예외:", err);
    return null;
  }
}

// 5) 인증 상태 변경 감지 리스너 등록
function setupAuthListener(callback) {
  if (!supabaseClient) return;
  supabaseClient.auth.onAuthStateChange((event, session) => {
    const user = session ? session.user : null;
    callback(event, user);
  });
}

// ==========================================
// 3. 군 생활 가계부 (military_expenses) CRUD API
// ==========================================

// 1. 본인 가계부 목록 불러오기 (RLS로 로그인한 사용자 본인 것만 자동 반환)
async function dbGetExpenses() {
  if (!supabaseClient) return [];
  const user = await dbGetCurrentUser();
  if (!user) {
    return []; // 비로그인 사용자는 빈 목록 반환
  }

  try {
    const { data, error } = await supabaseClient
      .from("military_expenses")
      .select("*")
      .order("expense_date", { ascending: false });

    if (error) {
      console.error("가계부 조회 오류:", error.message);
      return [];
    }
    return data || [];
  } catch (err) {
    console.error("가계부 통신 예외:", err);
    return [];
  }
}

// 2. 가계부 항목 추가하기 (로그인 필수, user_id 자동 연결)
async function dbAddExpense(expenseData) {
  if (!supabaseClient) throw new Error("Supabase가 연결되지 않았습니다.");
  const user = await dbGetCurrentUser();
  if (!user) {
    throw new Error("가계부 기록을 저장하려면 로그인이 필요합니다.");
  }

  const payload = {
    ...expenseData,
    user_id: user.id
  };

  let { data, error } = await supabaseClient
    .from("military_expenses")
    .insert([payload])
    .select();

  // 만약 DB에 user_id 컬럼이 아직 생성되지 않았거나 PostgREST 스키마 캐시 문제일 때 자동 폴백
  if (error && error.message && error.message.includes("user_id")) {
    console.warn("user_id 컬럼 미생성 감지 -> 기본 필드로 등록을 재시도합니다:", error.message);
    const fallback = await supabaseClient
      .from("military_expenses")
      .insert([expenseData])
      .select();
    if (!fallback.error) {
      return fallback.data;
    }
  }

  if (error) {
    console.error("가계부 등록 오류:", error.message);
    throw error;
  }
  return data;
}

// 3. 가계부 항목 삭제하기
async function dbDeleteExpense(id) {
  if (!supabaseClient) throw new Error("Supabase가 연결되지 않았습니다.");
  const user = await dbGetCurrentUser();
  if (!user) {
    throw new Error("로그인이 필요합니다.");
  }

  const { error } = await supabaseClient
    .from("military_expenses")
    .delete()
    .eq("id", id);

  if (error) {
    console.error("가계부 삭제 오류:", error.message);
    throw error;
  }
  return true;
}

// ==========================================
// 4. 목표 자금 배분 (post_discharge_goals) CRUD API
// ==========================================

// 1. 본인 목표 자금 목록 불러오기 (RLS 적용)
async function dbGetGoals() {
  if (!supabaseClient) return [];
  const user = await dbGetCurrentUser();
  if (!user) {
    return []; // 비로그인 시 로컬 기본 목표 유지
  }

  try {
    const { data, error } = await supabaseClient
      .from("post_discharge_goals")
      .select("*")
      .order("id", { ascending: true });

    if (error) {
      console.error("목표 조회 오류:", error.message);
      return [];
    }
    return data || [];
  } catch (err) {
    console.error("목표 통신 예외:", err);
    return [];
  }
}

// 2. 목표 자금 목록 저장/동기화하기 (현재 로그인한 사용자 본인의 목표만 갱신)
async function dbSaveGoals(goalsList) {
  if (!supabaseClient) throw new Error("Supabase가 연결되지 않았습니다.");
  const user = await dbGetCurrentUser();
  if (!user) {
    throw new Error("목표 자금 설정을 클라우드에 저장하려면 로그인이 필요합니다.");
  }

  // RLS 정책에 의해 로그인한 사용자의 이전 목표만 삭제됨
  try {
    await supabaseClient
      .from("post_discharge_goals")
      .delete()
      .eq("user_id", user.id);
  } catch (e) {
    console.warn("이전 목표 삭제 알림:", e);
  }

  const payload = goalsList.map(g => ({
    user_id: user.id,
    title: g.title,
    allocated_amount: g.allocated_amount,
    category_icon: g.category_icon || "🎯",
    color: g.color || "#10b981"
  }));

  let { data, error } = await supabaseClient
    .from("post_discharge_goals")
    .insert(payload)
    .select();

  // 만약 DB에 user_id 컬럼이 아직 없거나 스키마 캐시 미반영 시 자동 폴백
  if (error && error.message && error.message.includes("user_id")) {
    console.warn("post_discharge_goals에 user_id 컬럼 미생성 감지 -> user_id 제외하고 저장 재시도");
    const fallbackPayload = goalsList.map(g => ({
      title: g.title,
      allocated_amount: g.allocated_amount,
      category_icon: g.category_icon || "🎯",
      color: g.color || "#10b981"
    }));
    const fallback = await supabaseClient
      .from("post_discharge_goals")
      .insert(fallbackPayload)
      .select();
    if (!fallback.error) {
      return fallback.data;
    }
  }

  if (error) {
    console.error("목표 저장 오류:", error.message);
    throw error;
  }
  return data;
}

// 초기 로딩
initSupabase();
