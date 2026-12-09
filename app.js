import { CATEGORIES, STUDY_PLANS, UNITS } from './data/syllabus.js';
import { FORMULAS, GLOSSARY } from './data/glossary.js';
import { STRATEGY_QUESTIONS } from './data/questions-strategy.js';
import { MANAGEMENT_QUESTIONS } from './data/questions-management.js';
import { TECHNOLOGY_QUESTIONS } from './data/questions-technology.js';

const ORIGINAL_QUESTIONS = [
  ...STRATEGY_QUESTIONS,
  ...MANAGEMENT_QUESTIONS,
  ...TECHNOLOGY_QUESTIONS,
];

const ORIGINAL_MAP = new Map(ORIGINAL_QUESTIONS.map((q) => [q.id, q]));
const UNIT_MAP = new Map(UNITS.map((u) => [u.id, u]));
const CHOICE_LABELS = ['ア', 'イ', 'ウ', 'エ'];
const STORAGE_KEY = 'it-passport-dojo-state-v1';

// Dynamic IPA past exam store (loaded on demand from ./data/past-index.json & ./data/past/*.json)
const pastStore = {
  index: [],
  loadedExams: new Map(), // examId -> { examId, title, year, syllabus, leads, questions }
  questionMap: new Map(), // q.id -> question object (with leadObj attached if any)
  indexLoaded: false,
};

async function ensurePastIndex() {
  if (pastStore.indexLoaded) return pastStore.index;
  try {
    const res = await fetch('./data/past-index.json');
    if (res.ok) {
      pastStore.index = await res.json();
    }
  } catch {
    pastStore.index = [];
  }
  pastStore.indexLoaded = true;
  return pastStore.index;
}

async function loadPastExam(examId) {
  if (pastStore.loadedExams.has(examId)) return pastStore.loadedExams.get(examId);
  const res = await fetch(`./data/past/${examId}.json`);
  if (!res.ok) throw new Error(`Failed to load ${examId}`);
  const data = await res.json();
  data.questions.forEach((q) => {
    q.isPast = true;
    if (q.leadId && data.leads && data.leads[q.leadId]) {
      q.leadObj = data.leads[q.leadId];
    }
    pastStore.questionMap.set(q.id, q);
  });
  pastStore.loadedExams.set(examId, data);
  return data;
}

async function loadPastExams(examIds) {
  const unique = [...new Set(examIds)].filter(Boolean);
  const results = await Promise.all(unique.map((id) => loadPastExam(id).catch(() => null)));
  return results.filter(Boolean);
}

function getQuestionById(qId) {
  return ORIGINAL_MAP.get(qId) || pastStore.questionMap.get(qId) || null;
}

function parsePastExamIdFromQId(qId) {
  // Format: ipa-2026r08-q001
  if (!qId || !qId.startsWith('ipa-')) return null;
  const m = qId.match(/^ipa-([^-]+)-q\d+$/);
  return m ? m[1] : null;
}

function isCorrectChoice(q, choiceIdx) {
  if (Array.isArray(q.answers) && q.answers.length > 0) {
    return q.answers.includes(choiceIdx);
  }
  return choiceIdx === q.answer;
}

function formatCorrectLabels(q) {
  const arr = Array.isArray(q.answers) && q.answers.length > 0 ? q.answers : [q.answer];
  return arr.map((i) => CHOICE_LABELS[i]).join('・');
}

// ==================== Utilities ====================
function todayKey() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function addDays(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function diffDays(fromStr, toStr) {
  const [fy, fm, fd] = fromStr.split('-').map(Number);
  const [ty, tm, td] = toStr.split('-').map(Number);
  const a = new Date(fy, fm - 1, fd);
  const b = new Date(ty, tm - 1, td);
  return Math.round((b - a) / 86400000);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function formatTimer(seconds) {
  const s = Math.max(0, seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

// ==================== Persistent State ====================
function defaultState() {
  const today = todayKey();
  return {
    planDays: 45,
    startDate: today,
    examDate: addDays(today, 45),
    theme: 'light',
    fontSize: 'lg', // 'md' | 'lg' | 'xl'
    pastViewMode: 'text', // 'text' | 'image'
    pastZoom: 130, // 100 | 130 | 160
    completedUnits: [],
    questionStats: {},
    dailyLog: {},
    mockHistory: [],
    masteredGlossary: [],
  };
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw);
    return { ...defaultState(), ...parsed };
  } catch {
    return defaultState();
  }
}

let state = loadState();

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    showToast('保存領域がいっぱいです。バックアップをおすすめします。');
  }
}

// ==================== Runtime Session State ====================
const ui = {
  tab: 'home',
  loadingMsg: null,
  lessonFilter: 'all',
  activeUnitId: null,
  practiceSource: 'past', // 'past' | 'original'
  pastExamPick: 'latest5',
  pastCatPick: 'all',
  pastCountPick: '10',
  pastKeyword: '',
  glossaryView: 'terms',
  glossaryCategory: 'all',
  glossaryQuery: '',
  glossaryMask: false,
  glossaryUnmasteredOnly: false,
  revealedGlossaryIds: new Set(),
  mockMode: 'mini', // 'mini' | 'full' | 'exam'
  mockExamPick: '2026r08',
  practice: null,
  mock: null,
  mockTimerId: null,
  mockResult: null,
  mockShowNavigator: false,
};

// ==================== Analytics & SRS ====================
function getTotalQuestionPoolCount() {
  const pastCount = pastStore.index.reduce((acc, e) => acc + (e.count || 0), 0);
  return ORIGINAL_QUESTIONS.length + pastCount;
}

function getStudyDayNumber() {
  const elapsed = diffDays(state.startDate, todayKey()) + 1;
  return Math.max(1, elapsed);
}

function getDaysUntilExam() {
  const target = state.examDate || addDays(state.startDate, state.planDays);
  return diffDays(todayKey(), target);
}

function getStreakDays() {
  let streak = 0;
  let cursor = todayKey();
  const todayCount = state.dailyLog[cursor]?.answered || 0;
  if (todayCount === 0) {
    cursor = addDays(cursor, -1);
  }
  while ((state.dailyLog[cursor]?.answered || 0) > 0) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

function getDueReviewIds() {
  const today = todayKey();
  return Object.entries(state.questionStats)
    .filter(([, st]) => {
      if (!st || !st.attempts) return false;
      if (st.needsReview || st.unsure) return true;
      return Boolean(st.nextReview && st.nextReview <= today);
    })
    .map(([id]) => id);
}

function recordAnswer(q, isCorrect, unsure = false) {
  const qId = q.id;
  const today = todayKey();
  const prev = state.questionStats[qId] || {
    attempts: 0,
    correct: 0,
    streak: 0,
    nextReview: today,
    unsure: false,
    needsReview: false,
    lastAnswered: null,
    category: q.category,
  };

  const intervals = [1, 3, 7, 14, 30];
  let streak = prev.streak;
  let nextReview = today;
  let needsReview = false;

  if (!isCorrect) {
    streak = 0;
    nextReview = addDays(today, 1);
    needsReview = true;
  } else if (unsure) {
    streak = Math.max(0, streak);
    nextReview = addDays(today, 1);
    needsReview = true;
  } else {
    streak += 1;
    const days = intervals[Math.min(streak - 1, intervals.length - 1)];
    nextReview = addDays(today, days);
    needsReview = false;
  }

  state.questionStats[qId] = {
    attempts: prev.attempts + 1,
    correct: prev.correct + (isCorrect ? 1 : 0),
    streak,
    nextReview,
    unsure,
    needsReview,
    lastAnswered: today,
    lastResult: isCorrect,
    category: q.category || prev.category || 'technology',
  };

  const day = state.dailyLog[today] || { answered: 0, correct: 0 };
  day.answered += 1;
  if (isCorrect) day.correct += 1;
  state.dailyLog[today] = day;
  saveState();
}

function toggleUnsure(qId) {
  const st = state.questionStats[qId];
  if (!st) return;
  st.unsure = !st.unsure;
  if (st.unsure) {
    st.needsReview = true;
    st.nextReview = addDays(todayKey(), 1);
  }
  saveState();
}

function getCategoryStats(catId) {
  let attempted = 0;
  let recentCorrect = 0;

  for (const [qId, st] of Object.entries(state.questionStats)) {
    if (!st || !st.attempts) continue;
    const cat = st.category || ORIGINAL_MAP.get(qId)?.category || pastStore.questionMap.get(qId)?.category;
    if (cat !== catId) continue;
    attempted += 1;
    if (st.lastResult) recentCorrect += 1;
  }

  const accuracy = attempted > 0 ? recentCorrect / attempted : 0;
  const confidenceWeight = Math.min(1, attempted / 15);
  const projectedScore = Math.round(accuracy * 1000 * (0.45 + 0.55 * confidenceWeight));

  return {
    attempted,
    accuracy: Math.round(accuracy * 100),
    projectedScore,
  };
}

function getOverallProjection() {
  const st = getCategoryStats('strategy');
  const mg = getCategoryStats('management');
  const tc = getCategoryStats('technology');
  const totalAttempted = st.attempted + mg.attempted + tc.attempted;
  const weighted = Math.round(
    st.projectedScore * 0.35 + mg.projectedScore * 0.2 + tc.projectedScore * 0.45
  );
  const passReady =
    totalAttempted >= 30 &&
    weighted >= 600 &&
    st.projectedScore >= 300 &&
    mg.projectedScore >= 300 &&
    tc.projectedScore >= 300;
  return { st, mg, tc, totalAttempted, weighted, passReady };
}

function getNextRecommendedUnit() {
  return UNITS.find((u) => !state.completedUnits.includes(u.id)) || UNITS[0];
}

function getCurrentPhaseIndex() {
  const plan = STUDY_PLANS[state.planDays] || STUDY_PLANS[45];
  const day = getStudyDayNumber();
  const ratio = day / plan.days;
  if (ratio <= 0.27) return 0;
  if (ratio <= 0.45) return 1;
  if (ratio <= 0.76) return 2;
  return 3;
}

function getExamIdsByScope(scope) {
  const idx = pastStore.index;
  if (scope === 'latest5') return idx.slice(0, 5).map((e) => e.examId);
  if (scope === 'reiwa') return idx.filter((e) => e.year >= 2019 && e.examId !== '2019h31h').map((e) => e.examId);
  if (scope === 'all29') return idx.map((e) => e.examId);
  return [scope];
}

async function resolveQuestionsByIds(ids) {
  const neededExams = new Set();
  for (const id of ids) {
    if (!getQuestionById(id)) {
      const eid = parsePastExamIdFromQId(id);
      if (eid) neededExams.add(eid);
    }
  }
  if (neededExams.size > 0) {
    await loadPastExams([...neededExams]);
  }
  return ids.map((id) => getQuestionById(id)).filter(Boolean);
}

async function startRecommendedSession(count) {
  ui.loadingMsg = 'おすすめ問題セットを編成中...';
  render();

  await ensurePastIndex();
  const dueIds = shuffle(getDueReviewIds()).slice(0, Math.ceil(count / 2));
  const selected = await resolveQuestionsByIds(dueIds);
  const used = new Set(selected.map((q) => q.id));

  // Pull fresh questions from latest 5 years (v6 syllabus) + current phase category
  const phaseIdx = getCurrentPhaseIndex();
  const plan = STUDY_PLANS[state.planDays] || STUDY_PLANS[45];
  const focus = plan.phases[phaseIdx]?.focus || 'all';

  let pool = [];
  if (pastStore.index.length > 0) {
    const latestIds = pastStore.index.slice(0, 5).map((e) => e.examId);
    const exams = await loadPastExams(latestIds);
    pool = exams.flatMap((e) => e.questions);
  }
  pool = [...pool, ...ORIGINAL_QUESTIONS];

  const unseenFocus = shuffle(
    pool.filter((q) => !used.has(q.id) && !state.questionStats[q.id] && (focus === 'all' || q.category === focus))
  );
  for (const q of unseenFocus) {
    if (selected.length >= count) break;
    selected.push(q);
    used.add(q.id);
  }

  const unseenAny = shuffle(pool.filter((q) => !used.has(q.id) && !state.questionStats[q.id]));
  for (const q of unseenAny) {
    if (selected.length >= count) break;
    selected.push(q);
    used.add(q.id);
  }

  const fallback = shuffle(pool.filter((q) => !used.has(q.id)));
  for (const q of fallback) {
    if (selected.length >= count) break;
    selected.push(q);
    used.add(q.id);
  }

  ui.loadingMsg = null;
  startPractice(`今日のおすすめ ${selected.length}問`, selected);
}

// ==================== Toast & Theme ====================
let toastTimer = null;
function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.hidden = true;
  }, 2600);
}

function applyTheme() {
  document.documentElement.dataset.theme = state.theme;
  const icon = document.getElementById('themeIcon');
  if (icon) icon.textContent = state.theme === 'dark' ? '☀' : '☽';
}

function applyFontSize() {
  const size = ['md', 'lg', 'xl'].includes(state.fontSize) ? state.fontSize : 'lg';
  document.documentElement.dataset.fontSize = size;
  const labelEl = document.getElementById('fontSizeLabel');
  if (labelEl) {
    labelEl.textContent = size === 'xl' ? 'あ 特大' : size === 'lg' ? 'あ 大' : 'あ 標準';
  }
}

function applyPastZoom() {
  const zoom = [100, 130, 160].includes(Number(state.pastZoom)) ? Number(state.pastZoom) : 130;
  document.documentElement.style.setProperty('--past-zoom', `${zoom}%`);
}

function hasVisualDiagramHint(ocrText) {
  if (!ocrText) return true;
  return /(表のとおり|表のように|次の表|下表|図のとおり|図のように|次の図|下図|流れ図|アローダイアグラム|ベン図|グラフ|ワークシート|セル\s*[A-Z]\d|E-R図|DFD|関係スキーマ|論理回路)/.test(ocrText);
}

function formatOcrTextForReading(raw) {
  if (!raw) return '';
  const lines = raw
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const out = [];
  for (const line of lines) {
    const isChoice = /^[アイウエ]([\s．\.]|[^\u3040-\u309F])/.test(line) && line.length >= 2;
    const isHeading = /^(〔|\[|問\d|間\d|[a-e]\s|・|①|②|③|④)/.test(line);
    if (out.length === 0) {
      out.push(line);
    } else if (isChoice || isHeading) {
      out.push('\n' + line);
    } else {
      const prev = out[out.length - 1];
      if (/[。？?：:）)」』]$/.test(prev) || prev.length < 18) {
        out.push('\n' + line);
      } else {
        out[out.length - 1] = prev + line;
      }
    }
  }
  return out.join('').replace(/\n{3,}/g, '\n\n').trim();
}

// ==================== Navigation ====================
function setTab(tab) {
  if (ui.mock && !ui.mock.finished && tab !== 'mock') {
    const ok = window.confirm('模擬試験の途中です。中断して別の画面へ移動しますか？（途中経過は破棄されます）');
    if (!ok) return;
    stopMockTimer();
    ui.mock = null;
  }
  ui.tab = tab;
  if (tab !== 'lessons') ui.activeUnitId = null;
  render();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function updateNavActive() {
  document.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.tab === ui.tab);
  });
}

// ==================== View: Home Dashboard ====================
function renderHome() {
  const plan = STUDY_PLANS[state.planDays] || STUDY_PLANS[45];
  const dayNum = getStudyDayNumber();
  const daysLeft = getDaysUntilExam();
  const streak = getStreakDays();
  const todayStats = state.dailyLog[todayKey()] || { answered: 0, correct: 0 };
  const dueCount = getDueReviewIds().length;
  const nextUnit = getNextRecommendedUnit();
  const proj = getOverallProjection();
  const currentPhase = getCurrentPhaseIndex();
  const completedCount = state.completedUnits.length;
  const totalPool = getTotalQuestionPoolCount();
  const pastExamCount = pastStore.index.length;

  const daysLeftText = daysLeft > 0 ? `あと${daysLeft}日` : daysLeft === 0 ? '今日が本番' : '目標日超過';
  const dailyGoalPct = Math.min(100, Math.round((todayStats.answered / plan.dailyQuestions) * 100));

  const renderCategoryBar = (catKey, stats) => {
    const cat = CATEGORIES[catKey];
    const width = Math.min(100, Math.round((stats.projectedScore / 1000) * 100));
    const note =
      stats.attempted >= 5 && stats.projectedScore < 300
        ? '（足切り注意）'
        : stats.projectedScore >= 600
          ? '（合格圏）'
          : '';
    return `
      <div class="bar-row">
        <div class="bar-meta">
          <span><strong>${cat.shortName}</strong> <span class="muted">解答 ${stats.attempted}問・正答率 ${stats.accuracy}%</span></span>
          <span class="tabular"><strong>${stats.projectedScore}点</strong> <span class="muted">${note}</span></span>
        </div>
        <div class="bar-track" aria-label="${cat.name} 予測スコア ${stats.projectedScore}点">
          <div class="bar-fill" style="width:${width}%; background-color: var(${cat.colorVar});"></div>
          <div class="bar-pass-marker" style="left: 30%;" title="分野別足切りライン 300点"></div>
          <div class="bar-pass-marker" style="left: 60%;" title="総合合格目安 600点"></div>
        </div>
      </div>
    `;
  };

  return `
    <div class="stack-lg">
      <div class="page-header">
        <div>
          <h1 class="page-title">今日の合格ワークベンチ</h1>
          <p class="page-sub">${escapeHtml(plan.label)}（${dayNum}日目・1日目安 ${plan.dailyMinutes}）。IPA公式過去問 ${pastExamCount}回分＋オリジナル基礎の計${totalPool.toLocaleString()}問を収録しています。</p>
        </div>
        <div class="segmented" role="tablist" aria-label="学習コース切替">
          ${[30, 45, 60]
            .map(
              (d) => `
              <button type="button" class="segmented-item ${state.planDays === d ? 'is-active' : ''}" data-action="set-plan" data-days="${d}">
                ${d}日コース
              </button>`
            )
            .join('')}
        </div>
      </div>

      <section class="dashboard-top">
        <div class="today-focus">
          <div>
            <h2 class="section-heading" style="color:#fff;">今日のおすすめ演習を始める</h2>
            <p class="muted-on-dark" style="margin:0;">
              ${
                dueCount > 0
                  ? `復習期限の問題が${dueCount}問あります。復習と最新シラバス過去問（令和4〜8年度）を組み合わせた${plan.dailyQuestions}問セットで定着させましょう。`
                  : `最新シラバス公式過去問（令和4〜8年度）の未解答問題から${plan.dailyQuestions}問を自動編成します。`
              }
            </p>
          </div>
          <button type="button" class="btn-on-dark" data-action="start-recommended">
            今日のおすすめ ${plan.dailyQuestions}問を解く
          </button>
          <div class="today-metrics tabular">
            <div>
              <div class="metric-value">${todayStats.answered} / ${plan.dailyQuestions}問</div>
              <div class="metric-label">今日の演習（${dailyGoalPct}%）</div>
            </div>
            <div>
              <div class="metric-value">${streak}日</div>
              <div class="metric-label">連続学習</div>
            </div>
            <div>
              <div class="metric-value">${daysLeftText}</div>
              <div class="metric-label">目標日まで</div>
            </div>
          </div>
        </div>

        <div class="panel stack-md">
          <div class="score-header">
            <div>
              <h2 class="section-heading" style="margin-bottom:2px;">合格ライン到達予測</h2>
              <p class="small-text muted" style="margin:0;">合格基準：総合600点以上 かつ 全分野300点以上</p>
            </div>
            <div class="tabular">
              <span class="score-big">${proj.weighted}</span>
              <span class="score-max">/ 1000点</span>
            </div>
          </div>
          <div class="stack-sm">
            ${renderCategoryBar('strategy', proj.st)}
            ${renderCategoryBar('management', proj.mg)}
            ${renderCategoryBar('technology', proj.tc)}
          </div>
          <p class="small-text muted" style="margin:0;">
            ${
              proj.totalAttempted < 25
                ? `まずは25問以上解くと予測スコアの精度が上がります（現在 ${proj.totalAttempted.toLocaleString()} / ${totalPool.toLocaleString()}問 解答済み）。`
                : proj.passReady
                  ? `全分野とも足切りを超え、合格圏に入っています（解答済 ${proj.totalAttempted.toLocaleString()}問）。本番模試で時間配分を確認しましょう。`
                  : `縦の目盛りは300点（足切り）と600点（合格目安）です（解答済 ${proj.totalAttempted.toLocaleString()}問）。低い分野から優先的に伸ばしましょう。`
            }
          </p>
        </div>
      </section>

      <section class="panel">
        <h2 class="section-heading">今日の3ステップ</h2>
        <ul class="task-list">
          <li class="task-row">
            <div class="task-info">
              <p class="task-title">3分要点レッスンを読む：${escapeHtml(nextUnit.title)}</p>
              <p class="task-desc">講義の完了 ${completedCount} / ${UNITS.length}単元（読了目安 約${nextUnit.readMinutes}分）</p>
            </div>
            <button type="button" class="btn-secondary" data-action="open-unit" data-unit="${nextUnit.id}">
              講義を開く
            </button>
          </li>
          <li class="task-row">
            <div class="task-info">
              <p class="task-title">忘却曲線・復習キューを片付ける</p>
              <p class="task-desc">${
                dueCount > 0
                  ? `間違えた問題・あやふや問題が ${dueCount}問 溜まっています。記憶が薄れる前にリベンジしましょう。`
                  : '現在、期限到来の復習問題はありません。素晴らしいペースです。'
              }</p>
            </div>
            <button type="button" class="btn-secondary" data-action="start-review" ${dueCount === 0 ? 'disabled' : ''}>
              復習する（${dueCount}問）
            </button>
          </li>
          <li class="task-row">
            <div class="task-info">
              <p class="task-title">本番CBT形式の過去問模試で実力チェック</p>
              <p class="task-desc">${
                state.mockHistory.length > 0
                  ? `直近の模試スコア：${state.mockHistory[0].totalScore}点（${state.mockHistory[0].passed ? '合格判定' : 'あと一歩'}）`
                  : '最新年度の本番100問模試やミニ25問模試で時間感覚を養いましょう。'
              }</p>
            </div>
            <button type="button" class="btn-secondary" data-action="goto-tab" data-target="mock">
              模試へ進む
            </button>
          </li>
        </ul>
      </section>

      <section class="panel">
        <div class="score-header" style="margin-bottom: 14px;">
          <div>
            <h2 class="section-heading" style="margin-bottom:4px;">${plan.days}日間 合格ロードマップ</h2>
            <p class="small-text muted" style="margin:0;">${escapeHtml(plan.summary)}</p>
          </div>
          <button type="button" class="text-action" data-action="open-settings">受験日を変更</button>
        </div>
        <div class="phase-grid">
          ${plan.phases
            .map(
              (ph, idx) => `
              <div class="phase-item ${idx === currentPhase ? 'is-current' : ''}">
                <p class="phase-range">${escapeHtml(ph.range)}${idx === currentPhase ? '（現在）' : ''}</p>
                <p class="phase-title">${escapeHtml(ph.title)}</p>
                <p class="phase-detail">${escapeHtml(ph.detail)}</p>
              </div>`
            )
            .join('')}
        </div>
      </section>
    </div>
  `;
}

// ==================== View: Lessons ====================
function renderLessons() {
  if (ui.activeUnitId) {
    return renderUnitDetail(ui.activeUnitId);
  }

  const filtered =
    ui.lessonFilter === 'all'
      ? UNITS
      : UNITS.filter((u) => u.category === ui.lessonFilter);

  return `
    <div class="stack-lg">
      <div class="page-header">
        <div>
          <h1 class="page-title">3分要点レッスン</h1>
          <p class="page-sub">全18単元。過去問に入る前に各単元のイメージとひっかけ注意点を読んでおくと、初見でも解ける問題が一気に増えます。</p>
        </div>
        <div class="segmented" role="tablist" aria-label="分野フィルタ">
          ${[
            ['all', `すべて (${UNITS.length})`],
            ['strategy', 'ストラテジ (6)'],
            ['management', 'マネジメント (4)'],
            ['technology', 'テクノロジ (8)'],
          ]
            .map(
              ([id, label]) => `
              <button type="button" class="segmented-item ${ui.lessonFilter === id ? 'is-active' : ''}" data-action="filter-lessons" data-cat="${id}">
                ${label}
              </button>`
            )
            .join('')}
        </div>
      </div>

      <div class="unit-list">
        ${filtered
          .map((u) => {
            const done = state.completedUnits.includes(u.id);
            const cat = CATEGORIES[u.category];
            const qs = ORIGINAL_QUESTIONS.filter((q) => q.unitId === u.id);
            const solved = qs.filter((q) => state.questionStats[q.id]?.attempts > 0).length;
            return `
              <button type="button" class="unit-row cat-${u.category}" data-action="open-unit" data-unit="${u.id}">
                <div class="task-info">
                  <p class="task-title">${escapeHtml(u.title)}</p>
                  <p class="task-desc">${escapeHtml(cat.shortName)}・約${u.readMinutes}分・基礎演習 ${solved}/${qs.length}問解答</p>
                </div>
                <span class="unit-status ${done ? 'is-done' : 'muted'}">
                  ${done ? '✓ 読了' : '読む →'}
                </span>
              </button>
            `;
          })
          .join('')}
      </div>
    </div>
  `;
}

function renderUnitDetail(unitId) {
  const unit = UNIT_MAP.get(unitId);
  if (!unit) return renderLessons();
  const cat = CATEGORIES[unit.category];
  const done = state.completedUnits.includes(unit.id);
  const unitQuestions = ORIGINAL_QUESTIONS.filter((q) => q.unitId === unit.id);
  const idx = UNITS.findIndex((u) => u.id === unit.id);
  const nextUnit = UNITS[idx + 1];

  return `
    <article class="lesson-article stack-lg">
      <div>
        <button type="button" class="text-action" data-action="close-unit">← 単元一覧へ戻る</button>
        <h1 class="page-title" style="margin-top:8px;">${escapeHtml(unit.title)}</h1>
        <p class="page-sub">${escapeHtml(cat.name)}・読了目安 約${unit.readMinutes}分・基礎確認問題 ${unitQuestions.length}問</p>
      </div>

      <div class="panel stack-md">
        <div>
          <h2 class="section-heading">ひとことでイメージする</h2>
          <div class="lesson-callout">
            <p style="margin:0;">${escapeHtml(unit.analogy)}</p>
          </div>
        </div>

        <div>
          <h2 class="section-heading">試験に出る要点まとめ</h2>
          <ul class="lesson-points">
            ${unit.keyPoints.map((pt) => `<li>${escapeHtml(pt)}</li>`).join('')}
          </ul>
        </div>

        ${
          unit.comparison
            ? `
            <div>
              <h2 class="section-heading">混同しやすい用語の整理</h2>
              <div class="data-table-wrap">
                <table class="data-table">
                  <thead>
                    <tr>${unit.comparison.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr>
                  </thead>
                  <tbody>
                    ${unit.comparison.rows
                      .map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`)
                      .join('')}
                  </tbody>
                </table>
              </div>
            </div>`
            : ''
        }

        <div>
          <h2 class="section-heading">本番でひっかかりやすい注意点</h2>
          <div class="lesson-trap">
            <p style="margin:0;">${escapeHtml(unit.examTrap)}</p>
          </div>
        </div>

        <hr class="divider">

        <div class="quiz-footer" style="margin-top:0;">
          <button type="button" class="btn-secondary" data-action="toggle-unit-done" data-unit="${unit.id}">
            ${done ? '✓ 読了済み（未読に戻す）' : 'この単元を読了にする'}
          </button>
          <div style="display:flex; gap:10px; flex-wrap:wrap;">
            ${
              nextUnit
                ? `<button type="button" class="btn-secondary" data-action="open-unit" data-unit="${nextUnit.id}">次の講義へ</button>`
                : ''
            }
            <button type="button" class="btn-primary" data-action="practice-unit" data-unit="${unit.id}">
              この単元の基礎問題を解く（${unitQuestions.length}問）
            </button>
          </div>
        </div>
      </div>
    </article>
  `;
}

// ==================== View: Practice ====================
function startPractice(title, questions) {
  if (!questions || questions.length === 0) {
    showToast('該当する問題がありません。');
    return;
  }
  ui.tab = 'practice';
  ui.practice = {
    title,
    questions,
    index: 0,
    selected: null,
    results: [],
    finished: false,
  };
  render();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function renderPractice() {
  if (ui.practice) {
    return ui.practice.finished ? renderPracticeSummary() : renderPracticeQuestion();
  }

  const dueCount = getDueReviewIds().length;
  const pastTotal = pastStore.index.reduce((a, e) => a + (e.count || 0), 0);
  const explainedTotal = pastStore.index.reduce((a, e) => a + (e.explained || 0), 0);

  return `
    <div class="stack-lg">
      <div class="page-header">
        <div>
          <h1 class="page-title">過去問＆基礎トレーニング</h1>
          <p class="page-sub">IPA公式過去問 ${pastStore.index.length}回分（${pastTotal.toLocaleString()}問・解説付 ${explainedTotal.toLocaleString()}問）＋オリジナル基礎120問を収録。</p>
        </div>
        <div class="segmented" role="tablist" aria-label="問題ソース切替">
          <button type="button" class="segmented-item ${ui.practiceSource === 'past' ? 'is-active' : ''}" data-action="set-practice-source" data-src="past">
            IPA公式過去問（${pastTotal.toLocaleString()}問）
          </button>
          <button type="button" class="segmented-item ${ui.practiceSource === 'original' ? 'is-active' : ''}" data-action="set-practice-source" data-src="original">
            オリジナル基礎（120問）
          </button>
        </div>
      </div>

      ${
        ui.practiceSource === 'past'
          ? renderPastPracticeMenu(dueCount, pastTotal)
          : renderOriginalPracticeMenu(dueCount)
      }
    </div>
  `;
}

function renderPastPracticeMenu(dueCount, pastTotal) {
  return `
    <div class="stack-lg">
      <div class="mode-list">
        <button type="button" class="mode-card" data-action="start-past-preset" data-scope="latest5" data-count="10">
          <div>
            <h2 class="section-heading" style="margin-bottom:6px;">最新シラバス過去問 10問（おすすめ）</h2>
            <p class="small-text muted" style="margin:0;">令和4〜8年度（500問）から未解答優先で出題。生成AIや最新法務を含む現行傾向を最短で攻略します。</p>
          </div>
          <span class="text-action">すぐ始める →</span>
        </button>

        <button type="button" class="mode-card" data-action="start-review">
          <div>
            <h2 class="section-heading" style="margin-bottom:6px;">忘却曲線・復習キュー（${dueCount}問）</h2>
            <p class="small-text muted" style="margin:0;">過去問・オリジナル基礎で間違えた問題や「あやふや」チェックを付けた問題を集中的に復習します。</p>
          </div>
          <span class="text-action">${dueCount > 0 ? '復習を始める →' : '現在キューは空です'}</span>
        </button>

        <button type="button" class="mode-card" data-action="start-past-preset" data-scope="all29" data-count="10">
          <div>
            <h2 class="section-heading" style="margin-bottom:6px;">全29回ミックス 10問（${pastTotal.toLocaleString()}問）</h2>
            <p class="small-text muted" style="margin:0;">平成21年春〜令和8年度の全2,900問からランダムに出題。圧倒的な演習量で知識を盤石にします。</p>
          </div>
          <span class="text-action">ランダム挑戦 →</span>
        </button>

        <button type="button" class="mode-card" data-action="start-past-preset" data-scope="2026r08" data-count="100">
          <div>
            <h2 class="section-heading" style="margin-bottom:6px;">最新 令和8年度 公開問題（100問通し）</h2>
            <p class="small-text muted" style="margin:0;">最新のIPA公開問題100問を問1から順に解説つきで解き進めます。</p>
          </div>
          <span class="text-action">問1から解く →</span>
        </button>
      </div>

      <section class="panel stack-md">
        <div>
          <h2 class="section-heading" style="margin-bottom:4px;">年度・分野・キーワードで細かく選ぶ</h2>
          <p class="small-text muted" style="margin:0;">全29回（平成21年春〜令和8年度）のどの回も1問目から通し演習・ランダム演習・キーワード抽出ができます。</p>
        </div>

        <div class="past-picker-grid">
          <select class="field-select" id="pastExamPick" aria-label="対象年度を選択">
            <option value="latest5" ${ui.pastExamPick === 'latest5' ? 'selected' : ''}>最新5年まとめ（令和4〜8年度・500問）</option>
            <option value="reiwa" ${ui.pastExamPick === 'reiwa' ? 'selected' : ''}>令和すべて（令和元〜8年度・800問）</option>
            <option value="all29" ${ui.pastExamPick === 'all29' ? 'selected' : ''}>全29回すべて（平成21〜令和8・2,900問）</option>
            ${pastStore.index
              .map(
                (e) =>
                  `<option value="${e.examId}" ${ui.pastExamPick === e.examId ? 'selected' : ''}>${escapeHtml(e.title)}（${e.count}問）</option>`
              )
              .join('')}
          </select>

          <select class="field-select" id="pastCatPick" aria-label="分野を選択">
            <option value="all" ${ui.pastCatPick === 'all' ? 'selected' : ''}>全分野</option>
            <option value="strategy" ${ui.pastCatPick === 'strategy' ? 'selected' : ''}>ストラテジ系のみ</option>
            <option value="management" ${ui.pastCatPick === 'management' ? 'selected' : ''}>マネジメント系のみ</option>
            <option value="technology" ${ui.pastCatPick === 'technology' ? 'selected' : ''}>テクノロジ系のみ</option>
          </select>

          <select class="field-select" id="pastCountPick" aria-label="出題数を選択">
            <option value="10" ${ui.pastCountPick === '10' ? 'selected' : ''}>10問（ランダム）</option>
            <option value="20" ${ui.pastCountPick === '20' ? 'selected' : ''}>20問（ランダム）</option>
            <option value="50" ${ui.pastCountPick === '50' ? 'selected' : ''}>50問（ランダム）</option>
            <option value="all_seq" ${ui.pastCountPick === 'all_seq' ? 'selected' : ''}>全問（問番号順）</option>
          </select>
        </div>

        <div>
          <input type="search" class="field-input" id="pastKeywordInput" value="${escapeHtml(ui.pastKeyword)}" placeholder="任意：キーワードで絞り込む（例：生成AI、損益分岐点、SQL、ランサムウェア、暗号）" aria-label="過去問キーワード検索">
        </div>

        <div>
          <button type="button" class="btn-primary" data-action="start-past-custom">この条件で過去問を開始</button>
        </div>
      </section>
    </div>
  `;
}

function renderOriginalPracticeMenu(dueCount) {
  const calcCount = ORIGINAL_QUESTIONS.filter((q) => q.tags.includes('計算') || q.tags.includes('疑似言語')).length;
  const latestCount = ORIGINAL_QUESTIONS.filter((q) => q.tags.includes('生成AI') || q.tags.includes('セキュリティ') || q.tags.includes('最新')).length;

  return `
    <div class="mode-list">
      <button type="button" class="mode-card" data-action="start-orig-quick">
        <div>
          <h2 class="section-heading" style="margin-bottom:6px;">オリジナル基礎 10問ミックス</h2>
          <p class="small-text muted" style="margin:0;">全4選択肢ごとの丁寧な解説つき。初学者が用語の土台を固めるのに最適です。</p>
        </div>
        <span class="text-action">すぐ始める →</span>
      </button>

      <button type="button" class="mode-card" data-action="start-review">
        <div>
          <h2 class="section-heading" style="margin-bottom:6px;">忘却曲線・復習キュー（${dueCount}問）</h2>
          <p class="small-text muted" style="margin:0;">過去に間違えた問題・あやふや問題だけを集中的にリベンジします。</p>
        </div>
        <span class="text-action">${dueCount > 0 ? '復習を始める →' : '現在キューは空です'}</span>
      </button>

      <button type="button" class="mode-card" data-action="start-calc">
        <div>
          <h2 class="section-heading" style="margin-bottom:6px;">計算・疑似言語 特訓（${calcCount}問）</h2>
          <p class="small-text muted" style="margin:0;">損益分岐点・稼働率・クリティカルパス・2進数・伝送時間・疑似言語トレースを攻略。</p>
        </div>
        <span class="text-action">計算を攻略する →</span>
      </button>

      <button type="button" class="mode-card" data-action="start-latest">
        <div>
          <h2 class="section-heading" style="margin-bottom:6px;">生成AI・セキュリティ重点（${latestCount}問）</h2>
          <p class="small-text muted" style="margin:0;">最新シラバスの頻出テーマ（RAG・ハルシネーション・ゼロトラスト・暗号）を集中演習。</p>
        </div>
        <span class="text-action">重点演習を始める →</span>
      </button>

      <div class="panel" style="grid-column: 1 / -1; display:flex; flex-direction:column; gap:14px;">
        <div>
          <h2 class="section-heading" style="margin-bottom:6px;">単元を選んで基礎演習</h2>
          <select class="field-select" id="practiceUnitSelect" aria-label="分野または単元を選択">
            <option value="cat:strategy">ストラテジ系 すべて（42問）</option>
            <option value="cat:management">マネジメント系 すべて（24問）</option>
            <option value="cat:technology">テクノロジ系 すべて（54問）</option>
            ${UNITS.map((u) => {
              const n = ORIGINAL_QUESTIONS.filter((q) => q.unitId === u.id).length;
              return `<option value="unit:${u.id}">${escapeHtml(CATEGORIES[u.category].shortName)}：${escapeHtml(u.title)}（${n}問）</option>`;
            }).join('')}
          </select>
        </div>
        <button type="button" class="btn-primary" data-action="start-selected-scope" style="align-self:flex-start;">
          選んだ範囲で開始
        </button>
      </div>
    </div>
  `;
}

function renderQuestionBodyHtml(q) {
  if (q.isPast) {
    const mode = state.pastViewMode === 'image' ? 'image' : 'text';
    const zoom = Number(state.pastZoom) || 130;
    const needsDiagram = hasVisualDiagramHint(q.ocrText);

    const toolbar = `
      <div class="past-toolbar">
        <div class="segmented" role="tablist" aria-label="問題表示形式">
          <button type="button" class="segmented-item ${mode === 'text' ? 'is-active' : ''}" data-action="set-past-view" data-mode="text">大きな文字</button>
          <button type="button" class="segmented-item ${mode === 'image' ? 'is-active' : ''}" data-action="set-past-view" data-mode="image">公式画像</button>
        </div>
        ${
          mode === 'image' || needsDiagram
            ? `
            <div class="segmented" role="tablist" aria-label="画像拡大率">
              ${[100, 130, 160]
                .map(
                  (z) =>
                    `<button type="button" class="segmented-item ${zoom === z ? 'is-active' : ''}" data-action="set-past-zoom" data-zoom="${z}">${z}%</button>`
                )
                .join('')}
            </div>`
            : ''
        }
      </div>
    `;

    const leadHtml = q.leadObj
      ? `
        <details class="lead-details" open>
          <summary>中問の共通問題文（${escapeHtml(q.leadObj.range)}）を開く／閉じる</summary>
          ${
            mode === 'text' && q.leadObj.text
              ? `<div class="past-text-box" style="margin:10px 0 0;">${escapeHtml(formatOcrTextForReading(q.leadObj.text))}</div>`
              : ''
          }
          <div class="past-img-wrap">
            <img class="past-img" src="${escapeHtml(q.leadObj.img)}" alt="${escapeHtml(q.examTitle)} 共通問題文" loading="eager">
          </div>
        </details>`
      : '';

    if (mode === 'text' && q.ocrText) {
      return `
        ${toolbar}
        ${leadHtml}
        <div class="past-text-box">
          ${escapeHtml(formatOcrTextForReading(q.ocrText))}
          <p class="past-text-note">※読みにくい箇所や図表は「公式画像」で確認できます（文字サイズは右上の「あ」でさらに拡大可）。</p>
        </div>
        ${
          needsDiagram
            ? `
            <div class="past-img-wrap">
              <img class="past-img" src="${escapeHtml(q.img)}" alt="${escapeHtml(q.examTitle)} 問${q.num} 公式画像" loading="eager">
            </div>`
            : ''
        }
      `;
    }

    return `
      ${toolbar}
      ${leadHtml}
      <div class="past-img-wrap">
        <img class="past-img" src="${escapeHtml(q.img)}" alt="${escapeHtml(q.examTitle)} 問${q.num}" loading="eager">
      </div>
    `;
  }
  return `
    <p class="question-text">${escapeHtml(q.question)}</p>
    ${q.code ? `<pre class="code-block">${escapeHtml(q.code)}</pre>` : ''}
  `;
}

function renderPracticeQuestion() {
  const sess = ui.practice;
  const q = sess.questions[sess.index];
  const unit = q.unitId ? UNIT_MAP.get(q.unitId) : null;
  const cat = CATEGORIES[q.category] || CATEGORIES.technology;
  const answered = sess.selected !== null;
  const isCorrect = answered && isCorrectChoice(q, sess.selected);
  const stat = state.questionStats[q.id];

  const choicesHtml = q.isPast
    ? `
      <div class="choices-grid-4">
        ${CHOICE_LABELS.map((label, idx) => {
          let cls = '';
          if (answered) {
            if (isCorrectChoice(q, idx)) cls = 'is-correct';
            else if (idx === sess.selected) cls = 'is-wrong';
          }
          return `
            <button type="button" class="choice-btn is-compact ${cls}" data-action="answer-practice" data-choice="${idx}" ${answered ? 'disabled' : ''}>
              <span class="choice-label">${label}</span>
              <span>${label}を選ぶ</span>
            </button>
          `;
        }).join('')}
      </div>`
    : `
      <div class="choices-list">
        ${q.choices
          .map((choice, idx) => {
            let cls = '';
            if (answered) {
              if (isCorrectChoice(q, idx)) cls = 'is-correct';
              else if (idx === sess.selected) cls = 'is-wrong';
            }
            return `
              <button type="button" class="choice-btn ${cls}" data-action="answer-practice" data-choice="${idx}" ${answered ? 'disabled' : ''}>
                <span class="choice-label">${CHOICE_LABELS[idx]}</span>
                <span>${escapeHtml(choice)}</span>
              </button>
            `;
          })
          .join('')}
      </div>`;

  return `
    <div class="quiz-shell stack-md">
      <div class="quiz-meta-bar">
        <span><strong>${escapeHtml(sess.title)}</strong></span>
        <span class="tabular">第 ${sess.index + 1} 問 / 全 ${sess.questions.length} 問</span>
        <button type="button" class="text-action" data-action="exit-practice">演習を終了</button>
      </div>

      <div class="bar-track" style="height:6px;">
        <div class="bar-fill" style="width:${Math.round(((sess.index + (answered ? 1 : 0)) / sess.questions.length) * 100)}%; background-color: var(--accent);"></div>
      </div>

      <div class="panel">
        <p class="small-text muted" style="margin:0 0 10px;">
          ${escapeHtml(cat.name)} / ${escapeHtml(q.isPast ? `${q.examTitle} 問${q.num}` : unit ? unit.title : '')}
        </p>

        ${renderQuestionBodyHtml(q)}
        ${choicesHtml}

        ${
          answered
            ? `
            <div class="explanation-box">
              <div class="result-banner ${isCorrect ? 'is-correct' : 'is-wrong'}">
                ${isCorrect ? '正解！' : `不正解（正解は「${formatCorrectLabels(q)}」）`}
              </div>
              ${
                q.explanation
                  ? `<p style="margin:0 0 10px;">${escapeHtml(q.explanation)}</p>`
                  : `<p class="muted" style="margin:0 0 10px;">公式正解は「${formatCorrectLabels(q)}」です。問題画像とあわせて確認してください。</p>`
              }
              ${
                Array.isArray(q.choiceNotes) && q.choiceNotes.length > 0
                  ? `<ul class="choice-notes">${q.choiceNotes.map((note) => `<li>${escapeHtml(note)}</li>`).join('')}</ul>`
                  : ''
              }
              ${
                q.tip
                  ? `<div class="tip-box"><strong>覚えるコツ：</strong>${escapeHtml(q.tip)}</div>`
                  : ''
              }
              ${q.source ? `<p class="source-caption">${escapeHtml(q.source)}</p>` : ''}
              <div class="quiz-footer">
                <label class="switch-label">
                  <input type="checkbox" class="switch-input" data-action="toggle-unsure" data-qid="${q.id}" ${stat?.unsure ? 'checked' : ''}>
                  あやふや（明日もう一度復習する）
                </label>
                <button type="button" class="btn-primary" data-action="next-practice">
                  ${sess.index + 1 < sess.questions.length ? '次の問題へ →' : '結果を見る'}
                </button>
              </div>
            </div>`
            : `<p class="small-text muted" style="margin:16px 0 0;">ヒント：PCではキーボードの 1〜4 キーで回答、Enter キーで次へ進めます。</p>`
        }
      </div>
    </div>
  `;
}

function renderPracticeSummary() {
  const sess = ui.practice;
  const total = sess.results.length;
  const correct = sess.results.filter((r) => r.isCorrect).length;
  const pct = total > 0 ? Math.round((correct / total) * 100) : 0;
  const wrongIds = sess.results.filter((r) => !r.isCorrect).map((r) => r.qId);

  return `
    <div class="quiz-shell stack-lg">
      <div class="panel stack-md">
        <h1 class="page-title">${escapeHtml(sess.title)} 完了</h1>
        <div class="score-header">
          <p class="page-sub" style="margin:0;">
            ${
              pct >= 80
                ? '素晴らしい定着度です。この調子で次の年度や模試へ進みましょう。'
                : pct >= 60
                  ? '合格ライン圏内です。間違えた問題を復習キューで解き直せば確実になります。'
                  : 'ここで間違えた問題はすべて復習キューに登録済みです。解説を読んだ今が一番伸びる瞬間です。'
            }
          </p>
          <div class="tabular">
            <span class="score-big">${correct} / ${total}</span>
            <span class="score-max">（${pct}%）</span>
          </div>
        </div>

        <hr class="divider">

        <div class="quiz-footer" style="margin-top:0;">
          <button type="button" class="btn-secondary" data-action="exit-practice">演習メニューへ戻る</button>
          <div style="display:flex; gap:10px; flex-wrap:wrap;">
            ${
              wrongIds.length > 0
                ? `<button type="button" class="btn-primary" data-action="retry-wrong">間違えた ${wrongIds.length}問を今すぐリベンジ</button>`
                : `<button type="button" class="btn-primary" data-action="start-recommended">もう10問解く</button>`
            }
          </div>
        </div>
      </div>

      ${
        wrongIds.length > 0
          ? `
          <div class="panel">
            <h2 class="section-heading">今回間違えた問題（自動復習登録済み）</h2>
            <ul class="task-list">
              ${wrongIds
                .map((id) => {
                  const q = getQuestionById(id);
                  if (!q) return '';
                  const headline = q.isPast ? `${q.examTitle} 問${q.num}` : q.question;
                  return `
                    <li class="task-row" style="align-items:flex-start;">
                      <div class="task-info">
                        <p class="task-title">${escapeHtml(headline)}</p>
                        <p class="task-desc">正解：${formatCorrectLabels(q)}${q.explanation ? ` ／ ${escapeHtml(q.explanation)}` : ''}</p>
                      </div>
                    </li>`;
                })
                .join('')}
            </ul>
          </div>`
          : ''
      }
    </div>
  `;
}

// ==================== View: Mock Exam ====================
async function startMockExam(mode, examId = null) {
  ui.loadingMsg = '模擬試験の問題を準備中...';
  render();
  await ensurePastIndex();

  let picked = [];
  let title = '';
  let totalSec = 30 * 60;

  if (mode === 'exam' && examId) {
    const exam = await loadPastExam(examId);
    picked = [...exam.questions];
    title = `${exam.title} 公開問題 本番模試（100問・120分）`;
    totalSec = 120 * 60;
  } else {
    const isFull = mode === 'full';
    const counts = isFull
      ? { strategy: 35, management: 20, technology: 45 }
      : { strategy: 9, management: 5, technology: 11 };

    let pool = [];
    if (pastStore.index.length > 0) {
      const latestIds = pastStore.index.slice(0, 5).map((e) => e.examId);
      const exams = await loadPastExams(latestIds);
      pool = exams.flatMap((e) => e.questions);
    } else {
      pool = ORIGINAL_QUESTIONS;
    }

    picked = [
      ...shuffle(pool.filter((q) => q.category === 'strategy')).slice(0, counts.strategy),
      ...shuffle(pool.filter((q) => q.category === 'management')).slice(0, counts.management),
      ...shuffle(pool.filter((q) => q.category === 'technology')).slice(0, counts.technology),
    ];
    title = isFull
      ? '最新過去問 フル模擬試験（100問・120分）'
      : '最新過去問 ミニ模擬試験（25問・30分）';
    totalSec = isFull ? 120 * 60 : 30 * 60;
  }

  ui.loadingMsg = null;
  stopMockTimer();
  ui.mockResult = null;
  ui.mockShowNavigator = false;
  ui.mock = {
    mode,
    title,
    questions: picked,
    answers: new Array(picked.length).fill(null),
    flags: new Array(picked.length).fill(false),
    index: 0,
    remainingSec: totalSec,
    totalSec,
    finished: false,
  };

  ui.mockTimerId = setInterval(() => {
    if (!ui.mock || ui.mock.finished) {
      stopMockTimer();
      return;
    }
    ui.mock.remainingSec -= 1;
    const timerEl = document.getElementById('mockTimer');
    if (timerEl) {
      timerEl.textContent = formatTimer(ui.mock.remainingSec);
      timerEl.classList.toggle('is-urgent', ui.mock.remainingSec <= 300);
    }
    if (ui.mock.remainingSec <= 0) {
      finishMockExam(true);
    }
  }, 1000);

  render();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function stopMockTimer() {
  if (ui.mockTimerId) {
    clearInterval(ui.mockTimerId);
    ui.mockTimerId = null;
  }
}

function finishMockExam(timedOut = false) {
  stopMockTimer();
  const m = ui.mock;
  if (!m) return;
  m.finished = true;

  const byCat = {
    strategy: { total: 0, correct: 0 },
    management: { total: 0, correct: 0 },
    technology: { total: 0, correct: 0 },
  };
  const wrongItems = [];

  m.questions.forEach((q, idx) => {
    const userAns = m.answers[idx];
    const ok = userAns !== null && isCorrectChoice(q, userAns);
    byCat[q.category].total += 1;
    if (ok) byCat[q.category].correct += 1;
    recordAnswer(q, ok, false);
    if (!ok) {
      wrongItems.push({ q, userAns, num: idx + 1 });
    }
  });

  const stScore = byCat.strategy.total ? Math.round((byCat.strategy.correct / byCat.strategy.total) * 1000) : 0;
  const mgScore = byCat.management.total ? Math.round((byCat.management.correct / byCat.management.total) * 1000) : 0;
  const tcScore = byCat.technology.total ? Math.round((byCat.technology.correct / byCat.technology.total) * 1000) : 0;
  const totalCorrect = byCat.strategy.correct + byCat.management.correct + byCat.technology.correct;
  const totalScore = Math.round((totalCorrect / m.questions.length) * 1000);
  const passed = totalScore >= 600 && stScore >= 300 && mgScore >= 300 && tcScore >= 300;

  const entry = {
    date: todayKey(),
    mode: m.mode,
    title: m.title,
    totalScore,
    stScore,
    mgScore,
    tcScore,
    totalCorrect,
    totalQuestions: m.questions.length,
    passed,
    usedSec: m.totalSec - Math.max(0, m.remainingSec),
  };

  state.mockHistory.unshift(entry);
  state.mockHistory = state.mockHistory.slice(0, 30);
  saveState();

  ui.mockResult = { ...entry, wrongItems, timedOut };
  ui.mock = null;
  render();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function renderMock() {
  if (ui.mock) return renderActiveMock();
  if (ui.mockResult) return renderMockResult();

  return `
    <div class="stack-lg">
      <div class="page-header">
        <div>
          <h1 class="page-title">本番CBT模擬試験</h1>
          <p class="page-sub">IPA公式過去問を使って、本番と同じ合格基準（総合600点以上 かつ 全3分野300点以上）で実力を判定します。</p>
        </div>
      </div>

      <div class="panel stack-md">
        <div class="score-header">
          <h2 class="section-heading" style="margin:0;">模試モードを選ぶ</h2>
          <div class="segmented" role="tablist" aria-label="模試モード選択">
            <button type="button" class="segmented-item ${ui.mockMode === 'mini' ? 'is-active' : ''}" data-action="select-mock-mode" data-mode="mini">
              ミニ模試（25問・30分）
            </button>
            <button type="button" class="segmented-item ${ui.mockMode === 'full' ? 'is-active' : ''}" data-action="select-mock-mode" data-mode="full">
              最新ランダム（100問・120分）
            </button>
            <button type="button" class="segmented-item ${ui.mockMode === 'exam' ? 'is-active' : ''}" data-action="select-mock-mode" data-mode="exam">
              年度別そのまま（100問）
            </button>
          </div>
        </div>

        ${
          ui.mockMode === 'mini'
            ? `<p style="margin:0;">令和4〜8年度の公式過去問から本番比率（ストラテジ9・マネジメント5・テクノロジ11＝計25問）で出題します。週末の実力測定に最適です。</p>`
            : ui.mockMode === 'full'
              ? `<p style="margin:0;">令和4〜8年度の公式過去問から本番と同じ配分（ストラテジ35・マネジメント20・テクノロジ45＝計100問）を120分で解き切ります。</p>`
              : `
                <div class="stack-sm">
                  <p style="margin:0;">指定した年度のIPA公式公開問題100問を、問1〜問100までそのまま本番CBT形式で受験します。</p>
                  <select class="field-select" id="mockExamSelect" aria-label="受験する過去問年度を選択">
                    ${pastStore.index
                      .map(
                        (e) =>
                          `<option value="${e.examId}" ${ui.mockExamPick === e.examId ? 'selected' : ''}>${escapeHtml(e.title)} 公開問題（100問・120分）</option>`
                      )
                      .join('')}
                  </select>
                </div>`
        }

        <ul class="lesson-points small-text muted">
          <li>本番CBTと同じく「あとで見直す」フラグと問題一覧ジャンプに対応しています。</li>
          <li>採点後、間違えた問題は自動的に復習キューへ登録され、解説つきで振り返れます。</li>
        </ul>

        <div>
          <button type="button" class="btn-primary" data-action="start-mock">
            ${
              ui.mockMode === 'mini'
                ? 'ミニ模試（25問・30分）を開始'
                : ui.mockMode === 'full'
                  ? '最新ランダム フル模試（100問・120分）を開始'
                  : '選んだ年度の本番模試（100問・120分）を開始'
            }
          </button>
        </div>
      </div>

      <section class="panel">
        <h2 class="section-heading">これまでの模試履歴</h2>
        ${
          state.mockHistory.length === 0
            ? '<p class="muted" style="margin:0;">まだ模試の受験記録はありません。まずはミニ模試から試してみましょう。</p>'
            : `
            <div class="data-table-wrap">
              <table class="data-table tabular">
                <thead>
                  <tr>
                    <th>日付</th>
                    <th>種別</th>
                    <th>総合</th>
                    <th>ストラテジ</th>
                    <th>マネジメント</th>
                    <th>テクノロジ</th>
                    <th>判定</th>
                  </tr>
                </thead>
                <tbody>
                  ${state.mockHistory
                    .map(
                      (h) => `
                      <tr>
                        <td>${escapeHtml(h.date)}</td>
                        <td>${escapeHtml(h.title.replace(/（.*）/, ''))}</td>
                        <td><strong>${h.totalScore}点</strong></td>
                        <td>${h.stScore}点</td>
                        <td>${h.mgScore}点</td>
                        <td>${h.tcScore}点</td>
                        <td style="font-weight:700; color:${h.passed ? 'var(--success)' : 'var(--danger)'};">${h.passed ? '合格' : '不合格'}</td>
                      </tr>`
                    )
                    .join('')}
                </tbody>
              </table>
            </div>`
        }
      </section>
    </div>
  `;
}

function renderActiveMock() {
  const m = ui.mock;
  const q = m.questions[m.index];
  const cat = CATEGORIES[q.category] || CATEGORIES.technology;
  const answeredCount = m.answers.filter((a) => a !== null).length;
  const flaggedCount = m.flags.filter(Boolean).length;
  const currentChoice = m.answers[m.index];
  const isFlagged = m.flags[m.index];

  const choicesHtml = q.isPast
    ? `
      <div class="choices-grid-4">
        ${CHOICE_LABELS.map(
          (label, idx) => `
            <button type="button" class="choice-btn is-compact ${currentChoice === idx ? 'is-selected' : ''}" data-action="answer-mock" data-choice="${idx}">
              <span class="choice-label">${label}</span>
              <span>${label}を選ぶ</span>
            </button>`
        ).join('')}
      </div>`
    : `
      <div class="choices-list">
        ${q.choices
          .map(
            (choice, idx) => `
            <button type="button" class="choice-btn ${currentChoice === idx ? 'is-selected' : ''}" data-action="answer-mock" data-choice="${idx}">
              <span class="choice-label">${CHOICE_LABELS[idx]}</span>
              <span>${escapeHtml(choice)}</span>
            </button>`
          )
          .join('')}
      </div>`;

  return `
    <div class="quiz-shell stack-md">
      <div class="mock-topbar">
        <div>
          <strong>${escapeHtml(m.title)}</strong>
          <div class="small-text muted tabular">解答済 ${answeredCount}/${m.questions.length}問・見直しフラグ ${flaggedCount}件</div>
        </div>
        <div style="display:flex; align-items:center; gap:12px;">
          <span class="timer-display ${m.remainingSec <= 300 ? 'is-urgent' : ''}" id="mockTimer">${formatTimer(m.remainingSec)}</span>
          <button type="button" class="btn-secondary" data-action="toggle-mock-nav">
            ${ui.mockShowNavigator ? '一覧を閉じる' : '問題一覧'}
          </button>
          <button type="button" class="btn-primary" data-action="submit-mock">採点する</button>
        </div>
      </div>

      ${
        ui.mockShowNavigator
          ? `
          <div class="panel">
            <p class="small-text muted" style="margin:0;">青＝解答済み、右上の橙点＝見直しフラグ付き。番号を押すと移動できます。</p>
            <div class="q-grid">
              ${m.questions
                .map((_, idx) => {
                  const cls = [
                    idx === m.index ? 'is-current' : '',
                    m.answers[idx] !== null ? 'is-answered' : '',
                    m.flags[idx] ? 'is-flagged' : '',
                  ]
                    .filter(Boolean)
                    .join(' ');
                  return `<button type="button" class="q-jump ${cls}" data-action="jump-mock" data-idx="${idx}">${idx + 1}</button>`;
                })
                .join('')}
            </div>
          </div>`
          : ''
      }

      <div class="panel">
        <div class="quiz-meta-bar">
          <span class="tabular"><strong>問 ${m.index + 1} / ${m.questions.length}</strong>（${escapeHtml(cat.shortName)}${q.isPast ? `・${escapeHtml(q.examTitle)} 問${q.num}` : ''}）</span>
          <label class="switch-label">
            <input type="checkbox" class="switch-input" data-action="toggle-mock-flag" ${isFlagged ? 'checked' : ''}>
            あとで見直す
          </label>
        </div>

        ${renderQuestionBodyHtml(q)}
        ${choicesHtml}

        <div class="quiz-footer">
          <button type="button" class="btn-secondary" data-action="prev-mock" ${m.index === 0 ? 'disabled' : ''}>← 前の問題</button>
          ${
            m.index + 1 < m.questions.length
              ? `<button type="button" class="btn-primary" data-action="next-mock">次の問題 →</button>`
              : `<button type="button" class="btn-primary" data-action="submit-mock">解答を終了して採点する</button>`
          }
        </div>
      </div>
    </div>
  `;
}

function renderMockResult() {
  const r = ui.mockResult;
  const scoreRow = (label, score, colorVar) => `
    <div class="bar-row">
      <div class="bar-meta">
        <span><strong>${label}</strong></span>
        <span class="tabular"><strong>${score}点</strong> ${score < 300 ? '（足切り未満）' : '（300点クリア）'}</span>
      </div>
      <div class="bar-track">
        <div class="bar-fill" style="width:${Math.min(100, Math.round(score / 10))}%; background-color: var(${colorVar});"></div>
        <div class="bar-pass-marker" style="left:30%;"></div>
        <div class="bar-pass-marker" style="left:60%;"></div>
      </div>
    </div>
  `;

  return `
    <div class="quiz-shell stack-lg">
      <div class="pass-verdict ${r.passed ? 'is-pass' : 'is-fail'}">
        <h1 class="page-title">${r.passed ? '合格ライン突破！' : 'あと一歩で合格ライン'}</h1>
        <p style="margin:6px 0 0;">
          ${r.timedOut ? '制限時間に達したため自動採点しました。' : ''}
          総合 <strong>${r.totalScore}点 / 1000点</strong>（正解 ${r.totalCorrect}/${r.totalQuestions}問・所要 ${formatTimer(r.usedSec)}）。
          ${
            r.passed
              ? '総合600点以上・全分野300点以上の合格基準をすべて満たしています。'
              : '合格には総合600点以上 かつ 3分野すべて300点以上が必要です。下の間違い一覧を復習しましょう。'
          }
        </p>
      </div>

      <div class="panel stack-md">
        <h2 class="section-heading">分野別スコア詳細</h2>
        ${scoreRow('ストラテジ系', r.stScore, '--cat-strategy')}
        ${scoreRow('マネジメント系', r.mgScore, '--cat-management')}
        ${scoreRow('テクノロジ系', r.tcScore, '--cat-technology')}
        <div class="quiz-footer">
          <button type="button" class="btn-secondary" data-action="close-mock-result">模試トップへ戻る</button>
          ${
            r.wrongItems.length > 0
              ? `<button type="button" class="btn-primary" data-action="start-review">復習キューで間違いを解き直す</button>`
              : `<button type="button" class="btn-primary" data-action="goto-tab" data-target="home">ホームへ戻る</button>`
          }
        </div>
      </div>

      ${
        r.wrongItems.length > 0
          ? `
          <div class="panel">
            <h2 class="section-heading">間違えた問題の解説（${r.wrongItems.length}問）</h2>
            <ul class="task-list">
              ${r.wrongItems
                .map(
                  ({ q, userAns, num }) => `
                  <li class="task-row" style="flex-direction:column; align-items:flex-start; gap:6px;">
                    <p class="task-title">問${num}${q.isPast ? `（${escapeHtml(q.examTitle)} 問${q.num}）` : `：${escapeHtml(q.question)}`}</p>
                    <p class="small-text muted" style="margin:0;">
                      あなたの回答：${userAns !== null ? CHOICE_LABELS[userAns] : '未解答'} ／
                      <strong>正解：${formatCorrectLabels(q)}</strong>
                    </p>
                    ${q.explanation ? `<p class="small-text" style="margin:0;">${escapeHtml(q.explanation)}</p>` : ''}
                    ${q.tip ? `<p class="small-text muted" style="margin:0;">コツ：${escapeHtml(q.tip)}</p>` : ''}
                  </li>`
                )
                .join('')}
            </ul>
          </div>`
          : ''
      }
    </div>
  `;
}

// ==================== View: Glossary & Formulas ====================
function renderGlossary() {
  const masteredCount = state.masteredGlossary.length;

  let content = '';
  if (ui.glossaryView === 'formulas') {
    content = `
      <div class="glossary-list">
        ${FORMULAS.map(
          (f) => `
          <div class="formula-item">
            <div class="glossary-head">
              <span class="glossary-term">${escapeHtml(f.title)}</span>
              <span class="small-text muted">${escapeHtml(CATEGORIES[f.category].shortName)}</span>
            </div>
            <div class="formula-expr">${escapeHtml(f.expression)}</div>
            <p style="margin:6px 0 4px;">${escapeHtml(f.note)}</p>
            <p class="small-text muted" style="margin:0;"><strong>例題：</strong>${escapeHtml(f.example)}</p>
          </div>`
        ).join('')}
      </div>
    `;
  } else {
    const q = ui.glossaryQuery.trim().toLowerCase();
    const list = GLOSSARY.filter((item) => {
      if (ui.glossaryCategory !== 'all' && item.category !== ui.glossaryCategory) return false;
      if (ui.glossaryUnmasteredOnly && state.masteredGlossary.includes(item.id)) return false;
      if (!q) return true;
      return (
        item.term.toLowerCase().includes(q) ||
        item.full.toLowerCase().includes(q) ||
        item.meaning.toLowerCase().includes(q)
      );
    });

    content = `
      <div class="panel">
        <div class="glossary-controls">
          <input type="search" class="field-input" id="glossarySearch" value="${escapeHtml(ui.glossaryQuery)}" placeholder="略語やキーワードで検索（例：SLA、RAG、暗号）" aria-label="用語を検索">
          <select class="field-select" id="glossaryCatSelect" aria-label="分野フィルタ">
            <option value="all" ${ui.glossaryCategory === 'all' ? 'selected' : ''}>全分野（100語）</option>
            <option value="strategy" ${ui.glossaryCategory === 'strategy' ? 'selected' : ''}>ストラテジ系</option>
            <option value="management" ${ui.glossaryCategory === 'management' ? 'selected' : ''}>マネジメント系</option>
            <option value="technology" ${ui.glossaryCategory === 'technology' ? 'selected' : ''}>テクノロジ系</option>
          </select>
          <label class="switch-label">
            <input type="checkbox" class="switch-input" id="glossaryMaskToggle" ${ui.glossaryMask ? 'checked' : ''}>
            赤シート（意味を隠す）
          </label>
          <label class="switch-label">
            <input type="checkbox" class="switch-input" id="glossaryUnmasteredToggle" ${ui.glossaryUnmasteredOnly ? 'checked' : ''}>
            未暗記のみ
          </label>
        </div>
        <p class="small-text muted" style="margin:12px 0 0;">表示 ${list.length}語 ／ 暗記済み ${masteredCount} / ${GLOSSARY.length}語</p>
      </div>

      <div class="glossary-list">
        ${
          list.length === 0
            ? '<div class="glossary-row"><p class="muted" style="margin:0;">条件に一致する用語がありません。</p></div>'
            : list
                .map((item) => {
                  const mastered = state.masteredGlossary.includes(item.id);
                  const masked = ui.glossaryMask && !ui.revealedGlossaryIds.has(item.id);
                  return `
                    <div class="glossary-row">
                      <div class="glossary-head">
                        <div>
                          <span class="glossary-term">${escapeHtml(item.term)}</span>
                          <span class="glossary-full">${escapeHtml(item.full)}</span>
                        </div>
                        <label class="switch-label">
                          <input type="checkbox" class="switch-input" data-action="toggle-glossary-mastered" data-gid="${item.id}" ${mastered ? 'checked' : ''}>
                          覚えた
                        </label>
                      </div>
                      <div class="glossary-meaning ${masked ? 'is-masked' : ''}" data-action="reveal-glossary" data-gid="${item.id}">
                        <p style="margin:0;">${escapeHtml(item.meaning)}</p>
                        <p class="small-text muted" style="margin:4px 0 0;">覚え方：${escapeHtml(item.tip)}</p>
                      </div>
                    </div>`;
                })
                .join('')
        }
      </div>
    `;
  }

  return `
    <div class="stack-lg">
      <div class="page-header">
        <div>
          <h1 class="page-title">頻出用語・計算公式シート</h1>
          <p class="page-sub">ITパスポートのアルファベット略語100語と必須計算公式8選。赤シートモードで通勤中にも暗記できます。</p>
        </div>
        <div class="segmented" role="tablist" aria-label="用語・公式切替">
          <button type="button" class="segmented-item ${ui.glossaryView === 'terms' ? 'is-active' : ''}" data-action="glossary-view" data-view="terms">
            頻出用語（100語）
          </button>
          <button type="button" class="segmented-item ${ui.glossaryView === 'formulas' ? 'is-active' : ''}" data-action="glossary-view" data-view="formulas">
            計算公式まとめ（8選）
          </button>
        </div>
      </div>
      ${content}
    </div>
  `;
}

// ==================== Settings Modal ====================
function openSettings() {
  const modal = document.getElementById('settingsModal');
  const body = document.getElementById('settingsBody');
  body.innerHTML = `
    <div class="stack-sm">
      <label for="settingPlanDays" class="sub-heading">学習コース</label>
      <select id="settingPlanDays" class="field-select">
        <option value="30" ${state.planDays === 30 ? 'selected' : ''}>30日 短期集中コース（1日15問目安）</option>
        <option value="45" ${state.planDays === 45 ? 'selected' : ''}>45日 標準合格コース（1日10問目安）</option>
        <option value="60" ${state.planDays === 60 ? 'selected' : ''}>60日 ゆったり確実コース（1日8問目安）</option>
      </select>
    </div>

    <div class="stack-sm">
      <label for="settingExamDate" class="sub-heading">目標の受験予定日</label>
      <input type="date" id="settingExamDate" class="field-input" value="${escapeHtml(state.examDate)}">
      <p class="small-text muted" style="margin:0;">ホーム画面に残り日数が表示されます。</p>
    </div>

    <div>
      <button type="button" class="btn-primary" id="savePlanSettingsBtn">計画を保存する</button>
    </div>

    <hr class="divider" style="margin:4px 0;">

    <div class="stack-sm">
      <p class="sub-heading" style="margin:0;">学習データのバックアップ（PC・スマホ引き継ぎ）</p>
      <p class="small-text muted" style="margin:0;">学習記録はこのブラウザ内に自動保存されます。端末を変える際はJSONで書き出せます。</p>
      <div style="display:flex; gap:10px; flex-wrap:wrap;">
        <button type="button" class="btn-secondary" id="exportDataBtn">JSONを書き出す</button>
        <label class="btn-secondary" style="cursor:pointer;">
          JSONを読み込む
          <input type="file" id="importDataInput" accept="application/json" hidden>
        </label>
      </div>
    </div>

    <hr class="divider" style="margin:4px 0;">

    <div class="stack-sm">
      <p class="sub-heading" style="margin:0;">学習履歴の初期化</p>
      <p class="small-text muted" style="margin:0;">すべての演習履歴・模試記録・講義チェックをリセットして最初からやり直します。</p>
      <div>
        <button type="button" class="btn-danger" id="resetAllDataBtn">学習データを初期化する</button>
      </div>
    </div>
  `;

  modal.hidden = false;

  document.getElementById('savePlanSettingsBtn').addEventListener('click', () => {
    const days = Number(document.getElementById('settingPlanDays').value);
    const examDate = document.getElementById('settingExamDate').value;
    state.planDays = [30, 45, 60].includes(days) ? days : 45;
    if (examDate) state.examDate = examDate;
    saveState();
    modal.hidden = true;
    render();
    showToast('学習計画を更新しました。');
  });

  document.getElementById('exportDataBtn').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `it-passport-dojo-backup-${todayKey()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('バックアップJSONを保存しました。');
  });

  document.getElementById('importDataInput').addEventListener('change', async (ev) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (typeof parsed !== 'object' || !parsed) throw new Error('invalid');
      state = { ...defaultState(), ...parsed };
      saveState();
      applyTheme();
      modal.hidden = true;
      render();
      showToast('バックアップデータを復元しました。');
    } catch {
      showToast('JSONファイルの読み込みに失敗しました。');
    }
  });

  document.getElementById('resetAllDataBtn').addEventListener('click', () => {
    const ok = window.confirm('これまでの学習記録・模試履歴をすべて初期化しますか？この操作は元に戻せません。');
    if (!ok) return;
    const theme = state.theme;
    state = defaultState();
    state.theme = theme;
    saveState();
    ui.practice = null;
    ui.mock = null;
    ui.mockResult = null;
    modal.hidden = true;
    render();
    showToast('学習データを初期化しました。');
  });
}

// ==================== Main Render & Event Binding ====================
function render() {
  updateNavActive();
  const main = document.getElementById('appMain');
  if (ui.loadingMsg) {
    main.innerHTML = `<div class="panel"><p style="margin:0; font-weight:700;">${escapeHtml(ui.loadingMsg)}</p></div>`;
    return;
  }
  if (ui.tab === 'home') main.innerHTML = renderHome();
  else if (ui.tab === 'lessons') main.innerHTML = renderLessons();
  else if (ui.tab === 'practice') main.innerHTML = renderPractice();
  else if (ui.tab === 'mock') main.innerHTML = renderMock();
  else if (ui.tab === 'glossary') main.innerHTML = renderGlossary();

  bindDynamicControls();
}

function bindDynamicControls() {
  const searchEl = document.getElementById('glossarySearch');
  if (searchEl) {
    searchEl.addEventListener('input', (e) => {
      ui.glossaryQuery = e.target.value;
      const cursor = e.target.selectionStart;
      render();
      const nextInput = document.getElementById('glossarySearch');
      if (nextInput) {
        nextInput.focus();
        nextInput.setSelectionRange(cursor, cursor);
      }
    });
  }
  const catSel = document.getElementById('glossaryCatSelect');
  if (catSel) {
    catSel.addEventListener('change', (e) => {
      ui.glossaryCategory = e.target.value;
      render();
    });
  }
  const maskEl = document.getElementById('glossaryMaskToggle');
  if (maskEl) {
    maskEl.addEventListener('change', (e) => {
      ui.glossaryMask = e.target.checked;
      ui.revealedGlossaryIds.clear();
      render();
    });
  }
  const unmEl = document.getElementById('glossaryUnmasteredToggle');
  if (unmEl) {
    unmEl.addEventListener('change', (e) => {
      ui.glossaryUnmasteredOnly = e.target.checked;
      render();
    });
  }
  const mockExamSel = document.getElementById('mockExamSelect');
  if (mockExamSel) {
    mockExamSel.addEventListener('change', (e) => {
      ui.mockExamPick = e.target.value;
    });
  }
  const pastExamPick = document.getElementById('pastExamPick');
  if (pastExamPick) {
    pastExamPick.addEventListener('change', (e) => {
      ui.pastExamPick = e.target.value;
    });
  }
  const pastCatPick = document.getElementById('pastCatPick');
  if (pastCatPick) {
    pastCatPick.addEventListener('change', (e) => {
      ui.pastCatPick = e.target.value;
    });
  }
  const pastCountPick = document.getElementById('pastCountPick');
  if (pastCountPick) {
    pastCountPick.addEventListener('change', (e) => {
      ui.pastCountPick = e.target.value;
    });
  }
  const pastKw = document.getElementById('pastKeywordInput');
  if (pastKw) {
    pastKw.addEventListener('input', (e) => {
      ui.pastKeyword = e.target.value;
    });
  }
}

document.addEventListener('click', async (e) => {
  const tabBtn = e.target.closest('[data-tab]');
  if (tabBtn) {
    setTab(tabBtn.dataset.tab);
    return;
  }

  const navBrand = e.target.closest('[data-nav="home"]');
  if (navBrand) {
    e.preventDefault();
    setTab('home');
    return;
  }

  const target = e.target.closest('[data-action]');
  if (!target) return;
  const action = target.dataset.action;

  switch (action) {
    case 'set-plan': {
      const days = Number(target.dataset.days);
      state.planDays = days;
      state.examDate = addDays(state.startDate, days);
      saveState();
      render();
      showToast(`${days}日コースに切り替えました。`);
      break;
    }
    case 'goto-tab':
      setTab(target.dataset.target);
      break;
    case 'open-settings':
      openSettings();
      break;
    case 'filter-lessons':
      ui.lessonFilter = target.dataset.cat;
      render();
      break;
    case 'open-unit':
      ui.tab = 'lessons';
      ui.activeUnitId = target.dataset.unit;
      render();
      window.scrollTo({ top: 0, behavior: 'instant' });
      break;
    case 'close-unit':
      ui.activeUnitId = null;
      render();
      break;
    case 'toggle-unit-done': {
      const uid = target.dataset.unit;
      if (state.completedUnits.includes(uid)) {
        state.completedUnits = state.completedUnits.filter((id) => id !== uid);
      } else {
        state.completedUnits.push(uid);
        showToast('講義を読了にしました！');
      }
      saveState();
      render();
      break;
    }
    case 'practice-unit': {
      const uid = target.dataset.unit;
      const unit = UNIT_MAP.get(uid);
      if (unit && !state.completedUnits.includes(uid)) {
        state.completedUnits.push(uid);
        saveState();
      }
      const qs = ORIGINAL_QUESTIONS.filter((q) => q.unitId === uid);
      startPractice(`${unit ? unit.title : '単元'} 基礎演習`, qs);
      break;
    }
    case 'set-practice-source':
      ui.practiceSource = target.dataset.src;
      render();
      break;
    case 'start-recommended': {
      const plan = STUDY_PLANS[state.planDays] || STUDY_PLANS[45];
      await startRecommendedSession(plan.dailyQuestions);
      break;
    }
    case 'start-review': {
      const dueIds = shuffle(getDueReviewIds());
      if (dueIds.length === 0) {
        showToast('復習キューは現在空です。');
        break;
      }
      ui.loadingMsg = '復習キューの問題を読み込み中...';
      render();
      const qs = await resolveQuestionsByIds(dueIds.slice(0, 30));
      ui.loadingMsg = null;
      startPractice(`復習キュー（${qs.length}問）`, qs);
      break;
    }
    case 'start-past-preset': {
      const scope = target.dataset.scope;
      const count = Number(target.dataset.count) || 10;
      ui.loadingMsg = '公式過去問データを読み込み中...';
      render();
      await ensurePastIndex();
      const examIds = getExamIdsByScope(scope);
      const exams = await loadPastExams(examIds);
      let pool = exams.flatMap((ex) => ex.questions);
      if (count < pool.length) {
        const unseen = shuffle(pool.filter((q) => !state.questionStats[q.id]));
        const seen = shuffle(pool.filter((q) => state.questionStats[q.id]));
        pool = [...unseen, ...seen].slice(0, count);
      }
      ui.loadingMsg = null;
      const label =
        scope === 'latest5'
          ? `最新シラバス過去問 ${pool.length}問`
          : scope === 'all29'
            ? `全29回ミックス過去問 ${pool.length}問`
            : `${exams[0]?.title || scope} 過去問（${pool.length}問）`;
      startPractice(label, pool);
      break;
    }
    case 'start-past-custom': {
      ui.loadingMsg = '指定条件の公式過去問を読み込み中...';
      render();
      await ensurePastIndex();
      const examIds = getExamIdsByScope(ui.pastExamPick);
      const exams = await loadPastExams(examIds);
      let pool = exams.flatMap((ex) => ex.questions);
      if (ui.pastCatPick !== 'all') {
        pool = pool.filter((q) => q.category === ui.pastCatPick);
      }
      const kw = ui.pastKeyword.trim().toLowerCase();
      if (kw) {
        pool = pool.filter(
          (q) =>
            (q.ocrText || '').toLowerCase().includes(kw) ||
            (q.explanation || '').toLowerCase().includes(kw) ||
            (q.tip || '').toLowerCase().includes(kw)
        );
      }
      ui.loadingMsg = null;
      if (pool.length === 0) {
        render();
        showToast('条件に一致する過去問が見つかりませんでした。');
        break;
      }
      if (ui.pastCountPick !== 'all_seq') {
        const n = Number(ui.pastCountPick) || 10;
        pool = shuffle(pool).slice(0, n);
      }
      const scopeName =
        ui.pastExamPick === 'latest5'
          ? '最新5年'
          : ui.pastExamPick === 'reiwa'
            ? '令和すべて'
            : ui.pastExamPick === 'all29'
              ? '全29回'
              : exams[0]?.title || ui.pastExamPick;
      startPractice(`${scopeName}${kw ? `「${kw}」` : ''} 過去問（${pool.length}問）`, pool);
      break;
    }
    case 'start-orig-quick':
      startPractice('オリジナル基礎 10問ミックス', shuffle(ORIGINAL_QUESTIONS).slice(0, 10));
      break;
    case 'start-calc': {
      const qs = shuffle(ORIGINAL_QUESTIONS.filter((q) => q.tags.includes('計算') || q.tags.includes('疑似言語')));
      startPractice('計算・疑似言語 特訓', qs);
      break;
    }
    case 'start-latest': {
      const qs = shuffle(
        ORIGINAL_QUESTIONS.filter(
          (q) => q.tags.includes('生成AI') || q.tags.includes('セキュリティ') || q.tags.includes('最新')
        )
      );
      startPractice('生成AI・セキュリティ重点演習', qs);
      break;
    }
    case 'start-selected-scope': {
      const val = document.getElementById('practiceUnitSelect')?.value || 'cat:strategy';
      if (val.startsWith('cat:')) {
        const catId = val.slice(4);
        const qs = shuffle(ORIGINAL_QUESTIONS.filter((q) => q.category === catId));
        startPractice(`${CATEGORIES[catId].name} 基礎演習`, qs);
      } else if (val.startsWith('unit:')) {
        const uid = val.slice(5);
        const unit = UNIT_MAP.get(uid);
        const qs = ORIGINAL_QUESTIONS.filter((q) => q.unitId === uid);
        startPractice(`${unit.title} 基礎演習`, qs);
      }
      break;
    }
    case 'answer-practice': {
      if (!ui.practice || ui.practice.selected !== null) return;
      const choice = Number(target.dataset.choice);
      const q = ui.practice.questions[ui.practice.index];
      const isCorrect = isCorrectChoice(q, choice);
      ui.practice.selected = choice;
      ui.practice.results.push({ qId: q.id, isCorrect });
      recordAnswer(q, isCorrect, false);
      render();
      break;
    }
    case 'next-practice': {
      if (!ui.practice) return;
      if (ui.practice.index + 1 < ui.practice.questions.length) {
        ui.practice.index += 1;
        ui.practice.selected = null;
      } else {
        ui.practice.finished = true;
      }
      render();
      window.scrollTo({ top: 0, behavior: 'instant' });
      break;
    }
    case 'retry-wrong': {
      if (!ui.practice) return;
      const wrongQs = ui.practice.results
        .filter((r) => !r.isCorrect)
        .map((r) => getQuestionById(r.qId))
        .filter(Boolean);
      startPractice('間違いリベンジ演習', wrongQs);
      break;
    }
    case 'exit-practice':
      ui.practice = null;
      render();
      break;
    case 'select-mock-mode':
      ui.mockMode = target.dataset.mode;
      render();
      break;
    case 'start-mock':
      await startMockExam(ui.mockMode, ui.mockMode === 'exam' ? ui.mockExamPick : null);
      break;
    case 'answer-mock': {
      if (!ui.mock) return;
      ui.mock.answers[ui.mock.index] = Number(target.dataset.choice);
      render();
      break;
    }
    case 'prev-mock':
      if (ui.mock && ui.mock.index > 0) {
        ui.mock.index -= 1;
        render();
        window.scrollTo({ top: 0, behavior: 'instant' });
      }
      break;
    case 'next-mock':
      if (ui.mock && ui.mock.index + 1 < ui.mock.questions.length) {
        ui.mock.index += 1;
        render();
        window.scrollTo({ top: 0, behavior: 'instant' });
      }
      break;
    case 'toggle-mock-nav':
      ui.mockShowNavigator = !ui.mockShowNavigator;
      render();
      break;
    case 'jump-mock':
      if (ui.mock) {
        ui.mock.index = Number(target.dataset.idx);
        ui.mockShowNavigator = false;
        render();
        window.scrollTo({ top: 0, behavior: 'instant' });
      }
      break;
    case 'submit-mock': {
      if (!ui.mock) return;
      const unanswered = ui.mock.answers.filter((a) => a === null).length;
      const msg =
        unanswered > 0
          ? `未解答の問題が ${unanswered}問 残っています。このまま採点してよろしいですか？`
          : '模擬試験を終了して採点しますか？';
      if (window.confirm(msg)) finishMockExam(false);
      break;
    }
    case 'close-mock-result':
      ui.mockResult = null;
      render();
      break;
    case 'set-past-view':
      state.pastViewMode = target.dataset.mode === 'image' ? 'image' : 'text';
      saveState();
      render();
      break;
    case 'set-past-zoom':
      state.pastZoom = Number(target.dataset.zoom) || 130;
      saveState();
      applyPastZoom();
      render();
      break;
    case 'glossary-view':
      ui.glossaryView = target.dataset.view;
      render();
      break;
    case 'reveal-glossary': {
      if (!ui.glossaryMask) return;
      const gid = target.dataset.gid;
      if (ui.revealedGlossaryIds.has(gid)) ui.revealedGlossaryIds.delete(gid);
      else ui.revealedGlossaryIds.add(gid);
      render();
      break;
    }
    default:
      break;
  }
});

document.addEventListener('change', (e) => {
  const target = e.target;
  if (target.dataset.action === 'toggle-unsure') {
    toggleUnsure(target.dataset.qid);
    showToast(target.checked ? '復習キューへ優先登録しました。' : 'あやふやチェックを外しました。');
  } else if (target.dataset.action === 'toggle-mock-flag' && ui.mock) {
    ui.mock.flags[ui.mock.index] = target.checked;
    render();
  } else if (target.dataset.action === 'toggle-glossary-mastered') {
    const gid = target.dataset.gid;
    if (target.checked) {
      if (!state.masteredGlossary.includes(gid)) state.masteredGlossary.push(gid);
    } else {
      state.masteredGlossary = state.masteredGlossary.filter((id) => id !== gid);
    }
    saveState();
    render();
  }
});

// Keyboard shortcuts for fast desktop study
document.addEventListener('keydown', (e) => {
  if (e.target.matches('input, textarea, select')) return;
  const modal = document.getElementById('settingsModal');
  if (!modal.hidden) {
    if (e.key === 'Escape') modal.hidden = true;
    return;
  }

  if (ui.tab === 'practice' && ui.practice && !ui.practice.finished) {
    if (ui.practice.selected === null && ['1', '2', '3', '4'].includes(e.key)) {
      const idx = Number(e.key) - 1;
      const q = ui.practice.questions[ui.practice.index];
      const isCorrect = isCorrectChoice(q, idx);
      ui.practice.selected = idx;
      ui.practice.results.push({ qId: q.id, isCorrect });
      recordAnswer(q, isCorrect, false);
      render();
    } else if (ui.practice.selected !== null && e.key === 'Enter') {
      e.preventDefault();
      if (ui.practice.index + 1 < ui.practice.questions.length) {
        ui.practice.index += 1;
        ui.practice.selected = null;
      } else {
        ui.practice.finished = true;
      }
      render();
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  } else if (ui.tab === 'mock' && ui.mock && !ui.mock.finished) {
    if (['1', '2', '3', '4'].includes(e.key)) {
      ui.mock.answers[ui.mock.index] = Number(e.key) - 1;
      render();
    }
  }
});

// Topbar static listeners
document.getElementById('fontSizeToggle').addEventListener('click', () => {
  const order = ['md', 'lg', 'xl'];
  const next = order[(order.indexOf(state.fontSize) + 1) % order.length];
  state.fontSize = next;
  saveState();
  applyFontSize();
  const label = next === 'xl' ? '特大' : next === 'lg' ? '大' : '標準';
  showToast(`文字サイズを「${label}」にしました。`);
});

document.getElementById('themeToggle').addEventListener('click', () => {
  state.theme = state.theme === 'dark' ? 'light' : 'dark';
  saveState();
  applyTheme();
});

document.getElementById('settingsOpenBtn').addEventListener('click', openSettings);
document.getElementById('settingsCloseBtn').addEventListener('click', () => {
  document.getElementById('settingsModal').hidden = true;
});
document.getElementById('settingsModal').addEventListener('click', (e) => {
  if (e.target.id === 'settingsModal') e.target.hidden = true;
});

// Service Worker registration
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

// Boot
applyTheme();
applyFontSize();
applyPastZoom();
render();
ensurePastIndex().then(() => {
  if (pastStore.index.length > 0) {
    ui.mockExamPick = pastStore.index[0].examId;
  }
  render();
});
