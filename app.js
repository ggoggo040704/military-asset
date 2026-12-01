/**
 * 군 복무 목돈 모으기 & 전역 후 자금 설계 시뮬레이터
 * 메인 애플리케이션 로직 (app.js)
 * Supabase 실시간 연동 (가계부 CRUD & 목표 배분 저장)
 */

let currentRole = "soldier"; // "soldier" 또는 "officer"
let savingsChartInstance = null;
let goalsChartInstance = null;
let currentGrandTotal = 20583750;

// 군별/신분별 복무 옵션 정의
const BRANCH_OPTIONS = {
  soldier: [
    { label: "육군 / 해병대 / 상근예비역 (18개월)", value: 18 },
    { label: "해군 (20개월)", value: 20 },
    { label: "공군 / 사회복무요원 (21개월)", value: 21 },
    { label: "직접 개월 수 입력", value: "custom" }
  ],
  officer: [
    { label: "학군장교 (ROTC, 28개월)", value: 28 },
    { label: "학사장교 / 단기사관 (36개월)", value: 36 },
    { label: "단기복무 부사관 (하사, 48개월)", value: 48 },
    { label: "임기제 부사관 / 전문하사 (12개월)", value: 12 },
    { label: "임기제 부사관 / 전문하사 (24개월)", value: 24 },
    { label: "직접 개월 수 입력", value: "custom" }
  ]
};

// 기본 목표 자금 템플릿
const DEFAULT_GOALS = [
  { id: 1, title: "전역 기념 유럽/동남아 여행", category_icon: "✈️", allocated_amount: 3500000, color: "#10b981" },
  { id: 2, title: "전역/복학 자취방 보증금", category_icon: "🏠", allocated_amount: 10000000, color: "#14b8a6" },
  { id: 3, title: "사회 진출용 맥북/노트북 구매", category_icon: "💻", allocated_amount: 2500000, color: "#06b6d4" },
  { id: 4, title: "사회초년생 시드머니 / 비상금", category_icon: "📈", allocated_amount: 4583750, color: "#6366f1" }
];

let goalsList = DEFAULT_GOALS.map(g => ({ ...g }));

// 로컬 가계부 캐시 (Supabase 미연결 또는 로딩 대기 시 사용)
let expensesList = [
  { id: 1, expense_date: "2026-11-15", category: "PX", description: "닥터지 레드 블레미쉬 수분크림 & 슈넬치킨", amount: 18500 },
  { id: 2, expense_date: "2026-11-10", category: "외출/외박", description: "전우들과 삼겹살 파티 & PC방", amount: 45000 }
];

// ==========================================
// 1. 탭 전환 제어
// ==========================================
function switchTab(tabId) {
  document.querySelectorAll(".tab-content").forEach(el => {
    el.classList.add("hidden");
    el.classList.remove("block");
  });

  const target = document.getElementById(tabId);
  if (target) {
    target.classList.remove("hidden");
    target.classList.add("block");
  }

  document.querySelectorAll(".tab-btn").forEach(btn => {
    btn.classList.remove("active-tab");
    btn.classList.add("border-transparent", "text-slate-500");
  });

  const activeBtn = document.getElementById("btn-" + tabId);
  if (activeBtn) {
    activeBtn.classList.add("active-tab");
    activeBtn.classList.remove("border-transparent", "text-slate-500");
  }

  if (tabId === "tab-simulator" && savingsChartInstance) {
    savingsChartInstance.resize();
  } else if (tabId === "tab-ledger") {
    loadExpenses();
  } else if (tabId === "tab-goals") {
    renderGoalsUI();
  }
}

// ==========================================
// 2. 신분 전환 (병사 vs 간부)
// ==========================================
function setUserRole(role) {
  currentRole = role;

  const soldierBtn = document.getElementById("role-soldier-btn");
  const officerBtn = document.getElementById("role-officer-btn");
  const branchSelect = document.getElementById("branch-select");
  const soldierSavingsSection = document.getElementById("soldier-savings-section");
  const officerSavingsSection = document.getElementById("officer-savings-section");
  const extraRateCol = document.getElementById("extra-rate-col");
  const rateLabel1 = document.getElementById("rate-label-1");
  const interestGuide = document.getElementById("interest-guide");
  const officerBonusSection = document.getElementById("officer-bonus-section");
  const formSubtitle = document.getElementById("form-subtitle");
  const badgeTitle = document.getElementById("badge-role-title");
  const badgeDesc = document.getElementById("badge-role-desc");
  const labelSupport = document.getElementById("label-support");
  const enlistLabel = document.getElementById("enlist-label");

  // 1. 복무 형태 셀렉트박스 먼저 재구성
  if (branchSelect && BRANCH_OPTIONS[role]) {
    branchSelect.innerHTML = "";
    BRANCH_OPTIONS[role].forEach(opt => {
      const el = document.createElement("option");
      el.value = opt.value;
      el.innerText = opt.label;
      branchSelect.appendChild(el);
    });
  }

  // 2. 신분별 UI 전환
  if (role === "soldier") {
    soldierBtn.className = "py-2 rounded-lg bg-white text-emerald-800 shadow-sm transition";
    officerBtn.className = "py-2 rounded-lg text-slate-500 hover:text-slate-800 transition";

    formSubtitle.innerText = "병사(내일준비적금 100% 매칭 + 추가 자유적금 합산 지원)";
    badgeTitle.innerText = "병사 전역 시 최종 목돈";
    badgeDesc.innerText = "(내일준비적금 + 정부100%매칭 + 추가적금 원리금)";
    labelSupport.innerText = "정부 100% 매칭금";
    enlistLabel.innerText = "입대일";

    if (soldierSavingsSection) soldierSavingsSection.classList.remove("hidden");
    if (officerSavingsSection) officerSavingsSection.classList.add("hidden");
    if (extraRateCol) extraRateCol.classList.remove("hidden");
    if (rateLabel1) rateLabel1.innerText = "내일준비 금리 (%)";
    const intInput = document.getElementById("interest-rate");
    if (intInput) intInput.value = "5.0";
    if (interestGuide) interestGuide.innerText = "※ 내일준비적금(5% 비과세 + 정부100% 매칭) 및 추가적금(우대금리) 적용";
    if (officerBonusSection) officerBonusSection.classList.add("hidden");

    handleBranchChange();
    updateSoldierSavings();
  } else {
    officerBtn.className = "py-2 rounded-lg bg-white text-emerald-800 shadow-sm transition";
    soldierBtn.className = "py-2 rounded-lg text-slate-500 hover:text-slate-800 transition";

    formSubtitle.innerText = "초급간부(군인공제회 200만 + 추가 자유저축 300만 2단 플랜)";
    badgeTitle.innerText = "간부 전역 시 최종 목돈";
    badgeDesc.innerText = "(공제회 원리금 + 추가적금 원리금 + 단기복무 장려금)";
    labelSupport.innerText = "단기복무 장려금/수당";
    enlistLabel.innerText = "임관(입대)일";

    if (soldierSavingsSection) soldierSavingsSection.classList.add("hidden");
    if (officerSavingsSection) officerSavingsSection.classList.remove("hidden");
    if (extraRateCol) extraRateCol.classList.remove("hidden");
    if (rateLabel1) rateLabel1.innerText = "군인공제회 금리 (%)";
    const intInput = document.getElementById("interest-rate");
    if (intInput) intInput.value = "4.8";
    if (interestGuide) interestGuide.innerText = "※ 군인공제회(복리 우대) 및 시중은행 우대적금/청년도약계좌 금리 적용";
    if (officerBonusSection) officerBonusSection.classList.remove("hidden");

    handleBranchChange();
    updateOfficerSavings();
  }
}

// 병사/간부 월 저축액 상태 (슬라이더 step과 무관하게 1원 단위 직접 입력 유지)
const savingsAmounts = {
  tomorrow: 550000,
  extra: 0,
  officerBase: 1000000,
  officerExtra: 500000
};

const SAVINGS_FIELD_CONFIG = {
  tomorrow: {
    rangeId: "tomorrow-amount-range",
    textId: "tomorrow-amount-text",
    min: 0,
    max: 550000,
    maxMsg: "장병내일준비적금 월 최대 납입한도는 550,000원입니다.",
    role: "soldier"
  },
  extra: {
    rangeId: "extra-amount-range",
    textId: "extra-amount-text",
    min: 0,
    max: 10000000,
    role: "soldier"
  },
  officerBase: {
    rangeId: "officer-base-range",
    textId: "officer-base-amount-text",
    min: 0,
    max: 2000000,
    maxMsg: "군인공제회 월 최대 저축 한도는 2,000,000원입니다.",
    role: "officer"
  },
  officerExtra: {
    rangeId: "officer-extra-range",
    textId: "officer-extra-amount-text",
    min: 0,
    max: 10000000,
    role: "officer"
  }
};

function renderEditableAmountBadge(el, amount) {
  if (!el) return;
  el.innerHTML = `${Number(amount).toLocaleString("ko-KR")}원 <i class="fa-solid fa-pen text-[9px] opacity-60"></i>`;
}

/**
 * 금액 텍스트 클릭 시 인라인 숫자 입력창으로 전환하는 공용 헬퍼
 */
function openInlineAmountEditor(targetEl, currentAmount, { min = 0, max = 100000000, maxMsg = "", onCommit, onCancel }) {
  if (!targetEl || targetEl.dataset.editing === "true") return;
  targetEl.dataset.editing = "true";

  const input = document.createElement("input");
  input.type = "number";
  input.min = String(min);
  input.max = String(max);
  input.step = "1";
  input.value = String(currentAmount);
  input.className = "w-28 text-right text-xs font-bold text-slate-800 bg-white border border-emerald-500 rounded px-1.5 py-0.5 focus:outline-none focus:ring-2 focus:ring-emerald-400";
  input.onclick = (e) => e.stopPropagation();

  targetEl.innerHTML = "";
  targetEl.appendChild(input);
  input.focus();
  input.select();

  let finished = false;
  const cleanup = () => {
    delete targetEl.dataset.editing;
  };

  const commit = () => {
    if (finished) return;
    finished = true;
    cleanup();

    const raw = input.value.replace(/[^0-9]/g, "");
    let nextVal = raw === "" ? currentAmount : parseInt(raw, 10);
    if (Number.isNaN(nextVal) || nextVal < min) nextVal = min;
    if (nextVal > max) {
      if (maxMsg) alert(maxMsg);
      nextVal = max;
    }
    onCommit(nextVal);
  };

  const cancel = () => {
    if (finished) return;
    finished = true;
    cleanup();
    onCancel();
  };

  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      commit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      cancel();
    }
  });
  input.addEventListener("blur", commit);
}

function handleSavingsSliderChange(key, value) {
  const num = parseInt(value, 10);
  if (!Number.isNaN(num)) {
    savingsAmounts[key] = num;
  }
  const cfg = SAVINGS_FIELD_CONFIG[key];
  if (cfg && cfg.role === "officer") {
    updateOfficerSavings();
  } else {
    updateSoldierSavings();
  }
}

function enableInlineSavingsEdit(key) {
  const cfg = SAVINGS_FIELD_CONFIG[key];
  if (!cfg) return;
  const textEl = document.getElementById(cfg.textId);
  if (!textEl) return;

  openInlineAmountEditor(textEl, savingsAmounts[key], {
    min: cfg.min,
    max: cfg.max,
    maxMsg: cfg.maxMsg || "",
    onCommit: (nextVal) => {
      savingsAmounts[key] = nextVal;
      const rangeEl = document.getElementById(cfg.rangeId);
      if (rangeEl) {
        const rMin = parseInt(rangeEl.min, 10) || 0;
        const rMax = parseInt(rangeEl.max, 10) || nextVal;
        rangeEl.value = String(Math.min(rMax, Math.max(rMin, nextVal)));
      }
      if (cfg.role === "officer") {
        updateOfficerSavings();
      } else {
        updateSoldierSavings();
      }
    },
    onCancel: () => {
      renderEditableAmountBadge(textEl, savingsAmounts[key]);
    }
  });
}

// 병사 저축 갱신 (슬라이더 & 직접 입력 공용)
function updateSoldierSavings() {
  const tomorrowVal = savingsAmounts.tomorrow;
  const extraVal = savingsAmounts.extra;
  const totalVal = tomorrowVal + extraVal;

  const tomorrowText = document.getElementById("tomorrow-amount-text");
  const extraText = document.getElementById("extra-amount-text");
  const totalText = document.getElementById("soldier-total-monthly-text");

  renderEditableAmountBadge(tomorrowText, tomorrowVal);
  renderEditableAmountBadge(extraText, extraVal);
  if (totalText) totalText.innerText = totalVal.toLocaleString("ko-KR") + "원";

  calculateSavings();
}

// 간부 저축 갱신 (공제회 + 추가 저축)
function updateOfficerSavings() {
  const baseVal = savingsAmounts.officerBase;
  const extraVal = savingsAmounts.officerExtra;
  const totalVal = baseVal + extraVal;

  const baseText = document.getElementById("officer-base-amount-text");
  const extraText = document.getElementById("officer-extra-amount-text");
  const totalText = document.getElementById("officer-total-monthly-text");

  renderEditableAmountBadge(baseText, baseVal);
  renderEditableAmountBadge(extraText, extraVal);
  if (totalText) totalText.innerText = totalVal.toLocaleString("ko-KR") + "원";

  calculateSavings();
}

function updateOfficerBonus(val) {
  const num = parseInt(val, 10) || 0;
  const textEl = document.getElementById("officer-bonus-text");
  if (textEl) textEl.innerText = num.toLocaleString("ko-KR") + "원";
  calculateSavings();
}

// 타임존 오차 없는 로컬 날짜 파싱/포맷 및 복무 개월 수 계산 헬퍼
function parseLocalDate(str) {
  if (!str) return null;
  const parts = str.split("-").map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
  return new Date(parts[0], parts[1] - 1, parts[2]);
}

function formatLocalDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function getTotalServiceMonths() {
  const branchSelect = document.getElementById("branch-select");
  const defaultMonths = currentRole === "soldier" ? 18 : 28;
  const enlistDateVal = document.getElementById("enlist-date")?.value;
  const dischargeDateVal = document.getElementById("discharge-date")?.value;

  if (enlistDateVal && dischargeDateVal) {
    const start = parseLocalDate(enlistDateVal);
    const end = parseLocalDate(dischargeDateVal);
    if (start && end) {
      // 전역일은 말일 포함 기준이므로 +1일 하여 개월 수 오차(예: 12/01~05/31 = 17개월로 줄어드는 문제) 방지
      const endInclusive = new Date(end.getFullYear(), end.getMonth(), end.getDate() + 1);
      const diffMonths = (endInclusive.getFullYear() - start.getFullYear()) * 12 + (endInclusive.getMonth() - start.getMonth());
      if (diffMonths > 0) return diffMonths;
    }
  }
  if (branchSelect && branchSelect.value !== "custom") {
    return parseInt(branchSelect.value, 10) || defaultMonths;
  }
  return defaultMonths;
}

function handleBranchChange() {
  const branchSelect = document.getElementById("branch-select");
  const enlistInput = document.getElementById("enlist-date");
  const dischargeInput = document.getElementById("discharge-date");

  if (branchSelect.value === "custom") {
    calculateSavings();
    return;
  }

  const months = parseInt(branchSelect.value, 10);
  if (enlistInput && enlistInput.value) {
    const enlistDate = parseLocalDate(enlistInput.value);
    if (enlistDate) {
      const dischargeDate = new Date(enlistDate.getFullYear(), enlistDate.getMonth() + months, enlistDate.getDate() - 1);
      dischargeInput.value = formatLocalDate(dischargeDate);
    }
  }
  calculateSavings();
}

// ==========================================
// 3. 목돈 계산 메인 함수
// ==========================================
function calculateSavings() {
  const totalMonths = getTotalServiceMonths();

  let totalPrincipal = 0;
  let totalInterest = 0;
  let thirdAmount = 0; // 병사: 정부 100% 매칭금 / 간부: 단기복무 장려금

  if (currentRole === "soldier") {
    const tomorrowMonthly = savingsAmounts.tomorrow;
    const extraMonthly = savingsAmounts.extra;

    // 1) 원금 합계
    const tomorrowPrincipal = tomorrowMonthly * totalMonths;
    const extraPrincipal = extraMonthly * totalMonths;
    totalPrincipal = tomorrowPrincipal + extraPrincipal;

    // 2) 이자 계산 (단리 공식)
    const rateTomorrow = (parseFloat(document.getElementById("interest-rate").value) || 5.0) / 100;
    const extraRateEl = document.getElementById("extra-interest-rate");
    const rateExtra = (extraRateEl ? parseFloat(extraRateEl.value) || 4.0 : 4.0) / 100;

    const tomorrowInterest = Math.round(tomorrowMonthly * (rateTomorrow / 12) * (totalMonths * (totalMonths + 1) / 2));
    const extraInterest = Math.round(extraMonthly * (rateExtra / 12) * (totalMonths * (totalMonths + 1) / 2));
    totalInterest = tomorrowInterest + extraInterest;

    // 3) 정부 100% 매칭지원금은 '내일준비적금 원리금'에만 전액 지원
    thirdAmount = tomorrowPrincipal + tomorrowInterest;
  } else {
    const baseMonthly = savingsAmounts.officerBase;
    const extraMonthly = savingsAmounts.officerExtra;

    // 1) 간부 원금 합계
    const basePrincipal = baseMonthly * totalMonths;
    const extraPrincipal = extraMonthly * totalMonths;
    totalPrincipal = basePrincipal + extraPrincipal;

    // 2) 이자 계산 (공제회 금리 + 추가적금 금리)
    const rateBase = (parseFloat(document.getElementById("interest-rate").value) || 4.8) / 100;
    const extraRateEl = document.getElementById("extra-interest-rate");
    const rateExtra = (extraRateEl ? parseFloat(extraRateEl.value) || 4.0 : 4.0) / 100;

    const baseInterest = Math.round(baseMonthly * (rateBase / 12) * (totalMonths * (totalMonths + 1) / 2));
    const extraInterest = Math.round(extraMonthly * (rateExtra / 12) * (totalMonths * (totalMonths + 1) / 2));
    totalInterest = baseInterest + extraInterest;

    // 3) 단기복무 장려금/수당/퇴직금
    const bonusInput = document.getElementById("officer-bonus-input");
    thirdAmount = bonusInput ? (parseInt(bonusInput.value, 10) || 0) : 0;
  }

  currentGrandTotal = totalPrincipal + totalInterest + thirdAmount;

  document.getElementById("result-principal").innerText = totalPrincipal.toLocaleString("ko-KR") + "원";
  document.getElementById("result-interest").innerText = totalInterest.toLocaleString("ko-KR") + "원";
  document.getElementById("result-match").innerText = thirdAmount.toLocaleString("ko-KR") + "원";
  document.getElementById("result-total").innerText = currentGrandTotal.toLocaleString("ko-KR");

  // 목표 탭의 총액 갱신
  syncGoalTotalFund(currentGrandTotal);

  renderSavingsChart(totalMonths, thirdAmount);

  // 복무 D-DAY & 적금 만기일 위젯 실시간 갱신
  updateDDayAndProgress();
}

// 차트 렌더링
function renderSavingsChart(months, thirdTotalAmount) {
  const canvas = document.getElementById("savingsChart");
  if (!canvas || typeof Chart === "undefined") return;
  const ctx = canvas.getContext("2d");
  const labels = [];
  const principalData = [];
  const interestData = [];
  const thirdData = [];

  const thirdLabel = currentRole === "soldier" ? "정부 100% 매칭지원금" : "단기복무 장려금/수당";
  const thirdColor = currentRole === "soldier" ? "#06b6d4" : "#6366f1";

  if (currentRole === "soldier") {
    const tomorrowMonthly = savingsAmounts.tomorrow;
    const extraMonthly = savingsAmounts.extra;
    const rateTomorrow = (parseFloat(document.getElementById("interest-rate").value) || 5.0) / 100;
    const extraRateEl = document.getElementById("extra-interest-rate");
    const rateExtra = (extraRateEl ? parseFloat(extraRateEl.value) || 4.0 : 4.0) / 100;

    for (let m = 1; m <= months; m++) {
      labels.push(m + "개월");
      const p = (tomorrowMonthly + extraMonthly) * m;
      const iTomorrow = Math.round(tomorrowMonthly * (rateTomorrow / 12) * (m * (m + 1) / 2));
      const iExtra = Math.round(extraMonthly * (rateExtra / 12) * (m * (m + 1) / 2));
      const i = iTomorrow + iExtra;
      const match = (tomorrowMonthly * m) + iTomorrow;

      principalData.push(p);
      interestData.push(i);
      thirdData.push(match);
    }
  } else {
    const baseMonthly = savingsAmounts.officerBase;
    const extraMonthly = savingsAmounts.officerExtra;
    const rateBase = (parseFloat(document.getElementById("interest-rate").value) || 4.8) / 100;
    const extraRateEl = document.getElementById("extra-interest-rate");
    const rateExtra = (extraRateEl ? parseFloat(extraRateEl.value) || 4.0 : 4.0) / 100;

    for (let m = 1; m <= months; m++) {
      labels.push(m + "개월");
      const p = (baseMonthly + extraMonthly) * m;
      const iBase = Math.round(baseMonthly * (rateBase / 12) * (m * (m + 1) / 2));
      const iExtra = Math.round(extraMonthly * (rateExtra / 12) * (m * (m + 1) / 2));
      const i = iBase + iExtra;
      const t = Math.round((thirdTotalAmount / months) * m);

      principalData.push(p);
      interestData.push(i);
      thirdData.push(t);
    }
  }

  if (savingsChartInstance) {
    savingsChartInstance.destroy();
  }

  savingsChartInstance = new Chart(ctx, {
    type: "bar",
    data: {
      labels: labels,
      datasets: [
        {
          label: "납입 원금",
          data: principalData,
          backgroundColor: "#10b981",
          stack: "combined",
        },
        {
          label: "이자 수익",
          data: interestData,
          backgroundColor: "#f59e0b",
          stack: "combined",
        },
        {
          label: thirdLabel,
          data: thirdData,
          backgroundColor: thirdColor,
          stack: "combined",
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: "top",
          labels: { boxWidth: 12, font: { size: 11, family: "Pretendard" } }
        },
        tooltip: {
          callbacks: {
            label: function(context) {
              return context.dataset.label + ": " + Number(context.raw).toLocaleString("ko-KR") + "원";
            }
          }
        }
      },
      scales: {
        x: { grid: { display: false }, ticks: { font: { size: 10 } } },
        y: {
          stacked: true,
          ticks: {
            callback: function(val) { return (val / 10000).toLocaleString() + "만원"; },
            font: { size: 10 }
          }
        }
      }
    }
  });
}

// ==========================================
// 3-1. 복무 D-DAY 및 적금 만기일 & 현재까지 모인 목돈 계산 로직
// ==========================================
function updateDDayAndProgress() {
  const enlistInput = document.getElementById("enlist-date");
  const dischargeInput = document.getElementById("discharge-date");
  if (!enlistInput || !dischargeInput) return;

  const enlistVal = enlistInput.value;
  const dischargeVal = dischargeInput.value;
  if (!enlistVal || !dischargeVal) return;

  const start = parseLocalDate(enlistVal);
  const end = parseLocalDate(dischargeVal);
  if (!start || !end) return;

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const oneDayMs = 24 * 60 * 60 * 1000;
  // 전체 복무 일수 (입대일과 전역일 양끝 포함)
  const totalDays = Math.max(1, Math.round((end.getTime() - start.getTime()) / oneDayMs) + 1);
  // 오늘까지 복무한 일수
  const servedDays = Math.round((today.getTime() - start.getTime()) / oneDayMs) + 1;
  // 전역까지 남은 일수
  const remainingDays = Math.round((end.getTime() - today.getTime()) / oneDayMs);

  // 총 복무 개월 수
  const totalMonths = getTotalServiceMonths();

  // 날짜 문자열 포맷팅 (YYYY.MM.DD)
  const pad = (n) => String(n).padStart(2, "0");
  const formatDotDate = (d) => `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`;
  const startStr = formatDotDate(start);
  const endStr = formatDotDate(end);

  let ddayText = "";
  let ddayUnit = "남음";
  let statusTag = "복무 진행 중 🪖";
  let ddayComment = "전역하는 그날까지 매일매일 목돈이 불어납니다!";
  let progressPercent = 0;
  let accumulatedSavings = 0;
  let maturityText = "";
  let servedText = "";
  let remainingText = "";

  if (today.getTime() < start.getTime()) {
    // 1) 입대 전
    const daysToStart = Math.max(1, Math.round((start.getTime() - today.getTime()) / oneDayMs));
    ddayText = `D-${daysToStart}`;
    ddayUnit = "입대 전";
    statusTag = "입대 대기 중 ⏳";
    ddayComment = "건강하게 입대 준비를 마치고 첫 적금을 시작해보세요!";
    progressPercent = 0;
    accumulatedSavings = 0;
    maturityText = `${endStr} (입대 후 개시)`;
    servedText = "입대 전";
    remainingText = `입대까지 ${daysToStart}일`;
  } else if (remainingDays === 0) {
    // 2) 전역 당일
    ddayText = "D-DAY";
    ddayUnit = "오늘 전역 🎉";
    statusTag = "축하합니다! 전역 D-DAY 🎖️";
    ddayComment = "국방의 의무를 훌륭히 마친 당신의 전역을 진심으로 축하합니다!";
    progressPercent = 100;
    accumulatedSavings = currentGrandTotal;
    maturityText = `${endStr} (오늘 만기 수령 🎉)`;
    servedText = `${totalDays}일 복무 완료`;
    remainingText = "오늘 전역 D-DAY!";
  } else if (today.getTime() > end.getTime()) {
    // 3) 전역 완료 (예비역)
    ddayText = "전역 완료";
    ddayUnit = "명예 전역 🎖️";
    statusTag = "전역 완료 (예비역) 🇰🇷";
    ddayComment = "빛나는 군 복무를 완수하셨습니다. 사회에서의 멋진 새 출발을 응원합니다!";
    progressPercent = 100;
    accumulatedSavings = currentGrandTotal;
    maturityText = `${endStr} (만기 수령 완료 💰)`;
    servedText = `${totalDays}일 복무 완료`;
    remainingText = "전역 완료";
  } else {
    // 4) 현재 복무 중
    ddayText = `D-${remainingDays}`;
    ddayUnit = "남음";
    statusTag = "복무 진행 중 🪖";
    progressPercent = Math.min(100, Math.max(0, (servedDays / totalDays) * 100));
    maturityText = `${endStr} (D-${remainingDays})`;
    servedText = `${Math.max(1, servedDays)}일 복무`;
    remainingText = `${remainingDays}일 남음`;

    // 현재까지 몇 회차 적금 납입이 이뤄졌는지 개월 수 계산
    let m = (today.getFullYear() - start.getFullYear()) * 12 + (today.getMonth() - start.getMonth()) + 1;
    if (today.getDate() < start.getDate()) m--;
    m = Math.max(1, Math.min(totalMonths, m));

    if (currentRole === "soldier") {
      const tomorrowMonthly = savingsAmounts.tomorrow;
      const extraMonthly = savingsAmounts.extra;
      const rateTomorrow = (parseFloat(document.getElementById("interest-rate").value) || 5.0) / 100;
      const extraRateEl = document.getElementById("extra-interest-rate");
      const rateExtra = (extraRateEl ? parseFloat(extraRateEl.value) || 4.0 : 4.0) / 100;

      const p = (tomorrowMonthly + extraMonthly) * m;
      const iTomorrow = Math.round(tomorrowMonthly * (rateTomorrow / 12) * (m * (m + 1) / 2));
      const iExtra = Math.round(extraMonthly * (rateExtra / 12) * (m * (m + 1) / 2));
      const match = (tomorrowMonthly * m) + iTomorrow;
      accumulatedSavings = p + iTomorrow + iExtra + match;
    } else {
      const baseMonthly = savingsAmounts.officerBase;
      const extraMonthly = savingsAmounts.officerExtra;
      const rateBase = (parseFloat(document.getElementById("interest-rate").value) || 4.8) / 100;
      const extraRateEl = document.getElementById("extra-interest-rate");
      const rateExtra = (extraRateEl ? parseFloat(extraRateEl.value) || 4.0 : 4.0) / 100;

      const p = (baseMonthly + extraMonthly) * m;
      const iBase = Math.round(baseMonthly * (rateBase / 12) * (m * (m + 1) / 2));
      const iExtra = Math.round(extraMonthly * (rateExtra / 12) * (m * (m + 1) / 2));
      const bonusInput = document.getElementById("officer-bonus-input");
      const bonusTotal = bonusInput ? (parseInt(bonusInput.value, 10) || 0) : 0;
      const bonusPart = Math.round((bonusTotal / totalMonths) * m);
      accumulatedSavings = p + iBase + iExtra + bonusPart;
    }

    ddayComment = `현재 ${m}회차 납입 진행 중! 전역하는 그날까지 목돈이 차곡차곡 모이고 있습니다.`;
  }

  // DOM 반영
  // 1) 헤더 D-DAY 배지
  const headerDDay = document.getElementById("header-dday-text");
  if (headerDDay) {
    if (today.getTime() < start.getTime()) {
      headerDDay.innerText = `입대 ${ddayText}`;
    } else if (remainingDays === 0) {
      headerDDay.innerText = "전역 D-DAY 🎉";
    } else if (today.getTime() > end.getTime()) {
      headerDDay.innerText = "전역 완료 🎖️";
    } else {
      headerDDay.innerText = `전역 ${ddayText}`;
    }
  }

  // 2) 위젯 상태 태그 & D-DAY
  const widgetStatusTag = document.getElementById("widget-status-tag");
  if (widgetStatusTag) widgetStatusTag.innerText = statusTag;

  const widgetDischargeDate = document.getElementById("widget-discharge-date");
  if (widgetDischargeDate) widgetDischargeDate.innerText = endStr;

  const widgetDDayNumber = document.getElementById("widget-dday-number");
  if (widgetDDayNumber) widgetDDayNumber.innerText = ddayText;

  const widgetDDayUnit = document.getElementById("widget-dday-unit");
  if (widgetDDayUnit) widgetDDayUnit.innerText = ddayUnit;

  const widgetDDayComment = document.getElementById("widget-dday-comment");
  if (widgetDDayComment) widgetDDayComment.innerText = ddayComment;

  // 3) 적금 만기일
  const widgetSavingsMaturity = document.getElementById("widget-savings-maturity");
  if (widgetSavingsMaturity) widgetSavingsMaturity.innerText = maturityText;

  // 4) 복무 진행률 프로그레스 바
  const widgetProgressPercent = document.getElementById("widget-progress-percent");
  if (widgetProgressPercent) widgetProgressPercent.innerText = progressPercent.toFixed(1) + "%";

  const widgetProgressBar = document.getElementById("widget-progress-bar");
  if (widgetProgressBar) widgetProgressBar.style.width = Math.min(100, Math.max(0, progressPercent)) + "%";

  const widgetServedDays = document.getElementById("widget-served-days");
  if (widgetServedDays) widgetServedDays.innerText = servedText;

  const widgetTotalDays = document.getElementById("widget-total-days");
  if (widgetTotalDays) widgetTotalDays.innerText = `총 ${totalDays}일 중`;

  const widgetRemainingDays = document.getElementById("widget-remaining-days");
  if (widgetRemainingDays) widgetRemainingDays.innerText = remainingText;

  const widgetStartDateLabel = document.getElementById("widget-start-date-label");
  if (widgetStartDateLabel) widgetStartDateLabel.innerText = `입대: ${startStr}`;

  const widgetEndDateLabel = document.getElementById("widget-end-date-label");
  if (widgetEndDateLabel) widgetEndDateLabel.innerText = `전역: ${endStr}`;

  // 5) 현재까지 모인 예상 금액 & 달성률
  const widgetAccumulatedAmount = document.getElementById("widget-accumulated-amount");
  if (widgetAccumulatedAmount) widgetAccumulatedAmount.innerText = accumulatedSavings.toLocaleString("ko-KR");

  const fundPercent = currentGrandTotal > 0 ? Math.min(100, (accumulatedSavings / currentGrandTotal) * 100).toFixed(1) : "0.0";
  const widgetFundPercent = document.getElementById("widget-fund-percent");
  if (widgetFundPercent) widgetFundPercent.innerText = `${fundPercent}% 달성`;

  const widgetGrandTotal = document.getElementById("widget-grand-total");
  if (widgetGrandTotal) widgetGrandTotal.innerText = currentGrandTotal.toLocaleString("ko-KR") + "원";

  // 6) 결과 요약 박스 내부 뱃지들
  const resultDDayBadge = document.getElementById("result-dday-badge");
  if (resultDDayBadge) {
    resultDDayBadge.innerHTML = `<i class="fa-solid fa-flag-checkered mr-1"></i> ${today.getTime() < start.getTime() ? `입대 ${ddayText}` : (today.getTime() > end.getTime() ? "전역 완료 🎖️" : `전역 ${ddayText}`)}`;
  }

  const resultAccumulatedBadge = document.getElementById("result-accumulated-badge");
  if (resultAccumulatedBadge) {
    resultAccumulatedBadge.innerText = `현재까지 모인 목돈: ${accumulatedSavings.toLocaleString("ko-KR")}원 (진행률 ${progressPercent.toFixed(1)}%)`;
  }
}

// 위젯 샘플 미리보기 (체험용 함수)
function presetDDaySample(type) {
  const enlistInput = document.getElementById("enlist-date");
  const dischargeInput = document.getElementById("discharge-date");
  const branchSelect = document.getElementById("branch-select");
  if (!enlistInput || !dischargeInput) return;

  const today = new Date();
  const months = (branchSelect && branchSelect.value !== "custom") ? parseInt(branchSelect.value, 10) || 18 : 18;

  if (type === "half") {
    // 복무 50% 시점: 입대일을 약 (months / 2)개월 전으로 설정
    const halfMonths = Math.floor(months / 2);
    const pastEnlist = new Date(today.getFullYear(), today.getMonth() - halfMonths, today.getDate());
    enlistInput.value = formatLocalDate(pastEnlist);

    const futureDischarge = new Date(pastEnlist.getFullYear(), pastEnlist.getMonth() + months, pastEnlist.getDate() - 1);
    dischargeInput.value = formatLocalDate(futureDischarge);
  } else if (type === "reset") {
    // 오늘 입대 기준으로 초기화
    enlistInput.value = formatLocalDate(today);
    handleBranchChange();
  }

  calculateSavings();
}

// ==========================================
// 4. Supabase Auth 상태 관리 및 모달 제어
// ==========================================
let currentAuthUser = null;
let authModalMode = "login"; // "login" 또는 "signup"

function updateAuthUI(user) {
  currentAuthUser = user;
  const loggedOutBox = document.getElementById("auth-logged-out");
  const loggedInBox = document.getElementById("auth-logged-in");
  const userEmailSpan = document.getElementById("auth-user-email");
  const guestBanner = document.getElementById("ledger-guest-banner");
  const goalsGuestBanner = document.getElementById("goals-guest-banner");
  const goalsLockedView = document.getElementById("goals-locked-view");
  const goalsMainContent = document.getElementById("goals-main-content");

  if (user) {
    if (loggedOutBox) loggedOutBox.classList.add("hidden");
    if (loggedInBox) loggedInBox.classList.remove("hidden");
    if (userEmailSpan) userEmailSpan.innerText = user.email || "군 장병";
    if (guestBanner) guestBanner.classList.add("hidden");
    if (goalsGuestBanner) goalsGuestBanner.classList.add("hidden");
    if (goalsLockedView) goalsLockedView.classList.add("hidden");
    if (goalsMainContent) goalsMainContent.classList.remove("hidden");
  } else {
    if (loggedOutBox) loggedOutBox.classList.remove("hidden");
    if (loggedInBox) loggedInBox.classList.add("hidden");
    if (guestBanner) guestBanner.classList.remove("hidden");
    if (goalsGuestBanner) goalsGuestBanner.classList.remove("hidden");
    if (goalsLockedView) goalsLockedView.classList.remove("hidden");
    if (goalsMainContent) goalsMainContent.classList.add("hidden");
    // 로그아웃 시 이전 사용자의 메모리 목표 캐시 초기화
    goalsList = DEFAULT_GOALS.map(g => ({ ...g }));
  }
}

function openAuthModal(mode = "login") {
  authModalMode = mode;
  toggleAuthMode(mode);
  const modal = document.getElementById("auth-modal");
  if (modal) modal.classList.remove("hidden");
}

function closeAuthModal() {
  const modal = document.getElementById("auth-modal");
  if (modal) modal.classList.add("hidden");
  const msgBox = document.getElementById("auth-msg-box");
  if (msgBox) {
    msgBox.className = "hidden mb-3 p-2.5 rounded-lg text-xs font-medium";
    msgBox.innerText = "";
  }
  const form = document.getElementById("auth-form");
  if (form) form.reset();
}

function toggleAuthMode(mode) {
  authModalMode = mode;
  const tabLogin = document.getElementById("auth-tab-login");
  const tabSignup = document.getElementById("auth-tab-signup");
  const btnText = document.getElementById("auth-btn-text");
  const btnIcon = document.getElementById("auth-btn-icon");
  const footerGuide = document.getElementById("auth-footer-guide");
  const msgBox = document.getElementById("auth-msg-box");

  if (msgBox) msgBox.classList.add("hidden");

  if (mode === "login") {
    if (tabLogin) tabLogin.className = "pb-1 text-emerald-800 border-b-2 border-emerald-700 font-bold";
    if (tabSignup) tabSignup.className = "pb-1 text-slate-400 hover:text-slate-600 font-medium";
    if (btnText) btnText.innerText = "로그인하기";
    if (btnIcon) btnIcon.className = "fa-solid fa-right-to-bracket";
    if (footerGuide) footerGuide.innerHTML = '계정이 없으신가요? <button type="button" onclick="toggleAuthMode(\'signup\')" class="text-emerald-700 font-bold hover:underline">회원가입</button>';
  } else {
    if (tabSignup) tabSignup.className = "pb-1 text-emerald-800 border-b-2 border-emerald-700 font-bold";
    if (tabLogin) tabLogin.className = "pb-1 text-slate-400 hover:text-slate-600 font-medium";
    if (btnText) btnText.innerText = "회원가입 완료하기";
    if (btnIcon) btnIcon.className = "fa-solid fa-user-plus";
    if (footerGuide) footerGuide.innerHTML = '이미 계정이 있으신가요? <button type="button" onclick="toggleAuthMode(\'login\')" class="text-emerald-700 font-bold hover:underline">로그인</button>';
  }
}

async function handleAuthSubmit(event) {
  event.preventDefault();
  const emailInput = document.getElementById("modal-auth-email");
  const passInput = document.getElementById("modal-auth-password");
  const submitBtn = document.getElementById("auth-submit-btn");
  const msgBox = document.getElementById("auth-msg-box");

  const email = emailInput ? emailInput.value.trim() : "";
  const password = passInput ? passInput.value : "";

  if (!email || !password) return;

  const originalBtnHtml = submitBtn.innerHTML;
  submitBtn.disabled = true;
  submitBtn.innerHTML = "<i class='fa-solid fa-spinner fa-spin'></i> 처리 중...";
  msgBox.classList.add("hidden");

  try {
    if (authModalMode === "signup") {
      const result = await dbSignUp(email, password);
      if (result && result.session) {
        msgBox.className = "mb-3 p-2.5 rounded-lg text-xs font-medium bg-emerald-50 text-emerald-800 border border-emerald-200 block";
        msgBox.innerText = "🎉 회원가입 및 로그인이 성공적으로 완료되었습니다!";
        setTimeout(() => {
          closeAuthModal();
        }, 1200);
      } else {
        msgBox.className = "mb-3 p-2.5 rounded-lg text-xs font-medium bg-blue-50 text-blue-800 border border-blue-200 block";
        msgBox.innerText = "회원가입이 완료되었습니다! 바로 로그인해 보세요.";
        setTimeout(() => {
          toggleAuthMode("login");
        }, 1500);
      }
    } else {
      await dbSignIn(email, password);
      msgBox.className = "mb-3 p-2.5 rounded-lg text-xs font-medium bg-emerald-50 text-emerald-800 border border-emerald-200 block";
      msgBox.innerText = "환영합니다! 성공적으로 로그인되었습니다.";
      setTimeout(() => {
        closeAuthModal();
      }, 800);
    }
  } catch (err) {
    msgBox.className = "mb-3 p-2.5 rounded-lg text-xs font-medium bg-rose-50 text-rose-800 border border-rose-200 block";
    msgBox.innerText = "오류: " + (err.message || "인증에 실패했습니다. 이메일/비밀번호를 확인해 주세요.");
  } finally {
    submitBtn.disabled = false;
    submitBtn.innerHTML = originalBtnHtml;
  }
}

async function handleLogout() {
  if (!confirm("정말 로그아웃하시겠습니까?")) return;
  try {
    await dbSignOut();
    alert("로그아웃되었습니다.");
  } catch (err) {
    alert("로그아웃 오류: " + err.message);
  }
}

// ==========================================
// 5. 군 생활 가계부 (Supabase CRUD)
// ==========================================

// 가계부 모달 열기/닫기
function openExpenseModal() {
  if (!currentAuthUser) {
    alert("가계부 지출 내역을 기록하려면 먼저 로그인이 필요합니다.");
    openAuthModal("login");
    return;
  }
  const modal = document.getElementById("expense-modal");
  const dateInput = document.getElementById("modal-expense-date");
  if (dateInput && !dateInput.value) {
    dateInput.value = new Date().toISOString().split("T")[0];
  }
  modal.classList.remove("hidden");
}

function closeExpenseModal() {
  document.getElementById("expense-modal").classList.add("hidden");
  document.getElementById("expense-form").reset();
}

// 지출 내역 DB 등록 처리
async function handleCreateExpense(event) {
  event.preventDefault();
  const date = document.getElementById("modal-expense-date").value;
  const category = document.getElementById("modal-expense-category").value;
  const description = document.getElementById("modal-expense-desc").value.trim();
  const amount = parseInt(document.getElementById("modal-expense-amount").value, 10);

  if (!description || !amount || amount <= 0) {
    alert("내용과 올바른 금액을 입력해 주세요.");
    return;
  }

  const newExpense = {
    expense_date: date,
    category: category,
    description: description,
    amount: amount
  };

  const submitBtn = document.getElementById("modal-submit-btn");
  const originalText = submitBtn.innerHTML;
  submitBtn.disabled = true;
  submitBtn.innerHTML = "<i class='fa-solid fa-spinner fa-spin'></i> 저장 중...";

  try {
    if (typeof dbAddExpense === "function") {
      await dbAddExpense(newExpense);
    } else {
      // 로컬 임시 추가
      newExpense.id = Date.now();
      expensesList.unshift(newExpense);
    }
    closeExpenseModal();
    await loadExpenses();
  } catch (err) {
    alert("Supabase 저장 중 오류가 발생했습니다: " + err.message);
  } finally {
    submitBtn.disabled = false;
    submitBtn.innerHTML = originalText;
  }
}

// 가계부 내역 삭제 처리
async function handleDeleteExpense(id) {
  if (!confirm("이 지출 내역을 정말 삭제하시겠습니까?")) return;

  try {
    if (typeof dbDeleteExpense === "function") {
      await dbDeleteExpense(id);
    } else {
      expensesList = expensesList.filter(item => item.id !== id);
    }
    await loadExpenses();
  } catch (err) {
    alert("삭제 실패: " + err.message);
  }
}

// 가계부 목록 불러오기 & 화면 렌더링
async function loadExpenses() {
  const tbody = document.getElementById("expense-list");
  if (!tbody) return;

  // 비로그인 상태일 때는 로그인 권유 화면 표시
  if (!currentAuthUser) {
    tbody.innerHTML = `<tr><td colspan="5" class="py-8 text-center text-slate-400">
      <i class="fa-solid fa-lock text-slate-300 text-2xl block mb-2"></i>
      로그인하시면 나만의 군 생활 지출 내역을 안전하게 기록하고 보관할 수 있습니다.<br>
      <button onclick="openAuthModal('login')" class="mt-2 text-emerald-700 font-bold hover:underline">로그인하기</button>
    </td></tr>`;
    document.getElementById("ledger-total-amount").innerText = "0원";
    document.getElementById("ledger-top-category").innerText = "-";
    document.getElementById("ledger-item-count").innerText = "0건";
    return;
  }

  let items = [];
  try {
    if (typeof dbGetExpenses === "function") {
      const data = await dbGetExpenses();
      if (Array.isArray(data)) {
        items = data;
        expensesList = data;
      } else {
        items = [];
      }
    } else {
      items = expensesList;
    }
  } catch (err) {
    console.warn("DB 가계부 로드 실패:", err);
    items = [];
  }

  // 통계 계산
  let totalAmount = 0;
  const categoryCounts = {};

  if (!items || items.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="py-8 text-center text-slate-400">등록된 지출 내역이 없습니다. 오른쪽 위 '지출 내역 등록'을 눌러 첫 지출을 기록해보세요!</td></tr>`;
  } else {
    tbody.innerHTML = items.map(item => {
      totalAmount += Number(item.amount);
      categoryCounts[item.category] = (categoryCounts[item.category] || 0) + Number(item.amount);

      let badgeBg = "bg-emerald-100 text-emerald-800";
      if (item.category === "외출/외박") badgeBg = "bg-blue-100 text-blue-800";
      if (item.category === "휴가") badgeBg = "bg-purple-100 text-purple-800";
      if (item.category === "배달/식비") badgeBg = "bg-amber-100 text-amber-800";
      if (item.category === "통신/기타") badgeBg = "bg-slate-200 text-slate-800";

      return `
        <tr class="hover:bg-slate-50 transition">
          <td class="py-2.5 px-3 text-slate-500 font-mono">${item.expense_date}</td>
          <td class="py-2.5 px-3"><span class="${badgeBg} px-2 py-0.5 rounded text-[11px] font-semibold">${item.category}</span></td>
          <td class="py-2.5 px-3 font-medium text-slate-800">${item.description}</td>
          <td class="py-2.5 px-3 text-right font-bold text-slate-900">${Number(item.amount).toLocaleString("ko-KR")}원</td>
          <td class="py-2.5 px-3 text-center">
            <button onclick="handleDeleteExpense(${item.id})" class="text-slate-400 hover:text-rose-500 transition p-1" title="삭제">
              <i class="fa-solid fa-trash-can"></i>
            </button>
          </td>
        </tr>
      `;
    }).join("");
  }

  // 상단 통계 카드 업데이트
  document.getElementById("ledger-total-amount").innerText = totalAmount.toLocaleString("ko-KR") + "원";
  document.getElementById("ledger-item-count").innerText = (items ? items.length : 0) + "건";

  // 최다 지출 카테고리
  let topCategory = "-";
  let maxSpend = 0;
  for (const cat in categoryCounts) {
    if (categoryCounts[cat] > maxSpend) {
      maxSpend = categoryCounts[cat];
      topCategory = cat;
    }
  }
  document.getElementById("ledger-top-category").innerText = topCategory;
}

// ==========================================
// 5. 전역 후 목표 자금 배분 (Supabase 연동)
// ==========================================

function syncGoalTotalFund(grandTotal) {
  const goalFundEl = document.getElementById("goal-total-fund");
  if (goalFundEl) {
    goalFundEl.innerText = grandTotal.toLocaleString("ko-KR") + "원";
  }
  renderGoalsUI();
}

function renderGoalsUI() {
  const container = document.getElementById("goal-items-container");
  if (!container) return;

  const goalsGuestBanner = document.getElementById("goals-guest-banner");
  const goalsLockedView = document.getElementById("goals-locked-view");
  const goalsMainContent = document.getElementById("goals-main-content");

  // 비로그인 상태일 때는 목표 배분 영역 잠금
  if (!currentAuthUser) {
    if (goalsGuestBanner) goalsGuestBanner.classList.remove("hidden");
    if (goalsLockedView) goalsLockedView.classList.remove("hidden");
    if (goalsMainContent) goalsMainContent.classList.add("hidden");
    if (goalsChartInstance) {
      goalsChartInstance.destroy();
      goalsChartInstance = null;
    }
    return;
  }

  if (goalsGuestBanner) goalsGuestBanner.classList.add("hidden");
  if (goalsLockedView) goalsLockedView.classList.add("hidden");
  if (goalsMainContent) goalsMainContent.classList.remove("hidden");

  const totalFund = currentGrandTotal || 20583750;
  let allocatedSum = 0;

  container.innerHTML = goalsList.map((goal, idx) => {
    allocatedSum += Number(goal.allocated_amount);
    const percent = totalFund > 0 ? Math.round((goal.allocated_amount / totalFund) * 100) : 0;

    return `
      <div class="p-4 bg-white border border-slate-200 rounded-xl hover:border-emerald-300 transition space-y-2">
        <div class="flex justify-between items-center">
          <div class="flex items-center space-x-2">
            <span class="text-base">${goal.category_icon || "🎯"}</span>
            <span class="font-bold text-sm text-slate-800">${goal.title}</span>
          </div>
          <div class="text-right flex items-center space-x-2">
            <span id="goal-amount-text-${idx}" onclick="enableInlineGoalEdit(${idx})" title="클릭하여 목표 금액 직접 입력" class="text-xs font-extrabold text-emerald-700 cursor-pointer hover:bg-emerald-50 px-1.5 py-0.5 rounded border border-dashed border-emerald-300/80 transition inline-flex items-center gap-1">${Number(goal.allocated_amount).toLocaleString("ko-KR")}원 (${percent}%) <i class="fa-solid fa-pen text-[9px] opacity-60"></i></span>
            <button onclick="handleDeleteGoal(${idx})" class="text-slate-300 hover:text-rose-500 text-xs p-1" title="목표 삭제">
              <i class="fa-solid fa-xmark"></i>
            </button>
          </div>
        </div>
        
        <!-- 슬라이더로 실시간 금액 조절 -->
        <input type="range" min="0" max="${totalFund}" step="100000" value="${goal.allocated_amount}" 
          class="w-full accent-emerald-600 cursor-pointer h-1.5 bg-slate-100 rounded-lg"
          oninput="handleGoalAmountChange(${idx}, this.value)">
      </div>
    `;
  }).join("");

  // 남은 미배분 자금
  const remainFund = totalFund - allocatedSum;
  const remainEl = document.getElementById("goal-remain-fund");
  if (remainEl) {
    if (remainFund >= 0) {
      remainEl.innerText = remainFund.toLocaleString("ko-KR") + "원 (여유)";
      remainEl.className = "text-base font-bold text-emerald-600";
    } else {
      remainEl.innerText = Math.abs(remainFund).toLocaleString("ko-KR") + "원 초과 ⚠️";
      remainEl.className = "text-base font-bold text-rose-600";
    }
  }

  // 도넛 차트 업데이트
  updateGoalsDonutChart();
}

function handleGoalAmountChange(index, newVal) {
  if (!currentAuthUser) {
    alert("목표 자금 배분을 수정하려면 먼저 로그인이 필요합니다.");
    openAuthModal("login");
    return;
  }
  goalsList[index].allocated_amount = parseInt(newVal, 10) || 0;
  renderGoalsUI();
}

function enableInlineGoalEdit(index) {
  if (!currentAuthUser) {
    alert("목표 자금 배분을 수정하려면 먼저 로그인이 필요합니다.");
    openAuthModal("login");
    return;
  }
  const goal = goalsList[index];
  const textEl = document.getElementById(`goal-amount-text-${index}`);
  if (!goal || !textEl) return;

  const totalFund = currentGrandTotal || 20583750;
  openInlineAmountEditor(textEl, Number(goal.allocated_amount) || 0, {
    min: 0,
    max: Math.max(totalFund * 2, 100000000),
    onCommit: (nextVal) => {
      goalsList[index].allocated_amount = nextVal;
      renderGoalsUI();
    },
    onCancel: () => {
      renderGoalsUI();
    }
  });
}

function handleDeleteGoal(index) {
  if (!currentAuthUser) {
    alert("목표를 삭제하려면 먼저 로그인이 필요합니다.");
    openAuthModal("login");
    return;
  }
  if (goalsList.length <= 1) {
    alert("최소 1개의 목표는 유지해야 합니다.");
    return;
  }
  goalsList.splice(index, 1);
  renderGoalsUI();
}

function openAddGoalModal() {
  if (!currentAuthUser) {
    alert("전역 후 목표를 추가하고 배분하려면 먼저 로그인이 필요합니다.");
    openAuthModal("login");
    return;
  }
  document.getElementById("goal-modal").classList.remove("hidden");
}

function closeAddGoalModal() {
  document.getElementById("goal-modal").classList.add("hidden");
}

function handleCreateGoal(e) {
  e.preventDefault();
  if (!currentAuthUser) {
    alert("목표를 추가하려면 먼저 로그인이 필요합니다.");
    closeAddGoalModal();
    openAuthModal("login");
    return;
  }
  const title = document.getElementById("modal-goal-title").value.trim();
  const icon = document.getElementById("modal-goal-icon").value.trim() || "🎯";
  const amount = parseInt(document.getElementById("modal-goal-amount").value, 10) || 1000000;

  if (!title) return;

  const colors = ["#10b981", "#14b8a6", "#06b6d4", "#6366f1", "#ec4899", "#f59e0b", "#8b5cf6"];
  const randomColor = colors[goalsList.length % colors.length];

  goalsList.push({
    id: Date.now(),
    title: title,
    category_icon: icon,
    allocated_amount: amount,
    color: randomColor
  });

  closeAddGoalModal();
  renderGoalsUI();
}

// 도넛 차트 업데이트
function updateGoalsDonutChart() {
  const ctx = document.getElementById("goalsChart");
  if (!ctx || typeof Chart === "undefined") return;

  const labels = goalsList.map(g => (g.category_icon ? g.category_icon + " " : "") + g.title);
  const data = goalsList.map(g => g.allocated_amount);
  const colors = goalsList.map((g, idx) => {
    const defaultColors = ["#10b981", "#14b8a6", "#06b6d4", "#6366f1", "#f59e0b", "#ec4899"];
    return g.color || defaultColors[idx % defaultColors.length];
  });

  if (goalsChartInstance) {
    goalsChartInstance.destroy();
  }

  goalsChartInstance = new Chart(ctx.getContext("2d"), {
    type: "doughnut",
    data: {
      labels: labels,
      datasets: [{
        data: data,
        backgroundColor: colors,
        borderWidth: 2,
        borderColor: "#ffffff"
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: "bottom",
          labels: { boxWidth: 10, font: { size: 10, family: "Pretendard" } }
        },
        tooltip: {
          callbacks: {
            label: function(ctx) {
              return ctx.label + ": " + Number(ctx.raw).toLocaleString("ko-KR") + "원";
            }
          }
        }
      },
      cutout: "60%"
    }
  });
}

// 목표 설정 Supabase 저장
async function saveCurrentGoalsToDb() {
  if (!currentAuthUser) {
    alert("전역 후 목표 자금 설정을 클라우드에 영구 저장하려면 먼저 로그인이 필요합니다.");
    openAuthModal("login");
    return;
  }

  try {
    if (typeof dbSaveGoals === "function") {
      const payload = goalsList.map(g => ({
        title: g.title,
        allocated_amount: g.allocated_amount,
        category_icon: g.category_icon || "🎯",
        color: g.color || "#10b981"
      }));
      await dbSaveGoals(payload);
      alert("✅ Supabase 클라우드에 나만의 목표 자금 설정이 안전하게 저장되었습니다!");
    } else {
      alert("✅ 로컬에 목표 자금 설정이 저장되었습니다.");
    }
  } catch (err) {
    alert("목표 저장 중 오류가 발생했습니다: " + err.message);
  }
}

// ==========================================
// 6. 초기 실행 및 Auth 상태 연동
// ==========================================
window.addEventListener("DOMContentLoaded", async () => {
  const today = new Date();
  const enlistInput = document.getElementById("enlist-date");
  if (enlistInput && !enlistInput.value) {
    enlistInput.value = formatLocalDate(today);
  }

  setUserRole("soldier");
  updateDDayAndProgress();

  // Supabase Auth 초기화 및 리스너 등록
  try {
    if (typeof initSupabase === "function") {
      initSupabase();
    }

    if (typeof dbGetCurrentUser === "function") {
      const user = await dbGetCurrentUser();
      updateAuthUI(user);
    }

    if (typeof setupAuthListener === "function") {
      setupAuthListener(async (event, user) => {
        console.log("Auth 상태 변경 이벤트:", event, user ? user.email : "로그아웃");
        updateAuthUI(user);
        await loadExpenses();
        if (typeof dbGetGoals === "function") {
          const dbGoals = await dbGetGoals();
          if (dbGoals && dbGoals.length > 0) {
            goalsList = dbGoals;
          }
        }
        renderGoalsUI();
      });
    }

    await loadExpenses();
    if (typeof dbGetGoals === "function") {
      const dbGoals = await dbGetGoals();
      if (dbGoals && dbGoals.length > 0) {
        goalsList = dbGoals;
      }
    }
    renderGoalsUI();
  } catch (e) {
    console.log("초기 로드 오류:", e);
  }
});
