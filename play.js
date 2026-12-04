const BACKEND_KEY = 'pinplay.backend.v1';
const DEFAULT_BACKEND_URL = 'https://api.pinplay.win';
const CLIENT_ID_KEY = 'pinplay.client.v1';
const STUDENT_SESSION_KEY = 'pinplay.student.v1';

// Student identity is one signed token from our own backend, obtained by
// signing in with Google. It is cached per device so a student signs in once
// rather than once per assignment, and it carries no password of any kind.
const studentSession = {
  _data: undefined,
  read() {
    if (this._data !== undefined) return this._data;
    try {
      const raw = localStorage.getItem(STUDENT_SESSION_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      this._data = (parsed && parsed.studentToken && Number(parsed.expiresAt || 0) > Date.now()) ? parsed : null;
    } catch { this._data = null; }
    return this._data;
  },
  save(payload) {
    this._data = payload;
    try { localStorage.setItem(STUDENT_SESSION_KEY, JSON.stringify(payload)); } catch { /* storage disabled */ }
  },
  clear() {
    this._data = null;
    try { localStorage.removeItem(STUDENT_SESSION_KEY); } catch { /* storage disabled */ }
    try { window.google?.accounts?.id?.disableAutoSelect?.(); } catch { /* GSI not loaded */ }
  },
  get token() { return this.read()?.studentToken || ''; },
  get displayName() { return String(this.read()?.student?.displayName || '').trim(); },
  get className() { return String(this.read()?.student?.className || '').trim(); },
  get email() { return String(this.read()?.student?.email || '').trim(); },
  get signedIn() { return Boolean(this.token); },
};
const REACTION_EMOJIS = ['👍', '😅', '🔥', '🤯', '🙌', '☕', '👀', '🧠', '❤️', '6️⃣', '7️⃣'];

const QUESTION_TYPE_ICONS = {
  slide: '🎓',
  mcq: '🔘',
  multi: '☑️',
  tf: '✅❌',
  audio: '🎧',
  text: '⌨️',
  context_gap: '🕳️',
  match_pairs: '🔗',
  error_hunt: '🕵️',
  open: '💬',
  speaking: '🗣️',
  voice_record: '🎙️',
  voice_text: '🎤',
  image_open: '🖼️',
  puzzle: '🧩',
  slider: '📐',
  pin: '📍',
  spellingbee: '🐝',
  wordle: '🟩',
};
function questionTypeIcon(type) {
  return QUESTION_TYPE_ICONS[String(type || '').toLowerCase()] || '❓';
}

// Mirrors app.js (host side). Pass `extra` to vary the shuffle per attempt/student.
function questionShuffleSeed(question, extra = '') {
  const str = (question.prompt || '') + (question.id || '') + String(extra || '');
  return Math.abs([...str].reduce((h, c) => ((h << 5) - h + c.charCodeAt(0)) | 0, 0)) || 1;
}

function seededShuffleIndices(length, seed) {
  const indices = Array.from({ length }, (_, i) => i);
  let sr = seed;
  for (let s = indices.length - 1; s > 0; s--) {
    sr = (sr * 16807) % 2147483647;
    const j = sr % (s + 1);
    [indices[s], indices[j]] = [indices[j], indices[s]];
  }
  return indices;
}

// Force the press-down animation to be visible regardless of input mode.
// CSS :active fires for the held duration of mouse-down (fine) but only ~50–100ms
// on Enter/Space activation (too brief to render), and not at all for .click().
// Toggling .pp-pressed for 120ms on any click guarantees the user sees it press.
document.addEventListener('click', (e) => {
  const btn = e.target.closest?.('.pp-press-btn');
  if (!btn || btn.disabled) return;
  btn.classList.add('pp-pressed');
  setTimeout(() => btn.classList.remove('pp-pressed'), 120);
});

// Returns the display order of question.answers indexes.
// - T/F is locked to authored order (students expect True before False).
// - Assignment mode mixes the attemptId so each student sees their own order.
// - Live mode uses the shared prompt+id seed so host and students stay in sync.
function answerDisplayOrder(question) {
  const length = (question.answers || []).length;
  if (question.type === 'tf') return Array.from({ length }, (_, i) => i);
  const attemptId = live.player.mode === 'assignment' ? (live.player.assignment?.attemptId || '') : '';
  return seededShuffleIndices(length, questionShuffleSeed(question, attemptId));
}

// A listening sheet's options, lettered A, B, C… in this order. Seeded by the
// prompt and the options too (a section's prompts are often all the same), and
// mirrored in app.js so the projector's correction shows the same letters.
function listeningOptionOrder(question) {
  const answers = question.answers || [];
  if (question.type === 'tf') return answers.map((_, i) => i);
  const attemptId = live.player.mode === 'assignment' ? (live.player.assignment?.attemptId || '') : '';
  const seed = { prompt: `${question.prompt || ''}|${answers.map((a) => a?.text || '').join('|')}` };
  return seededShuffleIndices(answers.length, questionShuffleSeed(seed, attemptId));
}

const joinStepPinEl = document.getElementById('joinStepPin');
const joinStepIdentityEl = document.getElementById('joinStepIdentity');
const joinModeHintEl = document.getElementById('joinModeHint');
const joinIdentityBoxEl = document.getElementById('joinIdentityBox');
const joinSignedInRowEl = document.getElementById('joinSignedInRow');
const joinSignedInNameEl = document.getElementById('joinSignedInName');
const joinSignOutBtn = document.getElementById('joinSignOutBtn');
const joinSignInRowEl = document.getElementById('joinSignInRow');
const joinSignInHintEl = document.getElementById('joinSignInHint');
const joinGoogleBtnEl = document.getElementById('joinGoogleBtn');
const joinSignInErrorEl = document.getElementById('joinSignInError');

const joinPinEl = document.getElementById('joinPin');
const validatePinBtn = document.getElementById('validatePinBtn');

const joinBtn = document.getElementById('joinBtn');
const joinStatusEl = document.getElementById('joinStatus');
const rerollNameBtn = document.getElementById('rerollNameBtn');
const muteMusicBtn = document.getElementById('muteMusicBtn');
const joinTitleEl = document.getElementById('joinTitle');
const joinQuestionWrap = document.getElementById('joinQuestionWrap');
const joinProgressEl = document.getElementById('joinProgress');
const joinTimerEl = document.getElementById('joinTimer');
const joinScoreEl = document.getElementById('joinScore');
const joinPromptEl = document.getElementById('joinPrompt');
const joinAnswersEl = document.getElementById('joinAnswers');
const joinSubmitBtn = document.getElementById('joinSubmitBtn');
const assignmentPrevBtn = document.getElementById('assignmentPrevBtn');
const assignmentNextBtn = document.getElementById('assignmentNextBtn');
const assignmentNextPendingBtn = document.getElementById('assignmentNextPendingBtn');
const assignmentBannerEl = document.getElementById('assignmentBanner');
const joinStatusHudEl = document.getElementById('joinStatusHud');
const joinFeedbackEl = document.getElementById('joinStatusHud');
// A teaching slide's 🎓 and 🎧 sit in the header, so its text gets the whole slide.
const joinSlideMarkEl = document.getElementById('joinSlideMark');
const joinSlideAudioEl = document.getElementById('joinSlideAudio');
const joinCardEl = document.getElementById('joinCard');
const joinTimerBarFill = ensureTimerProgressBar(joinCardEl, 'joinTimerBar');

const live = {
  player: {
    pin: null,
    id: null,
    token: null,
    pollTimer: null,
    renderKey: null,
    submittedForIndex: null,
    currentQuestion: null,
    pinSelection: null,
    pinSelections: [],
    randomNamesMode: false,
    displayName: null,
    clientId: getOrCreateClientId(),
    selectedBet: 0,
    timerTicker: null,
    timerStartedAt: null,
    timerLimitSec: null,
    timerDeadlineAt: null,
    timerAnchorAt: null,
    timerInitialRemainingMs: null,
    adaptiveFitRaf: null,
    mode: 'live',
    liveRevealApplied: false, // true when immediate answer reveal is showing in live mode
    liveRevealForIndex: -1,   // question index the reveal corresponds to
    assignment: {
      code: null,
      attemptId: null,
      state: null,
      currentIndex: 0,
      pollingTimer: null,
      forceAutoAdvance: false,
      pendingComplete: false,
      // A slide's "seen" save started by →, Space, › or Next unanswered is on its way.
      slideSaving: false,
      resultsDrawerOpen: true,
      bypassAllAnsweredScreen: false,
      // Flipped once the student first tries to step past the last question.
      // Gates the deferred-mode "Submit · N unanswered" button so it only appears
      // after they've made it through the assignment once.
      hasReachedEnd: false,
      // The submitted attempt whose last listening part was left with Continue:
      // it shows the finished screen, not that part again.
      listeningDoneAttempt: '',
      dirtyAnswer: false,
      // Self-correct retake loop state. Pure client-side until completion.
      retake: {
        active: false,
        eligible: [],           // qIndexes (original order) eligible for the loop
        cleared: [],            // qIndexes already cleared in this loop
        previousIndex: 0,       // currentIndex to restore on exit
        currentResult: null,    // { correct, correctAnswerText } for the current question after submit
        wasReviewMode: false,   // was the student in review mode when they entered retake
      },
    },
  },
};

init();

function init() {
  setupImageLightbox();
  pingEdgeTtsBridgeWarmup();
  // `assignmentAmbient` is declared further down with `const`, so calling
  // initAssignmentSfx() synchronously here hits the temporal dead zone and
  // the try/catch swallows the ReferenceError, leaving the answering pool
  // empty. Defer to a microtask so the rest of the module body finishes
  // evaluating first.
  queueMicrotask(initAssignmentSfx);
  queueMicrotask(initMuteMusicBtn);
  initBetControl();
  initReactionRow();
  window.addEventListener('resize', scheduleJoinAdaptiveFit);
  armFirstInteractionFullscreen();
  document.addEventListener('fullscreenchange', () => {
    if (!joinSubmitBtn) return;
    if (isAnswerFullscreenLocked()) {
      joinSubmitBtn.disabled = true;
      setJoinStatusHud('Exit fullscreen to answer.', 'bad');
    }
  });
  initAssignmentFromUrl();
  initGameFromUrl();
  initLivePreviewFromUrl();
  if (validatePinBtn) validatePinBtn.addEventListener('click', validatePin);
  if (joinBtn) joinBtn.addEventListener('click', joinLiveGame);
  if (joinSignOutBtn) {
    joinSignOutBtn.addEventListener('click', async (e) => {
      e.preventDefault();
      studentSession.clear();
      googleButtonRendered = false;
      setStatus(joinStatusEl, '', 'ok');
      await applyIdentityMode(true);
    });
  }
  if (joinSubmitBtn) joinSubmitBtn.addEventListener('click', submitLiveAnswer);
  if (rerollNameBtn) rerollNameBtn.addEventListener('click', rerollRandomName);
  if (assignmentPrevBtn) assignmentPrevBtn.addEventListener('click', () => moveAssignmentIndex(-1));
  if (assignmentNextBtn) assignmentNextBtn.addEventListener('click', () => moveAssignmentIndex(1));
  if (assignmentNextPendingBtn) assignmentNextPendingBtn.addEventListener('click', moveAssignmentToNextUnanswered);

  // Friction-level anti-cheat for all modes: block copy / cut / paste /
  // right-click inside the quiz UI. Trivially bypassable via devtools — paired
  // with exam-mode focus-loss tracking for real visibility.
  const blockInQuizUi = (e) => {
    if (!joinQuestionWrap || joinQuestionWrap.classList.contains('hidden')) return;
    if (e.target instanceof Node && joinQuestionWrap.contains(e.target)) {
      e.preventDefault();
    }
  };
  ['copy', 'cut', 'paste', 'contextmenu'].forEach((evt) => {
    document.addEventListener(evt, blockInQuizUi);
  });

  // Keyboard nav for assignment mode (arrow keys + space)
  document.addEventListener('keydown', (e) => {
    if (listeningSheet.el) return; // The sheet owns its controls and submission.
    if (live.player.mode !== 'assignment') return;
    if (!joinQuestionWrap || joinQuestionWrap.classList.contains('hidden')) return;
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;

    // Space during an active game round (Spelling Bee / Wordle) is a stray key
    // while typing an answer — don't yank the student to the next question.
    // Arrow-key navigation stays available.
    if (e.key === ' ' && (_spellingBeeRoundActive || _wordleRoundActive)) return;

    if (e.key === 'ArrowRight' || e.key === ' ') {
      e.preventDefault();
      moveAssignmentIndex(1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      moveAssignmentIndex(-1);
    }
  });

  // Enter routing for assignment mode. The joinAnswersEl input handler only fires while
  // focus is inside a text input/select; for puzzles, voice questions, and post-save flow
  // focus lives on buttons or <body>, so we need a document-level fallback that mirrors
  // whatever submitLiveAnswer would do when the submit button is clicked.
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    if (listeningSheet.el) return;
    if (live.player.mode !== 'assignment') return;
    if (!joinQuestionWrap || joinQuestionWrap.classList.contains('hidden')) return;
    // Let Enter insert newlines in textareas.
    if (e.target instanceof HTMLElement && e.target.tagName === 'TEXTAREA') return;

    // Priority 1: stop an active voice recording (voice_record OR voice_text).
    const stopBtn = document.querySelector('.voice-record-stop-btn:not(.hidden):not(:disabled), .voice-text-stop-btn:not(.hidden):not(:disabled)');
    if (stopBtn) {
      e.preventDefault();
      stopBtn.click();
      return;
    }

    // Priority 2: trigger the submit button (Save / Continue / Finish — submitLiveAnswer
    // picks the right action from the current label).
    if (!joinSubmitBtn || joinSubmitBtn.disabled || joinSubmitBtn.classList.contains('hidden')) return;
    // Don't double-fire if joinAnswersEl's own input handler already caught it.
    if (e.target instanceof Node && joinAnswersEl && joinAnswersEl.contains(e.target)) {
      const tag = e.target.tagName ? e.target.tagName.toLowerCase() : '';
      if (tag === 'input' || tag === 'select') return;
    }
    e.preventDefault();
    submitLiveAnswer();
  });

  // Press 'p' to play question audio
  document.addEventListener('keydown', (e) => {
    if (listeningSheet.el) return;
    if (e.key === 'p' || e.key === 'P') {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      // 'p' is an answer letter while a game round is typing — never a hotkey.
      // Without this, a leaked 'p' restarts the question audio and pauses the
      // ambient loop mid-game.
      if (_spellingBeeRoundActive || _wordleRoundActive) return;
      const q = live.player.currentQuestion;
      if (!q) return;
      // Never play the prompt over a voice recording in progress.
      if (_voiceRecordRecorder && _voiceRecordRecorder.state === 'recording') return;
      // Mirror the 🎧 replay button: duck (don't kill) the ambient loop and
      // hand the resume decision to resumeAssignmentAnsweringAmbient's guards.
      playAssignmentQuestionAudio(q, { preserveAmbient: true })
        .catch((err) => console.warn('Audio playback failed:', err))
        .finally(() => { resumeAssignmentAnsweringAmbient(); });
    }
  });

  // Press 'r' / 'R' to start or stop voice recording
  document.addEventListener('keydown', (e) => {
    if (listeningSheet.el) return;
    if (e.key !== 'r' && e.key !== 'R') return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    if (_spellingBeeRoundActive || _wordleRoundActive) return; // 'r' is an answer letter mid-game
    const stopBtn = document.querySelector('.voice-record-stop-btn:not(.hidden):not(:disabled), .voice-text-stop-btn:not(.hidden):not(:disabled)');
    if (stopBtn) { e.preventDefault(); stopBtn.click(); return; }
    const recBtn = document.querySelector('.voice-record-btn:not(.hidden):not(:disabled), .voice-text-mic-btn:not(.hidden):not(:disabled)');
    if (recBtn) { e.preventDefault(); recBtn.click(); }
  });

  // Press 't' / 'T' to jump the cursor into the first blank answer field.
  // (Autofocus is intentionally off, so this is the keyboard way in.)
  document.addEventListener('keydown', (e) => {
    if (listeningSheet.el) return;
    if (e.key !== 't' && e.key !== 'T') return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (live.player.mode !== 'assignment') return;
    if (!joinQuestionWrap || joinQuestionWrap.classList.contains('hidden')) return;
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    if (_spellingBeeRoundActive || _wordleRoundActive) return; // 't' is an answer letter mid-game
    const input = firstBlankAnswerInput() || answerTextInputs()[0];
    if (input) {
      e.preventDefault();
      input.focus({ preventScroll: true });
    }
  });

  if (joinPinEl) {
    joinPinEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') validatePin();
    });
  }


  if (joinAnswersEl) {
    joinAnswersEl.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const t = e.target;
      if (!(t instanceof HTMLElement)) return;
      const tag = t.tagName.toLowerCase();
      // The sentence of an error hunt is one line: Enter saves it, as in a text
      // box, and never breaks the line. Other textareas (open answers) keep Enter.
      const errorHunt = t.id === 'joinErrorHuntRewrite';
      if (tag !== 'input' && tag !== 'select' && !errorHunt) return;
      if (errorHunt) {
        if (e.isComposing) return;
        e.preventDefault();
      }
      if (!joinSubmitBtn || joinSubmitBtn.disabled || joinSubmitBtn.classList.contains('hidden')) return;
      e.preventDefault();
      submitLiveAnswer();
    });

    // Detect edits on a previously-saved answer in deferred-feedback assignments so the
    // submit button flips back from Continue to Save answer (otherwise edits silently lost).
    joinAnswersEl.addEventListener('input', markAnswerDirty);
    joinAnswersEl.addEventListener('change', markAnswerDirty);

    // Keep the 't' hint in sync with focus: hide it while a field is focused,
    // re-show it on the first blank field once focus leaves.
    joinAnswersEl.addEventListener('focusin', updateAnswerKeyHint);
    joinAnswersEl.addEventListener('focusout', () => requestAnimationFrame(updateAnswerKeyHint));
    joinAnswersEl.addEventListener('input', updateAnswerKeyHint);
  }
}

function markAnswerDirty() {
  if (live.player.mode !== 'assignment') return;
  if (!live.player.assignment.state) return;
  if (live.player.assignment.reviewMode) return;
  if (live.player.assignment.state.attempt?.submitted) return;
  const fbMode = String(live.player.assignment.state.attempt?.assignment?.feedbackMode || 'none');
  if (fbMode === 'instant') return;
  if (live.player.assignment.dirtyAnswer) return;
  live.player.assignment.dirtyAnswer = true;
  if (joinSubmitBtn && joinSubmitBtn.dataset.mode === 'continue') {
    joinSubmitBtn.dataset.mode = 'save';
    joinSubmitBtn.innerHTML = t('Save answer') + joinSubmitEnterHint();
    syncJoinSubmitGameMute();
  }
}

// The \u21b5 keycap on the host submit button is suppressed while an in-question game
// (Spelling Bee / Wordle) is capturing Enter; everywhere else it shows normally.
function joinSubmitEnterHint() {
  return (_spellingBeeRoundActive || _wordleRoundActive) ? '' : ' <kbd>\u21b5</kbd>';
}

// Re-apply the host submit button's \u21b5 once an in-question game round ends (Enter
// now operates Save/Continue/Finish again). Live mode's "Submit" carries no keycap.
function restoreJoinSubmitEnterHint() {
  if (!joinSubmitBtn) return;
  syncJoinSubmitGameMute();
  const base = { save: t('Save answer'), continue: t('Continue'), finish: t('Finish quiz') }[joinSubmitBtn.dataset.mode];
  if (base) joinSubmitBtn.innerHTML = base + ' <kbd>\u21b5</kbd>';
}

// While a game round (Spelling Bee / Wordle) is in play, the host Save answer
// button is only the give-up path ("Show answer?") \u2014 mute it so the game's own
// Submit reads as the primary action. It stays enabled and clickable.
function syncJoinSubmitGameMute() {
  if (!joinSubmitBtn) return;
  const mode = joinSubmitBtn.dataset.mode;
  joinSubmitBtn.classList.toggle('join-submit-muted',
    (_spellingBeeRoundActive || _wordleRoundActive) && (mode === 'save' || mode === 'submit'));
}

// A locked question (instant-mode save via "Show answer?", live question close,
// post-submit) must also end any still-playable game round: Spelling Bee /
// Wordle capture Enter while active \u2014 the Continue button would be unreachable
// by keyboard \u2014 and the board would still accept play after the reveal.
function freezeActiveGameRound() {
  if (_spellingBeeRoundActive && _spellingBeeController) {
    try { if (typeof _spellingBeeController.lock === 'function') _spellingBeeController.lock(); } catch (e) { /* noop */ }
    _spellingBeeRoundActive = false;
    restoreJoinSubmitEnterHint();
  }
  if (_wordleRoundActive && _wordleController) {
    try { if (typeof _wordleController.lock === 'function') _wordleController.lock(); } catch (e) { /* noop */ }
    _wordleRoundActive = false;
    restoreJoinSubmitEnterHint();
  }
}

function pingEdgeTtsBridgeWarmup() {
  // Student-side best-effort wake ping so TTS bridge is warm before playback is needed.
  // Same wake pattern as teacher/create side.
  const url = 'https://pinplay-tts-bridge-27sk.onrender.com/health';
  const ping = () => {
    try {
      fetch(url, { method: 'GET', mode: 'no-cors', cache: 'no-store', keepalive: true }).catch(() => { });
    } catch { }
  };
  ping();
  setTimeout(ping, 3500);
}

function initAssignmentFromUrl() {
  const params = new URLSearchParams(window.location.search || '');
  const code = String(params.get('assignment') || params.get('code') || '').trim().toUpperCase();
  if (!code) return;

  live.player.mode = 'assignment';
  live.player.assignment.code = code;
  if (joinPinEl) joinPinEl.value = code;
  if (validatePinBtn) validatePinBtn.textContent = t('Open assignment');
  if (joinTitleEl) joinTitleEl.textContent = t('Assignment mode');
  document.body.classList.add('assignment-mode');

  // Assignment links should behave like a direct entry point:
  // open the assignment immediately and reveal the correct identity mode
  // instead of leaving the generic PIN/login screen visible.
  setTimeout(() => {
    validatePin().catch(() => { });
  }, 0);
}

// ?game=CODE: a public game from /games/. No PIN box: the title, then
// "Continue with Google" (saved results, teacher corrections) or Play
// anonymously (nothing stored).
async function initGameFromUrl() {
  const params = new URLSearchParams(window.location.search || '');
  const code = String(params.get('game') || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{4,12}$/.test(code)) return;

  live.player.game = { code, title: '', teacherGraded: false, anonymous: true, started: false, token: '', last: null };
  live.player.mode = 'assignment';
  live.player.assignment.code = code;
  document.body.classList.add('assignment-mode', 'game-mode');
  if (joinStepPinEl) joinStepPinEl.classList.add('hidden');
  if (rerollNameBtn) rerollNameBtn.classList.add('hidden');
  if (joinTitleEl) joinTitleEl.textContent = t('Loading…');

  let card = null;
  try {
    const data = await api('/api/public/games', { method: 'GET' });
    card = (Array.isArray(data?.games) ? data.games : []).find((g) => g.code === code) || null;
  } catch { /* shown below */ }
  if (!card) {
    if (joinTitleEl) joinTitleEl.textContent = t('This game is not available.');
    setStatus(joinStatusEl, t('It may have been removed. See the other games.'), 'bad');
    appendMoreGamesLink(joinStatusEl?.parentElement || joinCardEl);
    return;
  }

  Object.assign(live.player.game, { title: card.title, teacherGraded: !!card.teacherGraded });
  try { document.title = card.title || document.title; } catch { /* ignore */ }
  if (joinTitleEl) joinTitleEl.textContent = card.title;
  if (joinModeHintEl) {
    const levels = { from: card.levels?.from || 'A1', to: card.levels?.to || 'C2' };
    const listening = card.adaptive ? card.listening : null;
    let hint = card.adaptive
      ? t('🎯 Adaptive quiz · {n} questions that adjust to your level {from}–{to}.', { ...levels, n: card.questionCount })
      : t('{n} questions', { n: card.questionCount });
    if (listening && !Number(card.questionCount)) {
      hint = t('🎯 Adaptive listening · {n} questions at your level {from}–{to}.', { ...levels, n: listening.questions });
    } else if (listening) {
      hint += ` ${listening.sections === 1
        ? t('Plus a listening section at your level.')
        : t('Plus {n} listening sections at your level.', { n: listening.sections })}`;
    }
    joinModeHintEl.textContent = hint;
  }
  if (card.adaptive && Number(card.questionCount) > 0) renderGameCountPicker(card);
  if (joinStepIdentityEl) joinStepIdentityEl.classList.remove('hidden');
  await applyIdentityMode(true);
  syncGameEntry();
}

// Adaptive games: the player picks how many questions to play (the server
// suggests a third of the quiz, at least 10, and caps the number). Listening
// sections come on top; a game of sections only has nothing to pick.
function renderGameCountPicker(card) {
  const game = live.player.game;
  const total = Math.max(1, Number(card.questionCount) || 1);
  game.count = Math.min(total, Math.max(1, Number(card.recommended) || total));
  if (!joinModeHintEl || document.getElementById('gameCountRow')) return;
  const row = document.createElement('label');
  row.id = 'gameCountRow';
  row.className = 'small game-count-row top-space';
  const input = document.createElement('input');
  input.type = 'number';
  input.min = '1';
  input.max = String(total);
  input.value = String(game.count);
  input.inputMode = 'numeric';
  input.setAttribute('aria-label', t('Questions to play'));
  input.addEventListener('input', () => {
    const n = Math.round(Number(input.value));
    if (Number.isFinite(n) && n >= 1) game.count = Math.min(total, n);
  });
  const before = document.createElement('span');
  before.textContent = t('Play');
  const after = document.createElement('span');
  after.textContent = t('questions');
  row.append(before, input, after);
  joinModeHintEl.insertAdjacentElement('afterend', row);
}

// Entry screen of a game: the Google button (or "signed in as") above the play
// button, whose label says which way the game will be played.
function syncGameEntry() {
  const game = live.player.game;
  if (!game || game.started || !joinBtn) return;
  const signedIn = studentSession.signedIn;
  joinBtn.textContent = signedIn ? t('▶ Play') : t('Play anonymously');
  if (!signedIn && joinSignInHintEl) {
    joinSignInHintEl.textContent = game.teacherGraded
      ? t('Sign in with Google for teacher corrections.')
      : t('Sign in with Google to keep your results.');
  }
}

function appendMoreGamesLink(parent) {
  if (!parent || parent.querySelector('.game-more-link')) return;
  const link = document.createElement('a');
  link.className = 'btn game-more-link top-space';
  link.href = 'games/';
  link.textContent = t('🎮 More games');
  parent.appendChild(link);
}

// End of a game, in the results panel: whether teacher-graded answers will be
// corrected, then play again, more games, and a like (one per browser).
function renderGameEndActions(panel, pendingCount = 0) {
  const game = live.player.game;
  if (!game || !panel) return;
  if (pendingCount > 0) {
    const note = document.createElement('p');
    note.className = 'small game-end-note';
    note.textContent = game.anonymous
      ? t('Anonymous answers are not corrected by the teacher.')
      : t('Your teacher will correct {n} answer(s). Open this game again, signed in, to see the corrections.', { n: pendingCount });
    panel.appendChild(note);
  }
  const row = document.createElement('div');
  row.className = 'game-end-actions top-space';

  const again = document.createElement('button');
  again.type = 'button';
  again.className = 'btn primary';
  again.textContent = t('🔁 Play again');
  again.addEventListener('click', () => window.location.reload());

  const LIKES_KEY = 'pinplay.gameLikes.v1';
  const readLikes = () => { try { return JSON.parse(localStorage.getItem(LIKES_KEY) || '{}') || {}; } catch { return {}; } };
  const like = document.createElement('button');
  like.type = 'button';
  like.className = 'btn game-like-btn';
  const paint = () => {
    const liked = !!readLikes()[game.code];
    like.textContent = liked ? t('❤️ Liked') : t('🤍 Like');
    like.setAttribute('aria-pressed', liked ? 'true' : 'false');
  };
  like.addEventListener('click', async () => {
    const likes = readLikes();
    const next = !likes[game.code];
    if (next) likes[game.code] = true; else delete likes[game.code];
    try { localStorage.setItem(LIKES_KEY, JSON.stringify(likes)); } catch { /* storage off: counts anyway */ }
    paint();
    try { await apiFetch('/api/public/game/like', { method: 'POST', body: { code: game.code, like: next } }); } catch { /* best effort */ }
  });
  paint();

  row.append(again, like);
  panel.appendChild(row);
  appendMoreGamesLink(row);
}

function initLivePreviewFromUrl() {
  const params = new URLSearchParams(window.location.search || '');
  const pin = String(params.get('pin') || '').trim();
  const autojoin = params.get('autojoin') === '1';
  if (!pin || !/^\d{6}$/.test(pin)) return;
  if (!autojoin) return;

  if (joinPinEl) joinPinEl.value = pin;
  if (joinTitleEl) joinTitleEl.textContent = t('Live preview');

  setTimeout(async () => {
    try {
      await validatePin();
      await joinLiveGame();
    } catch { }
  }, 0);
}

// ---------- Student sign-in (Google) ----------
// Login-required games and assignments identify students by a verified school
// email. The button below is the only credential UI the student ever sees.

let studentConfigPromise = null;
let gsiScriptPromise = null;
let googleButtonRendered = false;

function fetchStudentConfig() {
  if (!studentConfigPromise) {
    studentConfigPromise = api('/api/student/config', { method: 'GET' }).catch(() => null);
  }
  return studentConfigPromise;
}

function loadGoogleIdentityScript() {
  if (gsiScriptPromise) return gsiScriptPromise;
  gsiScriptPromise = new Promise((resolve) => {
    if (window.google?.accounts?.id) { resolve(true); return; }
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.defer = true;
    s.onload = () => resolve(true);
    s.onerror = () => resolve(false);
    document.head.appendChild(s);
  });
  return gsiScriptPromise;
}

function setSignInError(message) {
  if (!joinSignInErrorEl) return;
  joinSignInErrorEl.textContent = message || '';
}

// Show the identity block only when the game or assignment requires a login.
// Random-name modes stay completely anonymous, exactly as before.
async function applyIdentityMode(requiresLogin) {
  if (!joinIdentityBoxEl) return;
  joinIdentityBoxEl.classList.toggle('hidden', !requiresLogin);
  if (!requiresLogin) return;
  await renderStudentIdentity();
}

// Renders either "signed in as …" or the Google button, depending on session.
async function renderStudentIdentity() {
  const signedIn = studentSession.signedIn;
  if (joinSignedInRowEl) joinSignedInRowEl.classList.toggle('hidden', !signedIn);
  if (joinSignInRowEl) joinSignInRowEl.classList.toggle('hidden', signedIn);

  if (signedIn) {
    if (joinSignedInNameEl) {
      const cls = studentSession.className;
      joinSignedInNameEl.textContent = t('Signed in as {name}{cls}', {
        name: studentSession.displayName || studentSession.email,
        cls: cls ? ` (${cls})` : '',
      });
    }
    setSignInError('');
    syncGameEntry();
    return;
  }

  const cfg = await fetchStudentConfig();
  if (!cfg?.loginEnabled) {
    // A public game without sign-in on this site: anonymous play only.
    if (live.player.game) {
      joinIdentityBoxEl.classList.add('hidden');
      syncGameEntry();
      return;
    }
    if (joinSignInHintEl) {
      joinSignInHintEl.textContent = t('Student sign-in is not set up on this site yet. Ask your teacher.');
    }
    return;
  }
  if (joinSignInHintEl) {
    const domains = Array.isArray(cfg.allowedDomains) ? cfg.allowedDomains.filter((d) => !d.includes('@')) : [];
    joinSignInHintEl.textContent = domains.length
      ? t('Sign in with your {domain} school account to continue.', { domain: domains[0] })
      : t('Sign in with your school account to continue.');
  }
  syncGameEntry();
  await renderGoogleButton(cfg.googleClientId);
}

async function renderGoogleButton(clientId) {
  if (!joinGoogleBtnEl || !clientId) return;
  if (googleButtonRendered) return;
  const loaded = await loadGoogleIdentityScript();
  if (!loaded) {
    setSignInError(t('Google sign-in could not load. Check your connection and reload.'));
    return;
  }
  try {
    window.google.accounts.id.initialize({
      client_id: clientId,
      callback: (resp) => { handleGoogleCredential(resp?.credential || ''); },
    });
    joinGoogleBtnEl.innerHTML = '';
    window.google.accounts.id.renderButton(joinGoogleBtnEl, {
      theme: 'filled_blue', size: 'large', text: 'continue_with', width: 260,
    });
    googleButtonRendered = true;
  } catch {
    setSignInError(t('Google sign-in could not load. Check your connection and reload.'));
  }
}

async function handleGoogleCredential(credential) {
  if (!credential) return;
  setSignInError('');
  setStatus(joinStatusEl, t('⏳ Signing you in…'), 'ok');
  try {
    const data = await api('/api/student/login', {
      method: 'POST',
      body: { googleIdToken: credential },
    });
    studentSession.save({
      studentToken: data.studentToken,
      expiresAt: Number(data.expiresAt || 0),
      student: data.student || {},
    });
    await renderStudentIdentity();
    setStatus(joinStatusEl, t('Signed in ✅'), 'ok');
    hideLoginError();
  } catch (err) {
    // The backend distinguishes "wrong kind of account" from "not on the list";
    // both arrive here as a plain message the student can act on.
    setSignInError(err.message);
    setStatus(joinStatusEl, err.message, 'bad');
  }
}

// Called when a student route rejects the session (expired or revoked).
async function handleStudentAuthLoss(message) {
  studentSession.clear();
  googleButtonRendered = false;
  await applyIdentityMode(true);
  setSignInError(message || t('Your sign-in expired. Please sign in again.'));
}

function requiresStudentLogin() {
  return !live.player.randomNamesMode;
}

async function validatePin() {
  try {
    const raw = String(joinPinEl?.value || '').trim();

    if (!/^\d{6}$/.test(raw)) {
      const code = String(raw || live.player.assignment.code || '').trim().toUpperCase();
      if (!code) throw new Error('Enter PIN or assignment code.');

      const info = await api(`/api/assignment/get?code=${encodeURIComponent(code)}`, { method: 'GET' });
      live.player.mode = 'assignment';
      live.player.assignment.code = code;

      const a = info?.assignment || {};
      live.player.randomNamesMode = !!a?.randomNames;

      // Reflect the actual quiz title in the browser tab / iOS share sheet.
      // (Static HTML <title> still wins for server-side link-unfurlers; those
      // are handled by the worker's /s/:code share-preview route.)
      const tabTitle = String(a?.title || a?.quizTitle || '').trim();
      if (tabTitle) {
        try { document.title = tabTitle; } catch {}
      }

      if (joinStepPinEl) joinStepPinEl.classList.add('hidden');
      if (joinStepIdentityEl) joinStepIdentityEl.classList.remove('hidden');

      // Show dice button in assignment mode before attempt starts (if random names enabled)
      if (rerollNameBtn) {
        const show = live.player.mode === 'assignment' && live.player.randomNamesMode && !live.player.assignment.attemptId;
        rerollNameBtn.classList.toggle('hidden', !show);
      }

      await applyIdentityMode(!live.player.randomNamesMode);
      if (live.player.randomNamesMode) {
        if (joinModeHintEl) {
          const dueAt = Number(a?.dueAt || 0);
          const dueText = dueAt ? t(' · Due: {d}', { d: new Date(dueAt).toLocaleString() }) : '';
          joinModeHintEl.textContent = t('Assignment: {title}{due} · Random names mode', { title: a?.title || code, due: dueText });
        }
        // Fetch and display a random name immediately so the student sees it
        if (!live.player.displayName) {
          try {
            const res = await api('/api/player/random-name', { method: 'GET' });
            live.player.displayName = String(res?.name || '').trim() || `Player${Math.floor(Math.random() * 999)}`;
          } catch {
            live.player.displayName = `Player${Math.floor(Math.random() * 999)}`;
          }
        }
        setJoinTitle(live.player.displayName);
      } else {
        if (joinModeHintEl) {
          const dueAt = Number(a?.dueAt || 0);
          const dueText = dueAt ? t(' · Due: {d}', { d: new Date(dueAt).toLocaleString() }) : '';
          joinModeHintEl.textContent = t('Assignment: {title}{due} · Sign-in required', { title: a?.title || code, due: dueText });
        }
      }
      if (joinBtn) joinBtn.textContent = t('Start assignment');
      setStatus(joinStatusEl, t('Assignment code valid ✅'), 'ok');
      if (a.className === '__preview__' && window.opener
        && new URLSearchParams(location.search).has('editorQuestion')) {
        await initEditorPreviewNavigation();
        await startAssignmentAttempt(true);
      }
      return;
    }

    const pin = raw;
    const data = await api(
      `/api/pin/check?pin=${encodeURIComponent(pin)}&clientId=${encodeURIComponent(live.player.clientId)}`,
      { method: 'GET' },
    );

    live.player.mode = 'live';
    live.player.pin = pin;
    live.player.randomNamesMode = !!data?.settings?.randomNames;

    if (joinStepPinEl) joinStepPinEl.classList.add('hidden');
    if (joinStepIdentityEl) joinStepIdentityEl.classList.remove('hidden');

    await applyIdentityMode(!live.player.randomNamesMode);
    if (live.player.randomNamesMode) {
      if (joinModeHintEl) {
        joinModeHintEl.textContent = t('Random names mode: your nickname is assigned automatically.');
      }
    } else if (joinModeHintEl) {
      joinModeHintEl.textContent = t('Sign in with your school account to join.');
    }

    if (joinBtn) joinBtn.textContent = data.alreadyJoined ? 'Rejoin game' : 'Join live game';
    setStatus(joinStatusEl, t('PIN valid ✅'), 'ok');
  } catch (err) {
    setStatus(joinStatusEl, err.message, 'bad');
    showLoginError(err.message);
  }
}

async function joinLiveGame() {
  const originalLabel = joinBtn ? joinBtn.textContent : '';
  let busyApplied = false;
  const setBusyState = () => {
    if (busyApplied || !joinBtn) return;
    busyApplied = true;
    joinBtn.disabled = true;
    joinBtn.dataset.originalLabel = originalLabel;
    joinBtn.textContent = t('⏳ Please wait…');
    if (!live.player.randomNamesMode) {
      setStatus(joinStatusEl, t('⏳ Checking your login… please wait, do not click again.'), 'ok');
    } else {
      setStatus(joinStatusEl, t('⏳ Joining… please wait.'), 'ok');
    }
  };
  const clearBusyState = () => {
    if (!joinBtn) return;
    joinBtn.disabled = false;
    if (joinBtn.dataset.originalLabel) {
      joinBtn.textContent = joinBtn.dataset.originalLabel;
      delete joinBtn.dataset.originalLabel;
    }
  };

  try {
    if (live.player.mode === 'assignment') {
      // Unlock ambient audio while we still have the user gesture; later
      // .play() calls happen after awaits and would otherwise be blocked.
      unlockAssignmentAmbient();
      if (!live.player.assignment.code) {
        await validatePin();
        if (!live.player.assignment.code) return;
      }
      // A public game is played the way the entry screen shows: signed in, or anonymously.
      const game = live.player.game;
      if (game && !game.started) {
        game.anonymous = !studentSession.signedIn;
        game.started = true;
        live.player.randomNamesMode = game.anonymous;
      }
      setBusyState();
      await startAssignmentAttempt();
      return;
    }

    if (!live.player.pin) {
      await validatePin();
      if (!live.player.pin) return;
    }

    if (!live.player.randomNamesMode && !studentSession.signedIn) {
      await applyIdentityMode(true);
      throw new Error('Please sign in with your school account first.');
    }
    const username = studentSession.displayName;

    setBusyState();

    const data = await api('/api/join', {
      method: 'POST',
      body: {
        pin: live.player.pin,
        name: username,
        clientId: live.player.clientId,
        // The avatar built in a Cup, if any; the server picks one otherwise.
        avatar: window.PinArena?.savedAvatar?.() || null,
      },
    });

    live.player.id = data.playerId;
    live.player.token = data.playerToken;
    live.player.renderKey = null;
    live.player.submittedForIndex = null;
    live.player.currentQuestion = null;
    live.player.pinSelection = null;
    live.player.pinSelections = [];

    const shownName = data.name || username || 'Student';
    live.player.displayName = shownName;
    setJoinTitle(shownName);

    const prefix = data.alreadyJoined ? t('Rejoined') : t('Joined');
    setStatus(joinStatusEl, t('{prefix} as {name} ✅', { prefix, name: shownName }), 'ok');
    hideLoginError();

    if (joinStepIdentityEl) joinStepIdentityEl.classList.add('hidden');

    if (data.gameMode === 'arena' && window.PinArena) {
      window.PinArena.startPlayer({ pin: live.player.pin, playerId: data.playerId, playerToken: data.playerToken, randomNames: live.player.randomNamesMode });
      return;
    }

    startPlayerPolling();
    await pollPlayerState();
  } catch (err) {
    if (isStudentAuthError(err)) {
      await handleStudentAuthLoss(err.message);
      setStatus(joinStatusEl, err.message, 'bad');
    } else {
      setStatus(joinStatusEl, err.message, 'bad');
      showLoginError(err.message);
    }
  } finally {
    clearBusyState();
  }
}

function makeAssignmentStudentKey(name) {
  const base = String(name || '').trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '');
  return base ? `usr_${base}`.slice(0, 96) : '';
}

function deriveAssignmentCurrentIndex(state, fromIndex = 0) {
  const total = Number(state?.attempt?.assignment?.totalQuestions || state?.attempt?.assignment?.quiz?.questions?.length || 0);
  if (total <= 0) return 0;
  const answered = new Set(Array.isArray(state?.attempt?.answeredQIndexes) ? state.attempt.answeredQIndexes.map((x) => Number(x)) : []);
  assignmentLockedIndexes(state?.attempt).forEach((i) => answered.add(i));
  const start = Math.max(0, Math.min(Number(fromIndex) || 0, total - 1));
  // Prefer the next unanswered at or after `start` (keeps forward momentum
  // after the student deliberately skipped earlier blanks with the arrow keys).
  for (let i = start; i < total; i += 1) {
    if (!answered.has(i)) return i;
  }
  // Only after reaching the end do we wrap back to fill in any skipped blanks.
  for (let i = 0; i < start; i += 1) {
    if (!answered.has(i)) return i;
  }
  return total - 1;
}

// Adaptive assignment in progress: the server serves one question at a time
// (the attempt's quiz is the questions served so far), so there is no going
// back or skipping ahead until the attempt is submitted.
function isAdaptiveAssignmentOpen() {
  const attempt = live.player.assignment?.state?.attempt;
  return !!(attempt?.adaptive && !attempt.submitted && !live.player.assignment.reviewMode);
}

function clampAssignmentIndex(index, total) {
  if (!Number.isFinite(total) || total <= 0) return 0;
  return Math.max(0, Math.min(Math.round(Number(index || 0)), total - 1));
}

// The slide on screen is not saved yet, and its Continue button would save it.
function isUnsavedAssignmentSlide() {
  return live.player.currentQuestion?.type === 'slide'
    && !live.player.assignment.retake?.active
    && !!joinSubmitBtn && joinSubmitBtn.dataset.mode === 'save'
    && !joinSubmitBtn.disabled && !joinSubmitBtn.classList.contains('hidden');
}

// A teaching slide is answered by being seen. Leaving one forward (→, Space,
// ›, Next unanswered) does what its Continue button does: saves it as seen and
// moves on. Skipped unsaved, it stayed a blank, and going past the last
// question sent the student back to it. True when the slide is being saved (or
// already was, as a held → repeats): the caller does not move.
function leaveSlideAsSeen() {
  if (live.player.assignment.slideSaving) return true;
  if (!isUnsavedAssignmentSlide()) return false;
  live.player.assignment.slideSaving = true;
  submitLiveAnswer().finally(() => { live.player.assignment.slideSaving = false; });
  return true;
}

function moveAssignmentIndex(delta) {
  if (live.player.mode !== 'assignment') return;
  const total = Number(live.player.assignment.state?.attempt?.assignment?.totalQuestions || live.player.assignment.state?.attempt?.assignment?.quiz?.questions?.length || 0);
  if (total <= 0) return;
  const step = Number(delta || 0);
  if (step > 0 && !isAdaptiveAssignmentOpen() && leaveSlideAsSeen()) return;
  const currentIdx = Number(live.player.assignment.currentIndex || 0);
  const requested = currentIdx + step;
  if (isAdaptiveAssignmentOpen()) {
    // Forward only, and never past the question being served.
    if (step <= 0) return;
    const served = Number(live.player.assignment.state.attempt.adaptive.step || 0);
    live.player.assignment.currentIndex = clampAssignmentIndex(Math.min(requested, served), total);
    const mapped = mapAssignmentStateToPlayerState();
    if (mapped) renderPlayerState(mapped);
    return;
  }
  // If the student advances past the last question while editing answers, drop the
  // bypass so the End-of-quiz screen reappears on the next render.
  if (step > 0 && requested >= total && live.player.assignment.bypassAllAnsweredScreen) {
    live.player.assignment.bypassAllAnsweredScreen = false;
  }
  // Stepping past the last question with blanks remaining:
  // - First time: wrap to the first other blank (one-time helpful nudge).
  // - After that: open the submit-or-jump modal so the student can finalize directly,
  //   without needing a persistent "Submit · N unanswered" button.
  // The modal re-opens on every subsequent CONTINUE-past-last even if previously
  // dismissed, so there's always a reliable path to submit.
  // After submission (including review mode), navigation should be free — never
  // prompt the unanswered modal again, since the attempt is already finalized.
  const isSubmitted = !!live.player.assignment.state?.attempt?.submitted
    || !!live.player.assignment.reviewMode;
  if (step > 0 && requested >= total && !isSubmitted) {
    const answered = new Set(Array.isArray(live.player.assignment.state?.attempt?.answeredQIndexes)
      ? live.player.assignment.state.attempt.answeredQIndexes.map(Number) : []);
    assignmentLockedIndexes(live.player.assignment.state?.attempt).forEach((i) => answered.add(i));
    const blanks = [];
    for (let i = 0; i < total; i += 1) if (!answered.has(i)) blanks.push(i);
    if (blanks.length > 0) {
      const alreadyReachedOnce = !!live.player.assignment.hasReachedEnd;
      live.player.assignment.hasReachedEnd = true;
      if (!alreadyReachedOnce) {
        const firstOtherBlank = blanks.find((i) => i !== currentIdx);
        if (firstOtherBlank !== undefined) {
          live.player.assignment.currentIndex = firstOtherBlank;
          const mapped = mapAssignmentStateToPlayerState();
          if (mapped) renderPlayerState(mapped);
          if (live.player.assignment.reviewMode) renderReviewNavigator();
          return;
        }
        // Only the current question is blank — fall through to the modal.
      }
      // Clamp in place so the question stays visible behind the dialog.
      live.player.assignment.currentIndex = clampAssignmentIndex(requested, total);
      const mapped = mapAssignmentStateToPlayerState();
      if (mapped) renderPlayerState(mapped);
      if (live.player.assignment.reviewMode) renderReviewNavigator();
      showUnansweredConfirmModal(blanks);
      return;
    }
  }
  live.player.assignment.currentIndex = clampAssignmentIndex(requested, total);
  const mapped = mapAssignmentStateToPlayerState();
  if (mapped) renderPlayerState(mapped);
  if (live.player.assignment.reviewMode) renderReviewNavigator();
}

function jumpToAssignmentQuestion(qIndex) {
  if (live.player.mode !== 'assignment') return;
  const total = Number(live.player.assignment.state?.attempt?.assignment?.totalQuestions || live.player.assignment.state?.attempt?.assignment?.quiz?.questions?.length || 0);
  if (total <= 0) return;
  const target = clampAssignmentIndex(Number(qIndex || 0), total);
  if (target !== live.player.assignment.currentIndex) {
    live.player.assignment.currentIndex = target;
    const mapped = mapAssignmentStateToPlayerState();
    if (mapped) renderPlayerState(mapped);
  }
  renderReviewNavigator();
  if (joinQuestionWrap) joinQuestionWrap.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// Builds (or refreshes) the horizontal "navigator strip" shown during review mode:
// one numbered chip per question with a status badge (correct/wrong/feedback/pending/unanswered).
// Tap a chip to jump to that question. The active chip is highlighted and auto-scrolled into view.
function renderReviewNavigator() {
  if (!live.player.assignment?.reviewMode) {
    const existing = document.getElementById('reviewNavigator');
    if (existing) existing.remove();
    document.body.classList.remove('review-mode-active');
    return;
  }
  const state = live.player.assignment.state;
  const questions = Array.isArray(state?.attempt?.assignment?.quiz?.questions) ? state.attempt.assignment.quiz.questions : [];
  if (!questions.length) return;

  const answersByQ = (state?.attempt?.answersByQ && typeof state.attempt.answersByQ === 'object') ? state.attempt.answersByQ : {};
  const autoMap = new Map();
  (Array.isArray(state?.attempt?.answersWithCorrectness) ? state.attempt.answersWithCorrectness : []).forEach((a) => {
    if (a && Number.isFinite(Number(a.qIndex))) autoMap.set(Number(a.qIndex), a);
  });

  let nav = document.getElementById('reviewNavigator');
  if (!nav) {
    nav = document.createElement('div');
    nav.id = 'reviewNavigator';
    nav.className = 'review-navigator';
    // Translate vertical wheel into horizontal scroll along the chip strip.
    // Only intercepts when there's actually horizontal overflow, so the page
    // can still scroll normally on short quizzes.
    nav.addEventListener('wheel', (e) => {
      if (nav.scrollWidth <= nav.clientWidth) return;
      const delta = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (delta === 0) return;
      e.preventDefault();
      nav.scrollLeft += delta;
    }, { passive: false });
    document.body.appendChild(nav);
  }
  document.body.classList.add('review-mode-active');

  const currentIdx = Number(live.player.assignment.currentIndex || 0);
  nav.innerHTML = '';

  // Exit-review pill, pinned to the left (sticky so it stays visible while chips scroll)
  const exitChip = document.createElement('button');
  exitChip.type = 'button';
  exitChip.className = 'rev-chip-exit';
  exitChip.title = t('Exit review mode');
  exitChip.innerHTML = '<span class="rev-chip-exit-icon">✕</span><span class="rev-chip-exit-label">' + t('Exit Review') + '</span>';
  exitChip.addEventListener('click', () => {
    const ctx = live.player.assignment?.reviewExitContext || {};
    exitAssignmentReviewMode(ctx.code, ctx.checkData);
  });
  nav.appendChild(exitChip);

  questions.forEach((_, qIndex) => {
    const ans = answersByQ[String(qIndex)];
    const grade = ans?.teacherGrade;
    const hasFeedback = !!(grade?.graded && (grade.correction || grade.correctionAudioKey));
    const auto = autoMap.get(qIndex);

    let statusClass;
    let badge;
    if (hasFeedback) {
      statusClass = 'feedback'; badge = '💬';
    } else if (grade?.graded) {
      const pts = Number(grade.pointsAwarded || 0);
      statusClass = pts > 0 ? 'correct' : 'wrong';
      badge = pts > 0 ? '✓' : '✗';
    } else if (auto) {
      const partialScore = Number(auto.partialScore || 0);
      const partialTotal = Number(auto.partialTotal || 0);
      const isPartial = !auto.correct && isPartialCreditType(questions[qIndex]?.type) && partialScore > 0 && partialTotal > 0;
      statusClass = auto.correct ? 'correct' : (isPartial ? 'partial' : 'wrong');
      badge = auto.correct ? '✓' : (isPartial ? '◐' : '✗');
    } else if (!ans) {
      statusClass = 'unanswered'; badge = '⏸';
    } else {
      statusClass = 'pending'; badge = '⏳';
    }

    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = `rev-chip status-${statusClass}`;
    if (qIndex === currentIdx) chip.classList.add('active');
    chip.title = t('Question {n} — {status}', { n: qIndex + 1, status: t(statusClass) });
    chip.innerHTML = `<span class="rev-chip-num">${qIndex + 1}</span><span class="rev-chip-badge">${badge}</span>`;
    chip.addEventListener('click', () => jumpToAssignmentQuestion(qIndex));
    nav.appendChild(chip);
  });

  const active = nav.querySelector('.rev-chip.active');
  if (active && typeof active.scrollIntoView === 'function') {
    active.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
  }
}

function moveAssignmentToNextUnanswered() {
  if (live.player.mode !== 'assignment') return;
  const state = live.player.assignment.state;
  const total = Number(state?.attempt?.assignment?.totalQuestions || state?.attempt?.assignment?.quiz?.questions?.length || 0);
  if (total <= 0) return;

  if (!isAdaptiveAssignmentOpen() && leaveSlideAsSeen()) return;

  const answered = new Set(Array.isArray(state?.attempt?.answeredQIndexes) ? state.attempt.answeredQIndexes.map((x) => Number(x)) : []);
  const current = clampAssignmentIndex(live.player.assignment.currentIndex || 0, total);

  for (let step = 1; step <= total; step += 1) {
    const idx = (current + step) % total;
    if (!answered.has(idx)) {
      live.player.assignment.currentIndex = idx;
      const mapped = mapAssignmentStateToPlayerState();
      if (mapped) renderPlayerState(mapped);
      return;
    }
  }
}

function mapAssignmentStateToPlayerState() {
  const as = live.player.assignment.state;
  if (!as?.attempt?.assignment) return null;

  const attempt = as.attempt;
  const assignment = attempt.assignment;
  const quiz = assignment.quiz || {};
  const questions = Array.isArray(quiz.questions) ? quiz.questions : [];
  const idx = Math.max(0, Math.min(live.player.assignment.currentIndex, Math.max(0, questions.length - 1)));
  const question = questions[idx] || null;

  const answeredCurrent = (attempt.answeredQIndexes || []).includes(idx);
  const isInstantFeedback = assignment.feedbackMode === 'instant';
  const isReviewMode = !!live.player.assignment.reviewMode;
  const isShowResults = isInstantFeedback || isReviewMode || (assignment.feedbackMode === 'end' && attempt.submitted);

  let questionClosed = false;
  let revealedResult = null;
  let correctAnswer = null;
  let correctZones = undefined;

  if (isShowResults && answeredCurrent) {
    questionClosed = true;

    // First, try to find teacher grading or auto-grading result
    const rawAnswers = attempt?.answersByQ || {};
    const rawItem = rawAnswers[String(idx)];
    const teacherGrade = rawItem?.teacherGrade;

    const autoResults = Array.isArray(attempt?.answersWithCorrectness) ? attempt.answersWithCorrectness : [];
    const autoResult = autoResults.find(a => Number(a.qIndex) === idx);

    if (teacherGrade && teacherGrade.graded) {
      const pointsAwarded = Number(teacherGrade.pointsAwarded || 0);
      revealedResult = {
        // 🤖 An AI score is out of the question's points: a weak answer that
        // earns a little does not turn green.
        correct: teacherGrade.by === 'ai' ? pointsAwarded * 2 >= Number(question?.points || 0) : pointsAwarded > 0,
        pointsAwarded,
        correction: String(teacherGrade.correction || ''),
        correctionAudioKey: String(teacherGrade.correctionAudioKey || ''),
        graded: true,
        teacherGrade: teacherGrade,
      };
      // For open questions, there is no single "correct answer" to reveal usually, 
      // but we might show the expected answer if the quiz data has it.
      correctAnswer = autoResult?.correctAnswer || null;
    } else if (autoResult) {
      revealedResult = {
        correct: autoResult.correct,
        pointsAwarded: autoResult.points || 0,
        correction: '',
        graded: true,
        partialScore: Number(autoResult.partialScore || 0),
        partialTotal: Number(autoResult.partialTotal || 0),
      };
      correctAnswer = autoResult.correctAnswer;
      correctZones = autoResult.correctZones;
    } else {
      // If we are in review mode but no result found yet, maybe it's pending grading
      if (isReviewMode) {
        revealedResult = {
          graded: false,
          correction: '',
        };
      } else {
        questionClosed = false;
      }
    }
  }

  // 🤖 The AI's note on this saved answer (the server sends it only where
  // answers are shown): an extra accepted answer, a reason, or open feedback.
  const aiNote = isShowResults && answeredCurrent ? (attempt?.answersByQ?.[String(idx)]?.ai || null) : null;

  const player = {
    phase: question ? 'question' : 'results',
    pin: assignment.code,
    name: attempt.studentName || live.player.displayName || 'Student',
    currentIndex: idx,
    totalQuestions: Number(assignment.totalQuestions || questions.length || 0),
    score: Number(attempt?.metrics?.totalScore ?? attempt?.metrics?.autoScore ?? 0),
    questionStartedAt: attempt.startedAt || assignment.startedAt || 0,
    questionDeadlineAt: assignment.dueAt || null,
    questionClosed,
    questionCloseReason: questionClosed ? 'manual_reveal' : null,
    answeredCurrent,
    feedbackMode: String(assignment.feedbackMode || 'none'),
    releasedGrade: attempt?.releasedGrade ?? null,
    gradeReleasedAt: attempt?.gradeReleasedAt || null,
    assignmentSubmitted: !!attempt?.submitted,
    answeredQIndexes: [...new Set([...(Array.isArray(attempt?.answeredQIndexes) ? attempt.answeredQIndexes : []), ...assignmentLockedIndexes(attempt)])],
    question,
    correction: '',
    revealedResult,
    correctAnswer,
    correctZones: correctZones || undefined,
    aiNote,
  };

  // Retake-mode overrides: present the wrong question as a fresh attempt with
  // instant-feedback reveal, without mutating the underlying attempt record.
  const retake = live.player.assignment?.retake;
  if (retake?.active) {
    player.feedbackMode = 'instant';
    player.assignmentSubmitted = false;
    player.aiNote = null;
    if (retake.currentResult) {
      player.questionClosed = true;
      player.questionCloseReason = 'manual_reveal';
      player.answeredCurrent = true;
      player.revealedResult = {
        correct: !!retake.currentResult.correct,
        pointsAwarded: 0,
        correction: '',
        graded: true,
      };
      player.correctAnswer = String(retake.currentResult.correctAnswerText || '');
    } else {
      player.questionClosed = false;
      player.questionCloseReason = null;
      player.answeredCurrent = false;
      player.revealedResult = null;
      player.correctAnswer = null;
    }
  }

  return player;
}

async function loadAssignmentState() {
  const code = String(live.player.assignment.code || '').trim();
  const attemptId = String(live.player.assignment.attemptId || '').trim();
  if (!code || !attemptId) return;

  const data = await api(`/api/assignment/state?code=${encodeURIComponent(code)}&attemptId=${encodeURIComponent(attemptId)}`, { method: 'GET' });
  const previous = live.player.assignment.state?.attempt;
  const reopened = data?.attempt?.reopenedAt && !data.attempt.submitted;
  if (reopened && (previous?.id !== data.attempt.id || previous?.reopenedAt !== data.attempt.reopenedAt || live.player.assignment.reviewMode)) {
    live.player.assignment.reviewMode = false;
    live.player.assignment.reviewExitContext = null;
    live.player.assignment.pendingComplete = false;
    live.player.assignment.forceAutoAdvance = false;
    live.player.assignment.bypassAllAnsweredScreen = !data.attempt.adaptive;
    live.player.assignment.hasReachedEnd = false;
    live.player.assignment.listeningDoneAttempt = '';
    live.player.renderKey = null;
    _spellingBeeProgress.clear();
    _wordleProgress.clear();
    document.getElementById('reviewNavigator')?.remove();
    document.body.classList.remove('review-mode-active');
    if (joinSubmitBtn) { joinSubmitBtn.disabled = false; joinSubmitBtn.classList.remove('hidden'); }
  }
  live.player.assignment.state = data;
  if (isExamModeAssignment() && !data.attempt.submitted && !previous?.assignment?.examMode) {
    stopAllAssignmentAmbient();
  }

  const total = Number(data?.attempt?.assignment?.totalQuestions || data?.attempt?.assignment?.quiz?.questions?.length || 0);
  const isAutoAdvance = !!live.player.assignment.forceAutoAdvance;
  // On post-save advance, search forward from the question we just answered so the
  // student progresses sequentially. On first load (no currentIndex yet) start from 0.
  const searchFrom = isAutoAdvance ? (Number(live.player.assignment.currentIndex || 0) + 1) : 0;
  const autoIdx = deriveAssignmentCurrentIndex(data, searchFrom);
  if (isAutoAdvance || !Number.isFinite(Number(live.player.assignment.currentIndex))) {
    live.player.assignment.currentIndex = autoIdx;
    live.player.assignment.forceAutoAdvance = false;
  } else {
    live.player.assignment.currentIndex = clampAssignmentIndex(live.player.assignment.currentIndex, total);
  }

  let previewStartIndex = -1;
  if (editorPreviewNavigation?.initialQuestionId) {
    const questions = editorPreviewQuestions();
    const index = questions.findIndex(q => q.id === editorPreviewNavigation.initialQuestionId);
    editorPreviewNavigation.initialQuestionId = null;
    if (index >= 0) {
      live.player.assignment.currentIndex = index;
      previewStartIndex = index;
    }
  }

  // Wait for the student to dismiss the exam notice before playing the prompt.
  await maybeShowExamModeNoticeBeforeRender();

  const mapped = mapAssignmentStateToPlayerState();
  if (mapped) renderPlayerState(mapped);
  if (previewStartIndex >= 0) scrollEditorPreviewQuestion(previewStartIndex);
  renderInstantFeedbackFromState();
  maybeActivateExamModeFocusTracking();
}

// Load and display previous attempts for a student (disabled: requested removal of history panel)
async function loadAttemptHistory(code, studentKey) {
  // Remove any existing panels and exit
  const historyPanel = document.getElementById('joinHistoryPanel');
  if (historyPanel) historyPanel.remove();
  const feedbackPanel = document.getElementById('joinFeedbackPanel');
  if (feedbackPanel) feedbackPanel.remove();
  return;
}

function collectTeacherFeedbackItems(state) {
  const answers = state?.attempt?.answersByQ || {};
  const questions = state?.attempt?.assignment?.quiz?.questions || [];
  const items = [];
  for (const [qIdx, answer] of Object.entries(answers)) {
    const idx = Number(qIdx);
    const question = questions[idx];
    if (!question) continue;
    const grade = answer?.teacherGrade;
    if (grade?.graded && (grade?.correction || grade?.correctionAudioKey)) {
      const promptText = String(question.prompt || `Question ${idx + 1}`);
      const rawAnswer = answer?.answer;
      items.push({
        qIndex: idx,
        question: promptText,
        questionType: String(question.type || ''),
        questionImage: question.imageData || '',
        questionAudioData: question.audioData || '',
        questionAudioMode: question.audioMode || '',
        questionAudioText: question.audioText || '',
        questionAudioLang: question.language || '',
        questionMedia: question.media || null,
        studentAnswer: typeof rawAnswer === 'string' ? rawAnswer : '',
        studentAnswerRaw: rawAnswer,
        correction: grade.correction || '',
        correctionAudioKey: grade.correctionAudioKey || '',
        pointsAwarded: Number(grade.pointsAwarded || 0),
        pointsPossible: Number(question.points || 0),
        gradedAt: grade.gradedAt,
      });
    }
  }
  items.sort((a, b) => a.qIndex - b.qIndex);
  return items;
}

// Show teacher feedback for graded open answers
async function showTeacherFeedback(code, attemptId) {
  try {
    let state = live.player.assignment?.state;
    if (!state?.attempt?.answersByQ) {
      state = await api(`/api/assignment/state?code=${encodeURIComponent(code)}&attemptId=${encodeURIComponent(attemptId)}`, { method: 'GET' });
    }

    const feedbackItems = collectTeacherFeedbackItems(state);
    if (feedbackItems.length === 0) return;

    let feedbackPanel = document.getElementById('joinFeedbackPanel');
    if (!feedbackPanel) {
      feedbackPanel = document.createElement('div');
      feedbackPanel.id = 'joinFeedbackPanel';
      feedbackPanel.style.cssText = 'background:rgba(63,185,80,0.1);border:1px solid rgba(63,185,80,0.3);border-radius:8px;padding:12px 16px;margin-top:12px;';
      const historyPanel = document.getElementById('joinHistoryPanel');
      if (historyPanel) historyPanel.parentNode.insertBefore(feedbackPanel, historyPanel.nextSibling);
    }

    const base = loadBackendUrl() || DEFAULT_BACKEND_URL;
    const feedbackHtml = feedbackItems.map(item => {
      let audioHtml = '';
      if (item.correctionAudioKey) {
        let src = item.correctionAudioKey;
        if (!src.startsWith('http')) src = `${base}/api/media/${src}`;
        audioHtml = `<div style="margin-top:6px;"><audio controls src="${escapeHtml(src)}" style="height:28px;"></audio></div>`;
      }
      const earned = Number(item.pointsAwarded || 0);
      const possible = Number(item.pointsPossible || 0);
      const scoreColor = earned > 0 ? '#3fb950' : '#f85149';
      const scoreLabel = possible > 0 ? `${earned} / ${possible} pts` : `${earned} pts`;
      const scoreBadge = `<span style="background:${scoreColor};color:white;border-radius:10px;padding:1px 8px;font-size:11px;font-weight:bold;margin-left:6px;">${escapeHtml(scoreLabel)}</span>`;
      return `
        <div class="feedback-item" data-q-index="${item.qIndex}" role="button" tabindex="0"
             style="padding:10px 8px;border-bottom:1px solid rgba(63,185,80,0.2);font-size:13px;cursor:pointer;border-radius:6px;transition:background 0.15s;"
             title="Tap to jump to question ${item.qIndex + 1}">
          <div style="color:#8b949e;margin-bottom:4px;font-style:italic;">
            <span style="background:#3fb950;color:white;border-radius:10px;padding:1px 8px;font-size:11px;font-weight:bold;margin-right:6px;">Q${item.qIndex + 1}</span>
            "${escapeHtml(item.question)}"
            ${scoreBadge}
          </div>
          <div style="color:#3fb950; display:flex; flex-direction:column;">
            ${item.correction ? `<span>${t('💬 Teacher:')} ${buildCorrectionDiffHtml(item.correction, item.studentAnswer || '')}</span>` : ''}
            ${audioHtml}
          </div>
        </div>
      `;
    }).join('');

    feedbackPanel.innerHTML = `
      <div style="font-weight:bold;color:#3fb950;margin-bottom:8px;">${t('💬 Teacher Feedback')} (${feedbackItems.length}) — ${t('tap to jump')}</div>
      ${feedbackHtml}
    `;
    feedbackPanel.style.display = 'block';

    // Wire up click + keyboard activation on each feedback item
    feedbackPanel.querySelectorAll('.feedback-item').forEach((el) => {
      const qIndex = Number(el.getAttribute('data-q-index') || -1);
      if (!Number.isFinite(qIndex) || qIndex < 0) return;
      const activate = (ev) => {
        if (ev.type === 'keydown' && ev.key !== 'Enter' && ev.key !== ' ') return;
        ev.preventDefault();
        // Don't hijack clicks on inner audio controls
        if (ev.target && ev.target.closest && ev.target.closest('audio')) return;
        jumpToAssignmentQuestion(qIndex);
      };
      el.addEventListener('click', activate);
      el.addEventListener('keydown', activate);
      el.addEventListener('mouseenter', () => { el.style.background = 'rgba(63,185,80,0.10)'; });
      el.addEventListener('mouseleave', () => { el.style.background = ''; });
    });

    // Surface the stepped overlay first so the student doesn't miss the teacher's commentary
    showTeacherFeedbackOverlay(feedbackItems);
  } catch (e) {
    console.log('Could not load teacher feedback:', e);
  }
}

function dismissTeacherFeedbackOverlay() {
  const existing = document.getElementById('teacherFeedbackOverlay');
  if (!existing) return;
  if (existing._tfOnKey) document.removeEventListener('keydown', existing._tfOnKey);
  existing.remove();
}

function resolveMediaSrc(key, base) {
  const src = String(key || '');
  if (!src) return '';
  if (src.startsWith('http') || src.startsWith('data:')) return src;
  return `${base}/api/media/${src}`;
}

function buildTfStudentAnswerHtml(item, base) {
  const raw = item.studentAnswerRaw;
  if (raw == null || raw === '') return '';

  let inner = '';
  if (item.questionType === 'voice_record' && raw && typeof raw === 'object' && raw.audioUrl) {
    const src = resolveMediaSrc(raw.audioUrl, base);
    const transcript = String(raw.transcript || '').trim();
    inner = `
      <audio controls preload="metadata" src="${escapeHtml(src)}"></audio>
      ${transcript ? `<div class="tf-answer-text">${escapeHtml(transcript)}</div>` : ''}
    `;
  } else if (item.questionType === 'image_open' && raw && typeof raw === 'object' && raw.imageUrl) {
    const src = resolveMediaSrc(raw.imageUrl, base);
    inner = `<img class="tf-answer-image" src="${escapeHtml(src)}" alt="${t('Your image answer')}" />`;
  } else if (item.questionType === 'speaking') {
    inner = `<div class="tf-answer-text tf-answer-muted">${t('🗣️ Spoke aloud — no recording captured for this answer type.')}</div>`;
  } else if (typeof raw === 'string' && raw.trim()) {
    inner = `<div class="tf-answer-text">${escapeHtml(raw)}</div>`;
  } else if (typeof raw === 'object') {
    inner = `<pre class="tf-answer-text tf-answer-pre">${escapeHtml(JSON.stringify(raw, null, 2))}</pre>`;
  } else {
    return '';
  }

  return `
    <details class="tf-collapse" open>
      <summary>${t('📨 Your answer')}</summary>
      <div class="tf-collapse-body">${inner}</div>
    </details>`;
}

function buildTfQuestionMediaHtml(item, base) {
  const parts = [];

  if (item.questionImage) {
    const src = resolveMediaSrc(item.questionImage, base);
    parts.push(`<img class="tf-q-image" src="${escapeHtml(src)}" alt="Question image" />`);
  }

  if (item.questionAudioMode === 'file' && item.questionAudioData) {
    const src = resolveMediaSrc(item.questionAudioData, base);
    parts.push(`<audio controls preload="metadata" src="${escapeHtml(src)}"></audio>`);
  } else if (item.questionAudioText) {
    parts.push(`<div class="tf-q-audio-text">🔊 <em>${escapeHtml(item.questionAudioText)}</em></div>`);
  }

  const videoCfg = assignmentVideoEmbedConfig(item.questionMedia);
  if (videoCfg && videoCfg.src) {
    parts.push(`<iframe class="tf-q-video" src="${escapeHtml(videoCfg.src)}" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>`);
  }

  if (parts.length === 0) return '';

  return `
    <details class="tf-collapse">
      <summary>🎞️ Question media</summary>
      <div class="tf-collapse-body tf-q-media-body">${parts.join('')}</div>
    </details>`;
}

// Modal that walks the student through every question with teacher commentary
// (written or voice) before they freely browse the rest of the review.
function showTeacherFeedbackOverlay(items) {
  if (!Array.isArray(items) || items.length === 0) return;
  dismissTeacherFeedbackOverlay();

  const base = loadBackendUrl() || DEFAULT_BACKEND_URL;
  let cursor = 0;

  const overlay = document.createElement('div');
  overlay.id = 'teacherFeedbackOverlay';
  overlay.className = 'teacher-feedback-overlay';

  const card = document.createElement('div');
  card.className = 'teacher-feedback-card';
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  card.setAttribute('aria-labelledby', 'tfOverlayTitle');

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'tf-close-btn';
  closeBtn.setAttribute('aria-label', 'Close feedback overlay');
  closeBtn.textContent = '✕';
  closeBtn.addEventListener('click', dismissTeacherFeedbackOverlay);
  card.appendChild(closeBtn);

  const header = document.createElement('div');
  header.className = 'tf-header';
  const titleEl = document.createElement('h3');
  titleEl.id = 'tfOverlayTitle';
  titleEl.textContent = t('💬 Teacher Feedback');
  const subtitleEl = document.createElement('div');
  subtitleEl.className = 'tf-subtitle';
  header.appendChild(titleEl);
  header.appendChild(subtitleEl);
  card.appendChild(header);

  const body = document.createElement('div');
  body.className = 'tf-body';
  card.appendChild(body);

  const footer = document.createElement('div');
  footer.className = 'tf-footer';

  const prevBtn = document.createElement('button');
  prevBtn.type = 'button';
  prevBtn.className = 'tf-nav-btn tf-prev';
  prevBtn.innerHTML = '<span aria-hidden="true">←</span> ' + t('Previous');

  const viewBtn = document.createElement('button');
  viewBtn.type = 'button';
  viewBtn.className = 'tf-view-btn';
  viewBtn.textContent = t('Open this question');

  const nextBtn = document.createElement('button');
  nextBtn.type = 'button';
  nextBtn.className = 'tf-nav-btn tf-next';
  nextBtn.innerHTML = t('Next') + ' <span aria-hidden="true">→</span>';

  footer.appendChild(prevBtn);
  footer.appendChild(viewBtn);
  footer.appendChild(nextBtn);
  card.appendChild(footer);

  const dismissHint = document.createElement('div');
  dismissHint.className = 'tf-dismiss-hint';
  dismissHint.textContent = t('Close to review the rest of the quiz');
  card.appendChild(dismissHint);

  function render() {
    const item = items[cursor];
    if (!item) return;
    subtitleEl.textContent = t('{cur} of {total}', { cur: cursor + 1, total: items.length });

    const promptText = String(item.question || `Question ${item.qIndex + 1}`);
    const corrText = String(item.correction || '');
    let audioHtml = '';
    if (item.correctionAudioKey) {
      let src = String(item.correctionAudioKey || '');
      if (!src.startsWith('http')) src = `${base}/api/media/${src}`;
      audioHtml = `
        <div class="tf-row">
          <div class="tf-row-label">${t('🎙️ Voice feedback')}</div>
          <audio controls preload="metadata" src="${escapeHtml(src)}"></audio>
        </div>`;
    }
    const corrHtml = corrText ? `
      <div class="tf-row">
        <div class="tf-row-label">${t('📝 Teacher wrote')}</div>
        <div class="tf-correction-text">${buildCorrectionDiffHtml(corrText, item.studentAnswer || '')}</div>
      </div>` : '';

    const studentAnswerHtml = buildTfStudentAnswerHtml(item, base);
    const questionMediaHtml = buildTfQuestionMediaHtml(item, base);

    const earned = Number(item.pointsAwarded || 0);
    const possible = Number(item.pointsPossible || 0);
    const scoreLabel = possible > 0 ? `${earned} / ${possible}` : `${earned}`;
    const scoreStatus = earned > 0 ? 'tf-score-positive' : 'tf-score-zero';
    const scoreHtml = `
      <div class="tf-row tf-score-row ${scoreStatus}">
        <div class="tf-row-label">${t('🏅 Score')}</div>
        <div class="tf-score-value">${escapeHtml(scoreLabel)} <span class="tf-score-unit">pts</span></div>
      </div>`;

    body.innerHTML = `
      <div class="tf-q-tag">Q${item.qIndex + 1}</div>
      <div class="tf-q-prompt">${escapeHtml(promptText)}</div>
      ${questionMediaHtml}
      ${studentAnswerHtml}
      ${scoreHtml}
      ${corrHtml}
      ${audioHtml}
    `;

    prevBtn.disabled = cursor === 0;
    nextBtn.disabled = cursor === items.length - 1;
  }

  prevBtn.addEventListener('click', () => {
    if (cursor > 0) { cursor -= 1; render(); }
  });
  nextBtn.addEventListener('click', () => {
    if (cursor < items.length - 1) { cursor += 1; render(); }
  });
  viewBtn.addEventListener('click', () => {
    const item = items[cursor];
    dismissTeacherFeedbackOverlay();
    if (item) jumpToAssignmentQuestion(item.qIndex);
  });

  // Only close on a click that *both* started and ended on the backdrop —
  // otherwise selecting text inside the card and releasing outside would dismiss it.
  let mouseDownOnBackdrop = false;
  overlay.addEventListener('mousedown', (e) => {
    mouseDownOnBackdrop = e.target === overlay;
  });
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay && mouseDownOnBackdrop) dismissTeacherFeedbackOverlay();
    mouseDownOnBackdrop = false;
  });

  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      dismissTeacherFeedbackOverlay();
    } else if (e.key === 'ArrowLeft' && cursor > 0) {
      e.preventDefault();
      cursor -= 1;
      render();
    } else if (e.key === 'ArrowRight' && cursor < items.length - 1) {
      e.preventDefault();
      cursor += 1;
      render();
    }
  };
  document.addEventListener('keydown', onKey);
  overlay._tfOnKey = onKey;

  overlay.appendChild(card);
  document.body.appendChild(overlay);
  render();
}

async function startAssignmentAttempt(skipCheck) {
  const code = String(live.player.assignment.code || '').trim();
  if (!code) throw new Error('Assignment code required.');

  let username = '';
  let studentKey = '';

  if (live.player.randomNamesMode) {
    if (!live.player.displayName) {
      try {
        const res = await api('/api/player/random-name', { method: 'GET' });
        live.player.displayName = String(res?.name || '').trim() || `Player${Math.floor(Math.random() * 999)}`;
      } catch {
        live.player.displayName = `Player${Math.floor(Math.random() * 999)}`;
      }
    }
    username = live.player.displayName;
    // Anonymous mode has no account, so the client still derives a local key.
    studentKey = makeAssignmentStudentKey(username);
    if (!studentKey) throw new Error('Could not create a player name. Please reload.');
  } else {
    if (!studentSession.signedIn) {
      await applyIdentityMode(true);
      throw new Error('Please sign in with your school account first.');
    }
    // The backend derives the real key from the signed session; anything sent
    // from here would be ignored.
    username = studentSession.displayName;
  }

  // Check if student has previous attempts (unless skipping check for retake)
  if (!skipCheck) {
    try {
      const checkData = await api('/api/assignment/check-status', {
        method: 'POST',
        body: { code, studentKey },
      });

      if (checkData?.hasSubmittedAttempts) {
        // Student has at least one completed attempt — always show choice modal
        // to allow them to "Review" past work even if they have an "Open" one to continue.
        showReviewRetakeChoice(checkData, code, studentKey, username);
        return;
      }
      // If there's an open (unsubmitted) attempt, fall through to /start which will resume it
    } catch (e) {
      if (isStudentAuthError(e)) { await handleStudentAuthLoss(e.message); return; }
      // If check-status fails for another reason, just continue silently
      console.warn('check-status failed, continuing:', e?.message);
    }
  }

  await proceedWithAssignmentStart(code, studentKey, username);
}

// A student route rejected our session (expired, revoked, or never present).
function isStudentAuthError(err) {
  return String(err?.code || '') === 'signin';
}

async function proceedWithAssignmentStart(code, studentKey, username) {
  const data = await api('/api/assignment/start', {
    method: 'POST',
    body: {
      code,
      studentKey,
      studentName: username,
    },
  });

  live.player.assignment.attemptId = data?.attempt?.id || null;
  live.player.assignment.state = null;
  live.player.displayName = data?.attempt?.studentName || username;
  setJoinTitle(`${live.player.displayName} · ${code}`);
  setJoinAvatar(null);
  // Reset ambient state for new assignment
  cancelPendingAssignmentQuestionAutoplay();
  stopAssignmentQuestionAudioPlayback();
  lastRenderedQuestionIndex = -1;
  lastClosedQuestionIndex = -1;
  assignmentFinalPlayed = false;
  lastAssignmentAudioKey = '';
  live.player.assignment.suppressAmbientResume = false;
  _spellingBeeProgress.clear(); // fresh attempt → drop any prior in-progress rounds
  _wordleProgress.clear();
  if (joinStepIdentityEl) joinStepIdentityEl.classList.add('hidden');
  hideLoginError();
  if (joinStepPinEl) joinStepPinEl.classList.add('hidden');
  if (rerollNameBtn) rerollNameBtn.classList.add('hidden');
  if (joinSubmitBtn) joinSubmitBtn.innerHTML = t('Save answer') + ' <kbd>\u21b5</kbd>';

  // Show attempt number info
  if (data?.alreadyStarted) {
    setStatus(joinStatusEl, t('Resumed previous attempt ✅'), 'ok');
  } else {
    setStatus(joinStatusEl, t('New attempt started ✅'), 'ok');
    if (data?.attempt?.attemptNumber) {
      const num = data.attempt.attemptNumber;
      const suffix = num === 1 ? 'st' : num === 2 ? 'nd' : num === 3 ? 'rd' : 'th';
      setStatus(joinStatusEl, t('Attempt {n}{suffix} started ✅', { n: num, suffix }), 'ok');
    }
  }

  // Load attempt history and teacher feedback
  loadAttemptHistory(code, studentKey).catch(() => { });

  if (live.player.assignment.pollingTimer) clearInterval(live.player.assignment.pollingTimer);
  live.player.assignment.pollingTimer = setInterval(() => {
    loadAssignmentState().catch((err) => {
      const msg = String(err?.message || 'Could not refresh assignment state.');
      setStatus(joinStatusEl, msg, 'bad');
    });
  }, 5000);

  // Adaptive attempts resume on the question being served (there is no going
  // back to earlier ones), not on question 1.
  if (data?.attempt?.adaptive && !data.attempt.submitted) {
    live.player.assignment.currentIndex = Number(data.attempt.adaptive.step || 0);
  }

  await loadAssignmentState();
}

function dismissReviewRetakeModal() {
  const overlay = document.getElementById('reviewRetakeOverlay');
  if (overlay) overlay.remove();
}

async function deleteOwnAttempt(code, attemptId, studentKey, username, prevCheckData) {
  try {
    await api('/api/assignment/delete-my-attempt', {
      method: 'POST',
      body: { code, attemptId, studentKey },
    });
  } catch (err) {
    window.alert(t('Could not delete attempt: {msg}', { msg: err.message }));
    return;
  }

  try {
    const fresh = await api('/api/assignment/check-status', {
      method: 'POST',
      body: { code, studentKey },
    });
    dismissReviewRetakeModal();
    if (fresh?.hasSubmittedAttempts || fresh?.hasOpenAttempt) {
      showReviewRetakeChoice(fresh, code, studentKey, username);
    } else {
      // Nothing left to manage — return the student to the identity step
      // so they can start a fresh attempt.
      if (joinStepIdentityEl) joinStepIdentityEl.classList.remove('hidden');
      setStatus(joinStatusEl, t('All previous attempts deleted. Ready to start fresh ✅'), 'ok');
    }
  } catch (err) {
    // If refresh fails, fall back to closing the modal silently.
    dismissReviewRetakeModal();
    setStatus(joinStatusEl, t('Attempt deleted, but refresh failed: {msg}', { msg: err.message }), 'bad');
  }
}

function showReviewRetakeChoice(checkData, code, studentKey, username) {
  dismissReviewRetakeModal();

  const overlay = document.createElement('div');
  overlay.id = 'reviewRetakeOverlay';
  overlay.className = 'review-retake-overlay';

  const card = document.createElement('div');
  card.className = 'review-retake-card';

  // Title
  const h3 = document.createElement('h3');
  h3.textContent = checkData.assignmentTitle || 'Assignment';
  card.appendChild(h3);

  // Subtitle
  const sub = document.createElement('div');
  sub.className = 'review-retake-subtitle';
  const used = Number(checkData.attemptsUsed || 0);
  const limit = Number(checkData.attemptsLimit || 0);
  const limitText = limit === 0 ? t('unlimited') : `${limit}`;
  sub.textContent = t('{used} attempt(s) completed · Limit: {limit}', { used, limit: limitText });
  card.appendChild(sub);

  // In exam mode with a single allowed attempt, students must not be able to
  // delete their attempt — doing so would reset the limit and hand them an
  // extra try. Suppress the trash control entirely in that case.
  const allowDelete = !(checkData.examMode && limit === 1);

  // Helper: build the trash button used by both completed and unfinished rows.
  const makeDeleteButton = (attemptId, attemptLabel) => {
    const del = document.createElement('span');
    del.className = 'rr-attempt-delete';
    del.setAttribute('role', 'button');
    del.setAttribute('tabindex', '0');
    del.setAttribute('aria-label', t('Delete {label}', { label: attemptLabel }));
    del.title = t('Delete {label}', { label: attemptLabel });
    del.textContent = '🗑️';
    const trigger = (e) => {
      e.stopPropagation();
      e.preventDefault();
      const ok = window.confirm(t('Delete {label}? This cannot be undone.', { label: attemptLabel }));
      if (!ok) return;
      deleteOwnAttempt(code, attemptId, studentKey, username, checkData);
    };
    del.addEventListener('click', trigger);
    del.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') trigger(e);
    });
    return del;
  };

  // Previous attempts list (completed + optionally the unfinished one)
  const attempts = Array.isArray(checkData.previousAttempts) ? checkData.previousAttempts : [];
  const openAttempt = checkData.openAttempt || (checkData.hasOpenAttempt && checkData.openAttemptId
    ? { id: checkData.openAttemptId, startedAt: null, attemptNumber: null }
    : null);
  const hasAnyRow = attempts.length > 0 || !!openAttempt;
  if (hasAnyRow) {
    const list = document.createElement('ul');
    list.className = 'review-retake-attempts';

    // Unfinished attempt row (rendered first when present).
    if (openAttempt) {
      const li = document.createElement('li');
      li.className = 'rr-attempt-li';

      const row = document.createElement('div');
      row.className = 'review-retake-attempt-row rr-attempt-row-open';
      row.title = t('Unfinished attempt');

      const label = document.createElement('span');
      label.className = 'rr-attempt-label';
      label.textContent = openAttempt.attemptNumber
        ? `Attempt ${openAttempt.attemptNumber}`
        : 'In progress';

      const badge = document.createElement('span');
      badge.className = 'rr-attempt-badge rr-attempt-badge-open';
      badge.textContent = t('Unfinished');

      const date = document.createElement('span');
      date.className = 'rr-attempt-date';
      date.textContent = openAttempt.startedAt
        ? `Started ${new Date(openAttempt.startedAt).toLocaleDateString()}`
        : '';

      row.append(label, badge, date);
      li.appendChild(row);
      if (allowDelete) {
        li.appendChild(makeDeleteButton(openAttempt.id, openAttempt.attemptNumber
          ? t('Attempt {n} (unfinished)', { n: openAttempt.attemptNumber })
          : t('unfinished attempt')));
      }
      list.appendChild(li);
    }

    attempts.slice(0, 5).forEach((a) => {
      const li = document.createElement('li');
      li.className = 'rr-attempt-li';

      const row = document.createElement('button');
      row.className = 'review-retake-attempt-row rr-btn-review-inline';
      row.type = 'button';

      const gradedCount = Number(a.teacherGradedCount || 0);
      const feedbackCount = Number(a.teacherFeedbackCount || 0);
      const hasNew = !!a.hasNewTeacherActivity;
      const totalTeacher = gradedCount;

      if (totalTeacher > 0) {
        const parts = [];
        if (gradedCount > 0) parts.push(t('{n} graded', { n: gradedCount }));
        if (feedbackCount > 0) parts.push(t('{n} with feedback', { n: feedbackCount }));
        row.title = `${hasNew ? t('New from teacher · ') : ''}${parts.join(' · ')}. ${t('Click to review.')}`;
      } else {
        row.title = t('Click to review this attempt');
      }

      row.addEventListener('click', () => {
        dismissReviewRetakeModal();
        enterAssignmentReviewMode(code, a.id, username, checkData);
      });

      const label = document.createElement('span');
      label.className = 'rr-attempt-label';
      label.textContent = t('Attempt {n}', { n: a.attemptNumber || '?' });

      const score = document.createElement('span');
      score.className = 'rr-attempt-score';
      score.textContent = a.gradeReleasedAt && a.releasedGrade != null
        ? t('Grade: {n}/100', { n: a.releasedGrade })
        : (checkData.feedbackMode === 'none' ? t('Grade not released') : t('{n} pts', { n: Number(a.totalScore || 0) }));

      const date = document.createElement('span');
      date.className = 'rr-attempt-date';
      date.textContent = a.submittedAt ? new Date(a.submittedAt).toLocaleDateString() : '';

      row.append(label, score, date);

      if (totalTeacher > 0) {
        const badge = document.createElement('span');
        badge.className = 'rr-attempt-badge' + (hasNew ? ' is-new' : '');
        const icon = feedbackCount > 0 ? '💬' : '📝';
        badge.textContent = `${icon} ${totalTeacher}`;
        if (hasNew) {
          const dot = document.createElement('span');
          dot.className = 'rr-attempt-badge-dot';
          dot.setAttribute('aria-hidden', 'true');
          badge.appendChild(dot);
        }
        row.appendChild(badge);
      }

      li.appendChild(row);
      if (allowDelete) {
        li.appendChild(makeDeleteButton(a.id, t('Attempt {n}', { n: a.attemptNumber || '?' })));
      }
      list.appendChild(li);
    });

    card.appendChild(list);
  }

  // Action buttons
  const actions = document.createElement('div');
  actions.className = 'review-retake-actions';
  if (!checkData.canRetake) actions.classList.add('single-action');

  // Review button — only available if the list implies we need a generic fallback
  if (attempts.length === 0) {
    const reviewBtn = document.createElement('button');
    reviewBtn.className = 'rr-btn rr-btn-review';
    reviewBtn.type = 'button';
    reviewBtn.innerHTML = `
      <span class="rr-btn-icon">📖</span>
      <span class="rr-btn-label">${t('Review')}</span>
      <span class="rr-btn-hint">${t('View your answers')}</span>
    `;
    reviewBtn.addEventListener('click', () => {
      const latestAttempt = checkData.pastAttempts?.[0]; // Fallback to raw array
      if (!latestAttempt?.id) return;
      dismissReviewRetakeModal();
      enterAssignmentReviewMode(code, latestAttempt.id, username, checkData);
    });
    actions.appendChild(reviewBtn);
  } else {
    actions.classList.add('single-action'); // Retake/Continue takes full width
  }

  // Retake or Continue button
  if (checkData.canRetake || checkData.hasOpenAttempt) {
    const isContinue = !!checkData.hasOpenAttempt;
    const actionBtn = document.createElement('button');
    actionBtn.className = isContinue ? 'rr-btn rr-btn-continue' : 'rr-btn rr-btn-retake';
    actionBtn.type = 'button';
    actionBtn.innerHTML = `
      <span class="rr-btn-icon">${isContinue ? '▶️' : '🔄'}</span>
      <span class="rr-btn-label">${isContinue ? t('Continue') : t('Retake')}</span>
      <span class="rr-btn-hint">${isContinue ? t('Resume your current attempt') : t('Start a new attempt')}</span>
    `;
    actionBtn.addEventListener('click', async () => {
      dismissReviewRetakeModal();
      try {
        await proceedWithAssignmentStart(code, studentKey, username);
      } catch (err) {
        setStatus(joinStatusEl, err.message, 'bad');
        showLoginError(err.message);
      }
    });
    actions.appendChild(actionBtn);
  } else {
    const msg = document.createElement('div');
    msg.className = 'rr-exhausted-msg';
    msg.textContent = t('All attempts have been used. You can review your answers.');
    card.appendChild(msg);
  }

  card.appendChild(actions);
  overlay.appendChild(card);
  document.body.appendChild(overlay);

  // Close on overlay click (outside card)
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) dismissReviewRetakeModal();
  });
}

async function enterAssignmentReviewMode(code, attemptId, username, checkData) {
  try {
    // Set up assignment state for review
    live.player.assignment.attemptId = attemptId;
    live.player.assignment.currentIndex = 0;
    live.player.displayName = username;
    setJoinTitle(`${username} · ${code} · Review`);
    setJoinAvatar(null);

    if (joinStepIdentityEl) joinStepIdentityEl.classList.add('hidden');
    if (joinStepPinEl) joinStepPinEl.classList.add('hidden');
    if (rerollNameBtn) rerollNameBtn.classList.add('hidden');
    hideLoginError();

    // Explicit review mode flag
    live.player.assignment.reviewMode = true;

    // Hide submit — this is read-only
    if (joinSubmitBtn) { joinSubmitBtn.disabled = true; joinSubmitBtn.classList.add('hidden'); }

    // Load the attempt state
    await loadAssignmentState();
    // The teacher may have reopened it since the attempt chooser was loaded.
    if (!live.player.assignment.state?.attempt?.submitted) return;

    // Notify backend that attempt was reviewed (fire and forget)
    api('/api/assignment/mark-reviewed', {
      method: 'POST',
      body: { code, attemptId }
    }).catch(err => console.warn('Failed to mark reviewed:', err));

    // Force show all questions as closed (read-only)
    const state = live.player.assignment.state;
    if (state?.attempt) state.attempt.submitted = true;

    // Render
    const mapped = mapAssignmentStateToPlayerState();
    if (mapped) {
      mapped.assignmentSubmitted = true;
      mapped.questionClosed = true;
      renderPlayerState(mapped);
    }

    // Show end-feedback results panel if applicable
    renderInstantFeedbackFromState();

    // Show teacher feedback if available
    showTeacherFeedback(code, attemptId).catch(() => { });

    // Stash exit context so the navigator's Exit chip can call exitAssignmentReviewMode
    live.player.assignment.reviewExitContext = { code, checkData };

    // Build the per-question navigator strip (includes the Exit chip)
    renderReviewNavigator();

    setStatus(joinStatusEl, t('Reviewing submitted attempt ✅'), 'ok');
  } catch (err) {
    setStatus(joinStatusEl, t('Review error: {msg}', { msg: err.message }), 'bad');
  }
}

function exitAssignmentReviewMode(code, checkData) {
  live.player.assignment.reviewMode = false;
  live.player.assignment.reviewExitContext = null;
  dismissTeacherFeedbackOverlay();
  // Remove navigator strip
  const nav = document.getElementById('reviewNavigator');
  if (nav) nav.remove();
  document.body.classList.remove('review-mode-active');

  // Remove results panel
  const panel = document.getElementById('assignmentResultsPanel');
  if (panel) panel.remove();
  document.getElementById('assignmentResultsHandle')?.remove();
  document.getElementById('assignmentReleasedGrade')?.remove();

  // Remove feedback panel
  const fp = document.getElementById('joinFeedbackPanel');
  if (fp) fp.remove();

  // Reset attempt state
  live.player.assignment.attemptId = null;
  live.player.assignment.state = null;
  live.player.assignment.currentIndex = 0;
  live.player.assignment.resultsDrawerOpen = true;
  live.player.assignment.pendingComplete = false;
  live.player.assignment.bypassAllAnsweredScreen = false;
  live.player.assignment.hasReachedEnd = false;

  // Re-show submit button
  if (joinSubmitBtn) { joinSubmitBtn.disabled = false; joinSubmitBtn.classList.remove('hidden'); }

  // Clear the question area
  if (joinQuestionWrap) joinQuestionWrap.classList.add('hidden');
  hideAssignmentCompleteMessage();

  // Show the choice modal again if we have check data
  if (checkData) {
    const studentKey = live.player.randomNamesMode
      ? makeAssignmentStudentKey(live.player.displayName || '')
      : '';
    showReviewRetakeChoice(checkData, code, studentKey, live.player.displayName || '');
  } else {
    // Fallback — show identity step
    if (joinStepIdentityEl) joinStepIdentityEl.classList.remove('hidden');
  }
}

async function finalizeAssignmentAttempt({ force = false } = {}) {
  try {
    if (live.player.mode !== 'assignment') return;
    const code = String(live.player.assignment.code || '').trim();
    const attemptId = String(live.player.assignment.attemptId || '').trim();
    if (!code || !attemptId) throw new Error('Start assignment first.');
    cancelPendingAssignmentQuestionAutoplay();
    stopAssignmentQuestionAudioPlayback();

    // Blanks left in submitted listening sections can't be filled any more.
    const att = live.player.assignment.state?.attempt;
    const locked = new Set(assignmentLockedIndexes(att));
    const answeredNow = new Set((att?.answeredQIndexes || []).map(Number));
    const totalNow = Number(att?.assignment?.quiz?.questions?.length || 0);
    let onlyLockedBlanks = locked.size > 0;
    for (let i = 0; i < totalNow; i += 1) if (!answeredNow.has(i) && !locked.has(i)) onlyLockedBlanks = false;
    closeListeningSheet();
    // 🤖 The AI may still have open answers to read: a few seconds at most.
    const aiTimer = att?.assignment?.aiCheck && !live.player.game
      ? setTimeout(() => setJoinStatusHud(t('Checking your answers…'), 'ok'), 700) : null;
    const data = await api('/api/assignment/submit', {
      method: 'POST',
      body: { code, attemptId, force: !!force || onlyLockedBlanks },
    }).finally(() => clearTimeout(aiTimer));

    live.player.assignment.state = { attempt: data?.attempt || live.player.assignment.state?.attempt || null };
    if (live.player.game) {
      // The results panel that follows carries the game's end: score, answers,
      // corrections note, play again / like / more games.
      setJoinStatusHud(t('Well played! 🎉'), 'ok');
      setStatus(joinStatusEl, t('Well played! 🎉'), 'ok');
    } else {
      const submittedText = data?.alreadySubmitted ? 'Assignment was already submitted.' : 'Assignment submitted ✅';
      setJoinStatusHud(submittedText, 'ok');
      setStatus(joinStatusEl, submittedText, 'ok');
      showAssignmentCompleteMessage(submittedText, {
        title: 'Assignment submitted 🎉',
        submitted: true,
      });
    }
    if (!assignmentFinalPlayed) {
      playAssignmentSfx('final');
      assignmentFinalPlayed = true;
    }
    await loadAssignmentState();
    renderInstantFeedbackFromState();
  } catch (err) {
    setJoinStatusHud(String(err?.message || t('Could not submit assignment.')), 'bad');
  }
}

function showUnansweredConfirmModal(blankIndexes) {
  const existing = document.getElementById('unansweredConfirmModal');
  if (existing) existing.remove();

  const questions = live.player.assignment.state?.attempt?.assignment?.quiz?.questions || [];
  const previousFocus = document.activeElement;

  const backdrop = document.createElement('div');
  backdrop.id = 'unansweredConfirmModal';
  backdrop.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.55);z-index:9999;display:flex;align-items:center;justify-content:center;padding:1rem;';

  const panel = document.createElement('div');
  panel.style.cssText = 'background:var(--card-bg, #fff);color:var(--text, #111);border-radius:12px;max-width:480px;width:100%;padding:1.25rem 1.25rem 1rem;box-shadow:0 18px 50px rgba(0,0,0,0.35);max-height:90vh;overflow:auto;';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-labelledby', 'unansweredConfirmTitle');
  panel.setAttribute('aria-describedby', 'unansweredConfirmWarning');

  const title = document.createElement('div');
  title.id = 'unansweredConfirmTitle';
  title.style.cssText = 'font-size:1.1rem;font-weight:700;margin-bottom:0.75rem;';
  title.textContent = t('Submit with unanswered questions?');
  panel.appendChild(title);

  const chipsWrap = document.createElement('div');
  chipsWrap.style.cssText = 'display:flex;flex-wrap:wrap;gap:0.4rem;margin-bottom:1rem;';
  blankIndexes.forEach((qIndex) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.style.cssText = 'display:inline-flex;align-items:center;gap:0.35rem;border:1px solid var(--border, #d0d0d8);background:var(--surface, #f5f5fa);color:inherit;border-radius:999px;padding:0.3rem 0.75rem;font-size:0.9rem;font-weight:600;cursor:pointer;';
    const promptText = String(questions[qIndex]?.prompt || '').trim();
    chip.title = promptText
      ? (promptText.length > 200 ? `${promptText.slice(0, 200)}…` : promptText)
      : `Question ${qIndex + 1}`;
    const iconEl = document.createElement('span');
    iconEl.textContent = questionTypeIcon(questions[qIndex]?.type);
    const numEl = document.createElement('span');
    numEl.textContent = `Q${qIndex + 1}`;
    chip.append(iconEl, numEl);
    chip.addEventListener('click', () => {
      closeModal();
      jumpToAssignmentQuestion(qIndex);
    });
    chipsWrap.appendChild(chip);
  });
  panel.appendChild(chipsWrap);

  const warning = document.createElement('p');
  warning.id = 'unansweredConfirmWarning';
  warning.className = 'small muted';
  warning.textContent = t('You won’t be able to change your answers.');
  panel.appendChild(warning);

  const actions = document.createElement('div');
  actions.style.cssText = 'display:flex;flex-wrap:wrap;justify-content:flex-end;gap:0.5rem;';

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'btn';
  cancelBtn.textContent = t('Keep working');
  cancelBtn.addEventListener('click', closeModal);
  actions.appendChild(cancelBtn);

  const submitBtn = document.createElement('button');
  submitBtn.type = 'button';
  submitBtn.className = 'btn primary';
  submitBtn.textContent = t('Submit anyway');
  submitBtn.addEventListener('click', () => {
    submitBtn.disabled = true;
    finalizeAssignmentAttempt({ force: true })
      .catch(() => { })
      .finally(closeModal);
  });
  actions.appendChild(submitBtn);

  panel.appendChild(actions);
  backdrop.appendChild(panel);

  function closeModal() {
    backdrop.remove();
    if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
  }

  backdrop.addEventListener('keydown', (e) => {
    // Keep quiz navigation and answer shortcuts out of the confirmation dialog.
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      closeModal();
    } else if (e.key === 'Tab') {
      const buttons = [...panel.querySelectorAll('button:not(:disabled)')];
      const first = buttons[0];
      const last = buttons[buttons.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first?.focus();
      }
    }
  });

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeModal();
  });

  document.body.appendChild(backdrop);
  cancelBtn.focus({ preventScroll: true });
}

// leaveBlank=false (instant feedback): "Show answer?" — saves empty so the
// question locks and reveals. leaveBlank=true (deferred/exam): "Leave blank?" —
// client-side advance only, no save, no server roundtrip. Question stays in the
// blank set via answeredQIndexes for the finalize confirmation.
function showSkipAnswerModal({ leaveBlank = false, skip = false } = {}) {
  const existing = document.getElementById('skipAnswerModal');
  if (existing) existing.remove();

  const backdrop = document.createElement('div');
  backdrop.id = 'skipAnswerModal';
  backdrop.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.55);z-index:9999;display:flex;align-items:center;justify-content:center;padding:1rem;';

  const confirmBtn = document.createElement('button');
  confirmBtn.type = 'button';
  confirmBtn.className = 'pp-press-btn';
  // Red palette signals this is the wrong-answer path (giving up / revealing).
  confirmBtn.style.cssText = [
    '--pp-press-shadow:#b91c1c',
    'width:fit-content',
    'min-width:200px',
    'padding:0 40px',
    'height:54px',
    'background:#ef4444',
    'color:#fff',
    'border-radius:12px',
    'font-weight:800',
    'font-size:1.15rem',
    'text-transform:uppercase',
    'letter-spacing:1px',
    'border:none',
    'cursor:pointer',
  ].join(';');
  confirmBtn.textContent = skip ? t('Skip question?') : (leaveBlank ? 'Leave blank?' : 'Show answer?');
  const accept = () => {
    if (confirmBtn.disabled) return;
    confirmBtn.disabled = true;
    closeModal();
    if (leaveBlank) {
      moveAssignmentIndex(1);
    } else {
      submitLiveAnswer({ allowEmpty: true }).catch(() => { });
    }
  };
  confirmBtn.addEventListener('click', accept);
  backdrop.appendChild(confirmBtn);

  function closeModal() {
    document.removeEventListener('keydown', onKey, true);
    backdrop.remove();
  }

  function onKey(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeModal();
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      accept();
    }
  }
  document.addEventListener('keydown', onKey, true);

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeModal();
  });

  document.body.appendChild(backdrop);
  confirmBtn.focus({ preventScroll: true });
}

function hideAssignmentCompleteMessage() {
  const existing = document.getElementById('assignmentCompleteMessage');
  if (existing) existing.remove();
  if (joinSubmitBtn) joinSubmitBtn.classList.remove('hidden');
}

function showAssignmentCompleteMessage(text, opts = {}) {
  const wrap = joinQuestionWrap || joinCardEl;
  if (!wrap) return;

  const {
    title = '',
    showFinishButton = false,
    finishLabel = 'Submit assignment',
    submitted = false,
    showReviewButton = false,
    reviewLabel = 'Edit answers',
  } = opts || {};

  const submissionWrap = document.getElementById('joinSubmission');
  if (submissionWrap) submissionWrap.classList.remove('hidden');
  if (joinSubmitBtn) {
    joinSubmitBtn.disabled = true;
    joinSubmitBtn.classList.add('hidden');
  }

  let box = document.getElementById('assignmentCompleteMessage');
  if (!box) {
    box = document.createElement('div');
    box.id = 'assignmentCompleteMessage';
    box.className = 'assignment-complete';
    wrap.appendChild(box);
  }
  box.classList.remove('hidden');
  box.innerHTML = '';

  if (title) {
    const titleEl = document.createElement('div');
    titleEl.style.fontSize = '1.08rem';
    titleEl.style.marginBottom = '0.35rem';
    titleEl.textContent = title;
    box.appendChild(titleEl);
  }

  const bodyEl = document.createElement('div');
  bodyEl.textContent = text || 'Assignment submitted. You have completed this attempt.';
  box.appendChild(bodyEl);

  if (showReviewButton && !submitted) {
    const reviewBtn = document.createElement('button');
    reviewBtn.type = 'button';
    reviewBtn.className = 'btn top-space';
    reviewBtn.textContent = reviewLabel;
    reviewBtn.style.marginRight = '0.5rem';
    reviewBtn.addEventListener('click', () => {
      live.player.assignment.bypassAllAnsweredScreen = true;
      hideAssignmentCompleteMessage();
      const total = Number(live.player.assignment.state?.attempt?.assignment?.totalQuestions
        || live.player.assignment.state?.attempt?.assignment?.quiz?.questions?.length || 0);
      // Land on the first question so the student can sweep through.
      jumpToAssignmentQuestion(0);
      if (total > 0) {
        // Re-render in case currentIndex was already 0.
        const mapped = mapAssignmentStateToPlayerState();
        if (mapped) renderPlayerState(mapped);
      }
    });
    box.appendChild(reviewBtn);
  }

  if (showFinishButton && !submitted) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn primary top-space';
    btn.textContent = finishLabel;
    btn.addEventListener('click', () => {
      finalizeAssignmentAttempt().catch(() => { });
    });
    box.appendChild(btn);
  }
}

function renderReleasedAssignmentGrade() {
  document.getElementById('assignmentReleasedGrade')?.remove();
  const attempt = live.player.assignment.state?.attempt;
  if (live.player.mode !== 'assignment' || live.player.assignment.retake?.active
    || !attempt?.submitted || !attempt?.gradeReleasedAt || attempt?.releasedGrade == null) return;
  const grade = document.createElement('div');
  grade.id = 'assignmentReleasedGrade';
  grade.className = 'assignment-results';
  grade.setAttribute('role', 'status');
  grade.textContent = t('Your grade: {n}/100', { n: attempt.releasedGrade });
  // The question area is hidden/replaced by several submitted/review layouts.
  // Keep the released grade in the stable card instead.
  (joinCardEl || joinQuestionWrap)?.appendChild(grade);
}

function renderInstantFeedbackFromState() {
  renderReleasedAssignmentGrade();
  // The results panel is a post-submission summary — hide it while the student
  // is in the retake loop (they're focused on one wrong question at a time).
  if (live.player.assignment?.retake?.active) {
    document.getElementById('assignmentResultsPanel')?.remove();
    document.body.classList.remove('post-submit-summary');
    return;
  }
  const state = live.player.assignment.state;
  const attempt = state?.attempt;
  const assignment = attempt?.assignment;
  const autoAnswers = Array.isArray(attempt?.answersWithCorrectness) ? attempt.answersWithCorrectness : [];
  const rawAnswersByQ = attempt?.answersByQ && typeof attempt.answersByQ === 'object' ? attempt.answersByQ : {};
  const feedbackMode = assignment?.feedbackMode || 'none';
  const currentQIndex = live.player.assignment.currentIndex || 0;

  // Determine if we should show feedback and what to show
  let shouldShowFeedback = false;

  if (feedbackMode !== 'none') {
    // Once the assignment is submitted, show feedback on whatever was answered.
    // Blanks are valid via the submit-with-unanswered flow, so a partial attempt
    // still deserves the end-of-quiz review for the questions that were answered.
    const anyAnswered = autoAnswers.length > 0 || Object.keys(rawAnswersByQ).length > 0;
    shouldShowFeedback = !!attempt?.submitted && anyAnswered;
  }

  const isReviewMode = !!live.player.assignment?.reviewMode;
  // Legacy hider — the drawer no longer needs the full middle area, so this
  // class should never be on. Clear it defensively in case anything still set it.
  document.body.classList.remove('post-submit-summary');

  if (!shouldShowFeedback) { document.getElementById('assignmentResultsPanel')?.remove(); return; }

  const wrap = joinQuestionWrap || joinCardEl;
  if (!wrap) return;

  const existing = document.getElementById('assignmentResultsPanel');
  // Preserve the scroll position so the 2s polling re-render doesn't yank the
  // student back to the top after they scroll down to review their answers.
  // The drawer panel itself is the scroll container (overflow-y:auto +
  // max-height in CSS); the inner list-wrap has no height cap so it never
  // scrolls on its own. Read the panel's scrollTop, not the list-wrap's.
  const prevPanelScrollTop = existing ? existing.scrollTop || 0 : 0;
  if (existing) existing.remove();

  const panel = document.createElement('div');
  panel.id = 'assignmentResultsPanel';
  panel.className = 'assignment-results drawer-mode';
  const drawerOpen = live.player.assignment.resultsDrawerOpen !== false;
  if (!drawerOpen) panel.classList.add('drawer-closed');

  const questions = Array.isArray(assignment?.quiz?.questions) ? assignment.quiz.questions : [];

  // Build a unified row per answered question: auto-graded + teacher-graded (graded or pending).
  const autoByQ = new Map();
  autoAnswers.forEach((a) => { autoByQ.set(Number(a.qIndex), a); });

  const answeredIndexes = Object.keys(rawAnswersByQ)
    .map((k) => Number(k))
    .filter((n) => Number.isFinite(n) && questions[n])
    .sort((a, b) => a - b);

  const answeredSet = new Set(answeredIndexes);
  const answeredRows = answeredIndexes.map((qIndex) => {
    const q = questions[qIndex] || {};
    const rawItem = rawAnswersByQ[String(qIndex)] || {};
    const auto = autoByQ.get(qIndex);
    const teacherGrade = rawItem.teacherGrade || null;

    if (auto) {
      const partialScore = Number(auto.partialScore || 0);
      const partialTotal = Number(auto.partialTotal || 0);
      const isPartial = !auto.correct && isPartialCreditType(q.type) && partialScore > 0 && partialTotal > 0;
      return {
        qIndex,
        q,
        status: auto.correct ? 'correct' : (isPartial ? 'partial' : 'incorrect'),
        statusIcon: auto.correct ? '✅' : (isPartial ? '⚠️' : '❌'),
        points: Number(auto.points || 0),
        liClass: auto.correct ? 'ok' : (isPartial ? 'warn' : 'bad'),
      };
    }
    if (teacherGrade && teacherGrade.graded) {
      const pts = Number(teacherGrade.pointsAwarded || 0);
      const isCorrect = pts > 0;
      return {
        qIndex,
        q,
        status: isCorrect ? 'correct' : 'incorrect',
        statusIcon: isCorrect ? '✅' : '❌',
        points: pts,
        liClass: isCorrect ? 'ok' : 'bad',
      };
    }
    // Teacher-graded but not yet graded (open / image_open / speaking / voice_record / text fallback)
    return {
      qIndex,
      q,
      status: 'pending',
      statusIcon: '⏳',
      points: 0,
      liClass: 'pending',
    };
  });

  // Unanswered non-poll questions count as wrong — surface them in the list as
  // red rows so the student sees blanks they can fix via Self-correct.
  const blankRows = questions
    .map((q, qIndex) => ({ q, qIndex }))
    .filter(({ q, qIndex }) => q && !q.isPoll && !answeredSet.has(qIndex))
    .map(({ q, qIndex }) => ({
      qIndex,
      q,
      status: 'blank',
      statusIcon: '❌',
      points: 0,
      liClass: 'bad blank',
    }));

  const rows = [...answeredRows, ...blankRows].sort((a, b) => a.qIndex - b.qIndex);

  // --- Score summary header ---
  // Unanswered non-poll questions count as wrong (added to the denominator with
  // zero points earned). Polls have no right answer, so they're excluded. Pending
  // teacher-graded answers are excluded until the teacher grades them.
  const pendingCount = rows.filter((r) => r.status === 'pending').length;
  const pendingQIndexes = new Set(
    rows.filter((r) => r.status === 'pending').map((r) => Number(r.qIndex))
  );
  const totalPoints = rows.reduce((sum, r) => sum + Number(r.points || 0), 0);
  const earnablePoints = questions.reduce((sum, q, i) => {
    if (!q || q.isPoll) return sum;
    if (pendingQIndexes.has(i)) return sum;
    return sum + Number(q.points || 0);
  }, 0);
  const percent = earnablePoints > 0 ? Math.round((totalPoints / earnablePoints) * 100) : 0;

  const header = document.createElement('div');
  header.className = 'assignment-results-header';

  const title = document.createElement('div');
  title.className = 'assignment-results-title';
  title.textContent = t('Final Results');
  header.appendChild(title);

  const scoreSummary = document.createElement('div');
  scoreSummary.className = 'assignment-results-score';
  const pendingTxt = pendingCount > 0 ? ` · ${pendingCount} pending ⏳` : '';
  scoreSummary.textContent = t("{p1}% · {p2} pts{p3}", { p1: percent, p2: totalPoints.toLocaleString(), p3: pendingTxt });
  header.appendChild(scoreSummary);

  panel.appendChild(header);

  // --- Drawer close button ---
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'assignment-results-close';
  closeBtn.setAttribute('aria-label', 'Hide question summary');
  closeBtn.title = t('Hide question summary');
  closeBtn.textContent = '✕';
  closeBtn.addEventListener('click', () => {
    live.player.assignment.resultsDrawerOpen = false;
    panel.classList.add('drawer-closed');
    const handle = document.getElementById('assignmentResultsHandle');
    if (handle) handle.classList.remove('hidden');
  });
  panel.appendChild(closeBtn);

  // --- Scrollable, clickable question list ---
  const listWrap = document.createElement('div');
  listWrap.className = 'assignment-results-list-wrap';

  const list = document.createElement('ul');
  list.className = 'assignment-results-list';

  const isReview = !!live.player.assignment.reviewMode;

  rows.forEach((r) => {
    const li = document.createElement('li');
    li.className = `${r.liClass} clickable`;
    if (Number(r.qIndex) === currentQIndex) li.classList.add('active');

    const qNum = document.createElement('span');
    qNum.className = 'result-q-num';
    qNum.textContent = `Q${Number(r.qIndex) + 1}`;
    li.appendChild(qNum);

    const typeIcon = document.createElement('span');
    typeIcon.className = 'result-type-icon';
    typeIcon.textContent = questionTypeIcon(r.q.type);
    typeIcon.title = String(r.q.type || '');
    li.appendChild(typeIcon);

    const icon = document.createElement('span');
    icon.className = 'result-icon';
    icon.textContent = r.statusIcon;
    if (r.status === 'pending') icon.title = t('Waiting for teacher grading');
    li.appendChild(icon);

    let pointsText = '';
    if (r.points > 0) pointsText = `+${r.points}`;
    else if (r.points < 0) pointsText = `${r.points}`;

    if (pointsText) {
      const ptsEl = document.createElement('span');
      ptsEl.className = 'result-pts';
      ptsEl.textContent = pointsText;
      li.appendChild(ptsEl);
    }

    const prompt = r.q.prompt ? String(r.q.prompt).slice(0, 140) : `Question ${Number(r.qIndex) + 1}`;
    const promptEl = document.createElement('span');
    promptEl.className = 'result-prompt';
    promptEl.textContent = prompt;
    li.appendChild(promptEl);

    // Click to navigate to question
    const qIndex = Number(r.qIndex);
    li.addEventListener('click', () => {
      live.player.assignment.currentIndex = qIndex;
      // A listening question opens its part's sheet again, even after the finished screen.
      live.player.assignment.listeningDoneAttempt = '';
      const mapped = mapAssignmentStateToPlayerState();
      if (mapped) {
        if (isReview) {
          mapped.assignmentSubmitted = true;
          mapped.questionClosed = true;
        }
        renderPlayerState(mapped);
      }
    });

    list.appendChild(li);
  });

  listWrap.appendChild(list);
  panel.appendChild(listWrap);

  // --- Self-correct retake row (only for instant/end feedback) ---
  renderRetakeRow(panel, state);
  if (live.player.game && attempt?.submitted) renderGameEndActions(panel, pendingCount);

  wrap.appendChild(panel);

  // --- Drawer handle: re-opens the drawer when closed. ---
  document.getElementById('assignmentResultsHandle')?.remove();
  const handle = document.createElement('button');
  handle.id = 'assignmentResultsHandle';
  handle.type = 'button';
  handle.className = 'assignment-results-handle';
  if (drawerOpen) handle.classList.add('hidden');
  handle.setAttribute('aria-label', 'Show question summary');
  handle.title = t('Show question summary');
  handle.innerHTML = `<span>📋</span><span class="handle-count">${rows.length}/${questions.length}</span>`;
  handle.addEventListener('click', () => {
    live.player.assignment.resultsDrawerOpen = true;
    panel.classList.remove('drawer-closed');
    handle.classList.add('hidden');
  });
  document.body.appendChild(handle);

  // Restore scroll on the panel (the actual scroll container) after it's in the
  // DOM so the re-render keeps the student where they were in the review list.
  if (prevPanelScrollTop > 0) {
    panel.scrollTop = prevPanelScrollTop;
  }
}

// ============================================================
// Retake Loop — pedagogical-only review of wrong/skipped answers.
// State lives in localStorage; exactly one POST fires on completion.
// Gated to assignments with feedbackMode in {instant, end}.
// ============================================================

const SELF_CORRECTING_TYPES = new Set([
  'mcq', 'tf', 'multi',
  'text', 'voice_text',
  'context_gap', 'error_hunt',
  'slider', 'puzzle', 'match_pairs',
  'spellingbee', 'wordle',
]);

function isSelfCorrectingQuestion(question) {
  if (!question || !question.type) return false;
  if (question.isPoll) return false; // polls have no correct answer
  const t = question.type;
  if (!SELF_CORRECTING_TYPES.has(t)) return false;
  if (t === 'text' || t === 'voice_text') {
    const accepted = (question.accepted || []).map((s) => String(s || '').trim()).filter(Boolean);
    return accepted.length > 0;
  }
  if (t === 'mcq' || t === 'tf' || t === 'multi') {
    const answers = Array.isArray(question.answers) ? question.answers : [];
    return answers.some((a) => a && a.correct === true);
  }
  if (t === 'context_gap') {
    const gaps = (question.gaps || []).map((g) => String(g || '').trim()).filter(Boolean);
    return gaps.length > 0;
  }
  if (t === 'error_hunt') {
    const variants = [question.corrected, ...(Array.isArray(question.correctedVariants) ? question.correctedVariants : [])]
      .map((s) => String(s || '').trim())
      .filter(Boolean);
    return variants.length > 0;
  }
  if (t === 'slider') {
    return Number.isFinite(Number(question.target))
      && Number.isFinite(Number(question.min))
      && Number.isFinite(Number(question.max))
      && Number(question.max) > Number(question.min);
  }
  if (t === 'puzzle') {
    const items = Array.isArray(question.items) ? question.items.filter((x) => String(x || '').trim()) : [];
    return items.length > 0;
  }
  if (t === 'match_pairs') {
    const pairs = (Array.isArray(question.pairs) ? question.pairs : [])
      .filter((p) => String(p?.left || '').trim() && String(p?.right || '').trim());
    return pairs.length > 0;
  }
  if (t === 'spellingbee') {
    const words = (Array.isArray(question.words) ? question.words : [])
      .filter((w) => String((w && w.target) || w || '').trim());
    return words.length > 0;
  }
  if (t === 'wordle') {
    return String(question.word || '').replace(/[^a-zA-Z]/g, '').length >= 3;
  }
  return false;
}

function getRetakeEligibleIndexes(state) {
  const attempt = state?.attempt;
  const questions = Array.isArray(attempt?.assignment?.quiz?.questions) ? attempt.assignment.quiz.questions : [];
  if (!questions.length) return [];
  const autoByQ = new Map();
  (Array.isArray(attempt?.answersWithCorrectness) ? attempt.answersWithCorrectness : []).forEach((a) => {
    if (a && Number.isFinite(Number(a.qIndex))) autoByQ.set(Number(a.qIndex), a);
  });
  const answeredSet = new Set((Array.isArray(attempt?.answeredQIndexes) ? attempt.answeredQIndexes : []).map(Number));
  const eligible = [];
  questions.forEach((q, idx) => {
    if (!isSelfCorrectingQuestion(q)) return;
    const auto = autoByQ.get(idx);
    const isSkipped = !answeredSet.has(idx);
    const isWrong = auto && auto.correct === false;
    if (isSkipped || isWrong) eligible.push(idx);
  });
  return eligible;
}

function gradeSelfCorrectAnswer(question, userAnswer) {
  if (!question) return false;
  const t = question.type;
  if (t === 'mcq' || t === 'tf') {
    const i = Number(userAnswer);
    const answers = Array.isArray(question.answers) ? question.answers : [];
    return !!(answers[i] && answers[i].correct === true);
  }
  if (t === 'multi') {
    const picked = new Set((Array.isArray(userAnswer) ? userAnswer : []).map(Number));
    const answers = Array.isArray(question.answers) ? question.answers : [];
    const correctSet = new Set(
      answers.map((a, i) => (a && a.correct ? i : -1)).filter((i) => i >= 0),
    );
    if (picked.size !== correctSet.size) return false;
    for (const i of picked) if (!correctSet.has(i)) return false;
    return picked.size > 0;
  }
  if (t === 'text' || t === 'voice_text') {
    const normalized = normalizeTextAnswer(userAnswer);
    if (!normalized) return false;
    const accepted = (question.accepted || []).map((s) => normalizeTextAnswer(s));
    // Expand "or" alternatives, mirroring server logic.
    const expanded = accepted.flatMap((a) => a.split(' or ').map((s) => s.trim()).filter(Boolean));
    return expanded.includes(normalized);
  }
  if (t === 'context_gap') {
    const gaps = Array.isArray(question.gaps) ? question.gaps : [];
    const expected = gaps.map((g) => {
      const opts = String(g || '').split(',').map((x) => normalizeTextAnswer(x)).filter(Boolean);
      return opts.length ? opts : [normalizeTextAnswer(g)];
    }).filter((opts) => opts.some(Boolean));
    const guess = Array.isArray(userAnswer) ? userAnswer.map(normalizeTextAnswer) : [];
    if (guess.length !== expected.length) return false;
    return guess.every((g, i) => g && expected[i].includes(g));
  }
  if (t === 'error_hunt') {
    // readJoinAnswer returns { rewrite, selectedTokens } — extract the rewrite text.
    const rewriteText = (userAnswer && typeof userAnswer === 'object') ? userAnswer.rewrite : userAnswer;
    const variants = [question.corrected, ...(Array.isArray(question.correctedVariants) ? question.correctedVariants : [])]
      .map((s) => normalizeTextAnswer(s))
      .filter(Boolean);
    const guess = normalizeTextAnswer(rewriteText);
    if (!guess) return false;
    return variants.includes(guess);
  }
  if (t === 'slider') {
    const value = Number(userAnswer);
    if (!Number.isFinite(value)) return false;
    const min = Number(question.min);
    const max = Number(question.max);
    const target = Number(question.target);
    const range = Math.max(0, max - min);
    const marginMap = { none: 0, low: 0.05, medium: 0.1, high: 0.2, maximum: 1 };
    const tol = range * (marginMap[question.margin] ?? marginMap.medium);
    return Math.abs(value - target) <= tol;
  }
  if (t === 'puzzle') {
    const guess = Array.isArray(userAnswer) ? userAnswer.map(normalizeTextAnswer) : [];
    const expected = (question.items || []).map(normalizeTextAnswer);
    if (!guess.length || guess.length !== expected.length) return false;
    return guess.every((g, i) => g === expected[i]);
  }
  if (t === 'match_pairs') {
    // readJoinAnswer returns an array of right-value strings, one per pairs[i].left
    // (lefts are rendered in the original pairs order, rights are shuffled options).
    const pairs = Array.isArray(question.pairs) ? question.pairs : [];
    if (!Array.isArray(userAnswer) || userAnswer.length !== pairs.length) return false;
    return pairs.every((p, i) =>
      normalizeTextAnswer(p?.right) === normalizeTextAnswer(userAnswer[i]),
    );
  }
  if (t === 'spellingbee') {
    if (!window.SpellingBee) return false;
    const r = window.SpellingBee.scoreRound(question, userAnswer);
    return !!r.correct;
  }
  if (t === 'wordle') {
    if (!window.Wordle) return false;
    return !!window.Wordle.scoreRound(question, userAnswer).correct;
  }
  return false;
}

function shuffleRetakeArray(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function retakeStorageKey(attemptId) {
  return `pinplay.retake.${attemptId}`;
}

function loadRetakeProgress(attemptId) {
  try {
    const raw = localStorage.getItem(retakeStorageKey(attemptId));
    if (!raw) return { cleared: [] };
    const data = JSON.parse(raw);
    return { cleared: Array.isArray(data?.cleared) ? data.cleared.map(Number).filter(Number.isFinite) : [] };
  } catch { return { cleared: [] }; }
}

function saveRetakeProgress(attemptId, data) {
  try {
    localStorage.setItem(retakeStorageKey(attemptId), JSON.stringify({ cleared: data.cleared }));
  } catch { /* localStorage full / disabled — silently no-op */ }
}

function clearRetakeProgress(attemptId) {
  try { localStorage.removeItem(retakeStorageKey(attemptId)); } catch {}
}

function renderRetakeRow(panel, state) {
  const attempt = state?.attempt;
  const feedbackMode = attempt?.assignment?.feedbackMode || 'none';
  if (feedbackMode !== 'instant' && feedbackMode !== 'end') return;
  if (!attempt?.submitted) return;

  const eligible = getRetakeEligibleIndexes(state);
  const attemptId = String(attempt?.id || '').trim();
  if (!attemptId) return;

  const alreadyServerSelfCorrected = Number(attempt?.selfCorrectedAt || 0) > 0;

  // Hide entirely if there's nothing retakeable AND the badge isn't earned.
  if (!eligible.length && !alreadyServerSelfCorrected) return;

  const row = document.createElement('div');
  row.style.cssText = 'margin-top:0.75rem;display:flex;align-items:center;justify-content:center;';

  if (alreadyServerSelfCorrected) {
    const pill = document.createElement('div');
    pill.style.cssText = 'background:#8b5cf6;color:white;border-radius:999px;padding:0.35rem 0.9rem;font-weight:700;font-size:0.85rem;';
    pill.textContent = t('✓ Self-corrected');
    pill.title = t('You retook and corrected every retakeable mistake from this attempt.');
    row.appendChild(pill);
    panel.appendChild(row);
    return;
  }

  const progress = loadRetakeProgress(attemptId);
  const clearedSet = new Set(progress.cleared.filter((i) => eligible.includes(i)));
  const remaining = eligible.length - clearedSet.size;

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn primary';
  btn.style.cssText = 'padding:0.5rem 1rem;font-weight:600;';
  if (remaining === 0) {
    btn.textContent = t('🎯 Finish self-correct');
    btn.title = t('Submit completion to your teacher');
  } else {
    btn.textContent = t('🔄 Self-correct ({remaining} of {total} left)', { remaining, total: eligible.length });
    btn.title = t('Retake the questions you got wrong or skipped');
  }
  btn.addEventListener('click', () => enterRetakeMode(state));
  row.appendChild(btn);
  panel.appendChild(row);
}

// Every accepted fix of an error_hunt sentence (corrected ∪ correctedVariants), for answer reveals.
function errorHuntAcceptedText(question) {
  const all = [...String(question?.corrected || '').split(/\r?\n/), ...(Array.isArray(question?.correctedVariants) ? question.correctedVariants : [])];
  return Array.from(new Set(all.map((v) => String(v || '').trim()).filter(Boolean))).join(' | ');
}

function clientCorrectAnswerText(question) {
  if (!question) return '';
  const t = question.type;
  if (t === 'mcq' || t === 'tf') {
    const answers = question.answers || [];
    const idx = answers.findIndex((a) => !!a.correct);
    if (idx < 0) return '';
    return `${idx + 1}. ${(answers[idx]?.text || '').trim()}`;
  }
  if (t === 'multi') {
    return (question.answers || [])
      .map((a, i) => (a.correct ? `${i + 1}. ${a.text}` : null))
      .filter(Boolean)
      .join(' | ');
  }
  if (t === 'text' || t === 'voice_text') {
    return (question.accepted || []).map((s) => String(s || '').trim()).filter(Boolean).join(' | ');
  }
  if (t === 'context_gap') {
    return (question.gaps || []).filter(Boolean).join(' | ');
  }
  if (t === 'match_pairs') {
    return (question.pairs || []).map((p) => `${p.left}→${p.right}`).join(' | ');
  }
  if (t === 'error_hunt') {
    return errorHuntAcceptedText(question);
  }
  if (t === 'puzzle') {
    return (question.items || []).join(' > ');
  }
  if (t === 'slider') {
    return `${question.target}${question.unit ? ` ${question.unit}` : ''}`;
  }
  return '';
}

function renderRetakeHeader() {
  const retake = live.player.assignment?.retake;
  if (!retake?.active) {
    document.getElementById('retakeHeader')?.remove();
    document.body.classList.remove('retake-mode-active');
    return;
  }
  document.body.classList.add('retake-mode-active');
  let header = document.getElementById('retakeHeader');
  if (!header) {
    header = document.createElement('div');
    header.id = 'retakeHeader';
    header.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:1000;color:white;padding:0.55rem 0.85rem;display:flex;align-items:center;gap:0.5rem;justify-content:space-between;box-shadow:0 2px 10px rgba(0,0,0,0.2);transition:background 180ms ease;';
    document.body.appendChild(header);
  }
  const total = retake.eligible.length;
  const cleared = retake.cleared.length;
  const result = retake.currentResult;

  // Verdict-aware coloring: flip to green/red after submit, back to purple on advance.
  // Always-visible (fixed top) banner means the student can't miss the verdict.
  let bg = '#8b5cf6';
  let icon = '🔄';
  let labelText = `Self-correct · ${cleared}/${total} cleared`;
  if (result) {
    if (result.correct) { bg = '#10b981'; icon = '✅'; labelText = `Correct! · ${cleared}/${total} cleared`; }
    else { bg = '#ef4444'; icon = '❌'; labelText = `Not quite · ${cleared}/${total} cleared`; }
  }
  header.style.background = bg;
  header.innerHTML = '';

  const label = document.createElement('span');
  label.style.cssText = 'font-weight:700;font-size:0.95rem;';
  label.textContent = `${icon} ${labelText}`;

  const exit = document.createElement('button');
  exit.type = 'button';
  exit.style.cssText = 'background:rgba(255,255,255,0.2);color:white;border:1px solid rgba(255,255,255,0.4);padding:0.25rem 0.7rem;font-size:0.8rem;border-radius:999px;cursor:pointer;';
  exit.textContent = t('Exit');
  exit.title = t('Exit retake (progress saved on this device)');
  exit.addEventListener('click', () => exitRetakeMode());

  header.append(label, exit);
}

function renderRetakeVerdictBanner(result) {
  const wrap = joinQuestionWrap || joinCardEl;
  if (!wrap) return;

  const existing = wrap.querySelector('[data-retake-verdict="1"]');
  if (existing) existing.remove();
  if (!result) return;

  const banner = document.createElement('div');
  banner.dataset.retakeVerdict = '1';
  const bg = result.correct ? '#10b981' : '#ef4444';
  banner.style.cssText = `background:${bg};color:white;padding:0.9rem 1.1rem;border-radius:12px;margin:0.5rem auto 0.75rem;max-width:560px;text-align:center;box-shadow:0 6px 18px rgba(0,0,0,0.18);`;

  const headline = document.createElement('div');
  headline.style.cssText = 'font-size:1.35rem;font-weight:800;';
  headline.textContent = result.correct ? '✅ Correct!' : '❌ Not quite — try again';
  banner.appendChild(headline);

  if (!result.correct && result.correctAnswerText) {
    const sub = document.createElement('div');
    sub.style.cssText = 'font-size:0.95rem;margin-top:0.4rem;opacity:0.95;font-weight:500;';
    sub.textContent = t('Correct answer: {answer}', { answer: result.correctAnswerText });
    banner.appendChild(sub);
  }

  wrap.insertBefore(banner, wrap.firstChild);
}

function enterRetakeMode(state) {
  const attempt = state?.attempt;
  const attemptId = String(attempt?.id || '').trim();
  const code = String(attempt?.assignment?.code || live.player.assignment?.code || '').trim();
  if (!attemptId || !code) return;
  const eligible = getRetakeEligibleIndexes(state);
  if (!eligible.length) return;

  const progress = loadRetakeProgress(attemptId);
  const cleared = (progress.cleared || []).filter((i) => eligible.includes(i));
  const queue = eligible.filter((i) => !cleared.includes(i));

  if (!queue.length) {
    // Local progress says everything is cleared but the server flag wasn't set —
    // finish the loop now.
    finishRetakeLoop({ code, attemptId });
    return;
  }

  const retake = live.player.assignment.retake;
  retake.active = true;
  _spellingBeeProgress.clear(); // retake is a fresh pass — don't resume original-attempt rounds
  _wordleProgress.clear();
  retake.eligible = eligible.slice();
  retake.cleared = cleared.slice();
  retake.previousIndex = Number(live.player.assignment.currentIndex || 0);
  retake.currentResult = null;

  // Tear down conflicting UI surfaces.
  document.getElementById('assignmentResultsPanel')?.remove();
  hideAssignmentCompleteMessage();
  document.getElementById('reviewNavigator')?.remove();
  document.body.classList.remove('review-mode-active');
  if (joinSubmitBtn) { joinSubmitBtn.disabled = false; joinSubmitBtn.classList.remove('hidden'); }

  // Unlock inputs: review mode disables them by design, but retake needs them
  // editable. Save the prior flag so exitRetakeMode can restore it.
  retake.wasReviewMode = !!live.player.assignment.reviewMode;
  live.player.assignment.reviewMode = false;

  // Suppress the "all answered → submit assignment" panel. Without this, the
  // existing end-of-quiz screen fires because the student already answered
  // every question during the original attempt — retake doesn't change that.
  live.player.assignment.bypassAllAnsweredScreen = true;
  live.player.assignment.pendingComplete = false;

  live.player.assignment.currentIndex = queue[0];
  renderRetakeHeader();
  live.player.renderKey = null; // force fresh DOM mount
  const mapped = mapAssignmentStateToPlayerState();
  if (mapped) renderPlayerState(mapped);
}

function exitRetakeMode() {
  const retake = live.player.assignment.retake;
  retake.active = false;
  retake.currentResult = null;
  document.getElementById('retakeHeader')?.remove();
  document.body.classList.remove('retake-mode-active');
  renderRetakeVerdictBanner(null);

  // Restore the all-answered screen behavior for the normal review flow.
  live.player.assignment.bypassAllAnsweredScreen = false;
  live.player.assignment.currentIndex = Number(retake.previousIndex || 0);

  // Restore review-mode UI if we entered from it (re-lock inputs, hide submit,
  // bring back the navigator). Otherwise we leave the student in an editable
  // post-submit state, which is confusing.
  if (retake.wasReviewMode) {
    live.player.assignment.reviewMode = true;
    if (joinSubmitBtn) { joinSubmitBtn.disabled = true; joinSubmitBtn.classList.add('hidden'); }
  }
  retake.wasReviewMode = false;

  const mapped = mapAssignmentStateToPlayerState();
  if (mapped) renderPlayerState(mapped);
  renderInstantFeedbackFromState();
  if (live.player.assignment.reviewMode) renderReviewNavigator();
}

async function handleRetakeSubmit() {
  const retake = live.player.assignment?.retake;
  if (!retake?.active) return;

  // If a result is on-screen, this submit acts as "Continue" — advance the loop.
  if (retake.currentResult) {
    advanceRetake(!!retake.currentResult.correct);
    return;
  }

  const answer = readJoinAnswer();
  if (answer === null || answer === '') {
    throw new Error('Choose/type an answer first.');
  }

  const state = live.player.assignment?.state;
  const idx = Number(live.player.assignment.currentIndex || 0);
  const question = state?.attempt?.assignment?.quiz?.questions?.[idx];
  if (!question) return;

  const correct = gradeSelfCorrectAnswer(question, answer);
  retake.currentResult = {
    correct,
    correctAnswerText: clientCorrectAnswerText(question),
  };

  // Same as the save path: the reveal below shouldn't compete with a
  // still-playing prompt audio or let its media sequence start ambient.
  cancelPendingAssignmentQuestionAutoplay();
  stopAssignmentQuestionAudioPlayback();
  lastAssignmentAudioKey = '';
  live.player.assignment.suppressAmbientResume = true;

  // Re-render WITHOUT invalidating renderKey. A fresh re-mount would pre-fill
  // inputs from state.attempt.answersByQ — which holds the ORIGINAL wrong
  // answer — clobbering the pick the student just made for the retake. Keep
  // the existing DOM (their just-submitted pick) and layer verdict UI on top.
  // (renderKey invalidation belongs in advanceRetake/enterRetakeMode where we
  // actually want a fresh mount on a new question or a wrap-around.)
  const mapped = mapAssignmentStateToPlayerState();
  if (mapped) renderPlayerState(mapped);

  // Assert the reveal directly. renderPlayerState's questionClosed branch
  // doesn't always fire in deferred-feedback states (the original quiz was
  // end-mode, so paths assume "no immediate reveal"). For retake we always
  // want instant feedback — so reassert the verdict, highlight the correct
  // answer, and lock the inputs ourselves. Pure DOM; zero server cost.
  const verdictText = correct ? t(t('✅ Correct')) : t('❌ Not quite — try again');
  setJoinStatusHud(verdictText, correct ? 'ok' : 'bad');
  if (mapped) highlightAnswerItems(correct, mapped);
  if (joinAnswersEl) {
    joinAnswersEl.querySelectorAll('input, select, textarea').forEach((el) => {
      el.disabled = true;
    });
    joinAnswersEl.style.pointerEvents = 'none';
  }
  // Prominent, can't-miss visual feedback for the drill loop.
  renderRetakeHeader();
  renderRetakeVerdictBanner(retake.currentResult);
  playVerdictFx(correct);
}

function advanceRetake(wasCorrect) {
  const retake = live.player.assignment?.retake;
  if (!retake?.active) return;

  const attempt = live.player.assignment?.state?.attempt;
  const attemptId = String(attempt?.id || '').trim();
  const code = String(attempt?.assignment?.code || '').trim();
  const currentIdx = Number(live.player.assignment.currentIndex || 0);

  if (wasCorrect && !retake.cleared.includes(currentIdx)) {
    retake.cleared.push(currentIdx);
    if (attemptId) saveRetakeProgress(attemptId, { cleared: retake.cleared });
  }

  retake.currentResult = null;

  // Rotating queue: always advance to the next uncleared (wrap around past the
  // end). Wrong answers stay in the queue and loop back on the next pass.
  const uncleared = retake.eligible.filter((i) => !retake.cleared.includes(i));
  if (!uncleared.length) {
    // Loop complete — everything cleared.
    finishRetakeLoop({ code, attemptId });
    setJoinStatusHud(t('🎉 Self-corrected — every retakeable mistake fixed!'), 'ok');
    exitRetakeMode();
    return;
  }

  const next = uncleared.find((i) => i > currentIdx) ?? uncleared[0];
  live.player.assignment.currentIndex = next;
  renderRetakeHeader();
  renderRetakeVerdictBanner(null); // clear the verdict banner before the next question
  // Force fresh DOM mount. Without this, when the loop wraps back to the same
  // question (or even to a different one where the renderKey happens to match),
  // stateful inputs like voice_text recorders stay frozen in their prior state.
  live.player.renderKey = null;
  const mapped = mapAssignmentStateToPlayerState();
  if (mapped) renderPlayerState(mapped);
}

function showSelfCorrectCompleteDialog() {
  if (document.getElementById('selfCorrectCompleteDialog')) return;
  const previousFocus = document.activeElement;
  const dialog = document.createElement('dialog');
  dialog.id = 'selfCorrectCompleteDialog';
  dialog.className = 'self-correct-complete-dialog';
  dialog.setAttribute('aria-labelledby', 'selfCorrectCompleteTitle');
  dialog.setAttribute('aria-describedby', 'selfCorrectCompleteDescription');

  const title = document.createElement('h2');
  title.id = 'selfCorrectCompleteTitle';
  title.textContent = t('🎉 Great job — you’re done!');
  const description = document.createElement('p');
  description.id = 'selfCorrectCompleteDescription';
  description.textContent = t('You’ve corrected all your mistakes. Your self-correction is saved. You can close this tab now.');
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'btn primary';
  button.textContent = t('Got it!');
  button.addEventListener('click', () => dialog.close());
  dialog.addEventListener('keydown', (event) => event.stopPropagation());
  dialog.addEventListener('close', () => {
    dialog.remove();
    if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
  }, { once: true });
  dialog.append(title, description, button);
  document.body.appendChild(dialog);
  dialog.showModal();
  button.focus();
}

async function finishRetakeLoop({ code, attemptId }) {
  try {
    const data = await api('/api/assignment/mark-self-corrected', {
      method: 'POST',
      body: { code, attemptId },
    });
    const attempt = live.player.assignment?.state?.attempt;
    const ts = Number(data?.selfCorrectedAt || 0);
    if (attempt && ts > 0) attempt.selfCorrectedAt = ts;
    clearRetakeProgress(attemptId);
    showSelfCorrectCompleteDialog();
  } catch (err) {
    // Keep localStorage so the next visit can retry the POST.
    console.warn('mark-self-corrected failed:', err);
  }
}

async function pollPlayerState() {
  if (live.player.mode !== 'live') return;
  if (!live.player.pin || !live.player.id || !live.player.token) return;

  // While a voice answer is recording, skip this poll tick. The fetch + full
  // renderPlayerState janks the main thread, which trips Chrome's background
  // SpeechRecognition into ending mid-utterance — and since we no longer restart
  // it (that re-grabbed the mic and clipped the audio), everything spoken after
  // the jank is lost from the best-effort transcript. The recorder runs
  // continuously regardless; polling resumes on the next tick once recording
  // stops. (Assignment mode never polls, which is why its transcript was full.)
  if (_voiceRecordRecorder && _voiceRecordRecorder.state === 'recording') return;

  try {
    const data = await api(
      `/api/player/state?pin=${encodeURIComponent(live.player.pin)}&playerId=${encodeURIComponent(live.player.id)}`,
      {
        method: 'GET',
        headers: { 'X-Player-Token': live.player.token },
      },
    );

    applyLivePlayerState(data);
  } catch (err) {
    setStatus(joinStatusEl, t('Join poll failed: {msg}', { msg: err.message }), 'bad');
    stopPlayerPolling();
  }
}

// ---------------------------------------------------------------- live socket
// Classic live games: the server pushes the state over a live connection; the
// 2 s poll above is the bootstrap and the fallback, paused while the
// connection is healthy. See LIVE_SOCKETS_PLAN.md and live-socket.js.

// Every state, polled or pushed, comes through here. A state older than one
// already shown (a push overtaken by a newer answer response) is ignored.
function applyLivePlayerState(state) {
  if (!state) return;
  const rev = Number(state.rev || 0);
  if (rev && rev < Number(live.player.shownRev || 0)) return;
  if (rev) live.player.shownRev = rev;
  live.player.lastLiveState = state;
  renderPlayerState(state);
  syncReactionRowPaused(!!state.reactionsPaused);
  if (state.transport === 'socket' && live.player.liveActive && !live.player.liveSocket) startLivePlayerSocket();
}

// A push that arrives while a voice answer records waits until it stops (a
// re-render janks speech recognition), like the poll that skips that tick.
function applyPushedPlayerState(state) {
  if (!(_voiceRecordRecorder && _voiceRecordRecorder.state === 'recording')) {
    applyLivePlayerState(state);
    return;
  }
  live.player.pendingLiveState = state;
  if (live.player.pendingLiveTimer) return;
  live.player.pendingLiveTimer = setInterval(() => {
    if (_voiceRecordRecorder && _voiceRecordRecorder.state === 'recording') return;
    clearInterval(live.player.pendingLiveTimer);
    live.player.pendingLiveTimer = null;
    const pending = live.player.pendingLiveState;
    live.player.pendingLiveState = null;
    if (pending) applyLivePlayerState(pending);
  }, 500);
}

function startLivePlayerSocket() {
  if (live.player.liveSocket || !window.PinPlayLiveSocket) return;
  live.player.liveSocket = window.PinPlayLiveSocket.connect({
    base: normalizeBackendUrl(loadBackendUrl()) || DEFAULT_BACKEND_URL,
    pin: live.player.pin,
    auth: { t: 'auth', role: 'player', playerId: live.player.id, playerToken: live.player.token },
    onState: (msg) => applyPushedPlayerState(msg.state),
    onUp: pausePlayerPollTimer,
    onDown: resumePlayerPollTimer,
    // Unauthorized or game over: polling reports it as it always has.
    onFatal: () => { live.player.liveSocket = null; resumePlayerPollTimer(); },
  });
}

function stopLivePlayerSocket() {
  if (live.player.liveSocket) live.player.liveSocket.close();
  live.player.liveSocket = null;
  if (live.player.pendingLiveTimer) clearInterval(live.player.pendingLiveTimer);
  live.player.pendingLiveTimer = null;
  live.player.pendingLiveState = null;
}

function pausePlayerPollTimer() {
  if (live.player.pollTimer) clearInterval(live.player.pollTimer);
  live.player.pollTimer = null;
  live.player.pollPaused = true;
}

function resumePlayerPollTimer() {
  if (!live.player.pollPaused || !live.player.liveActive) return;
  live.player.pollPaused = false;
  if (live.player.pollTimer) return;
  live.player.pollTimer = setInterval(pollPlayerState, 2000);
  pollPlayerState();
}

async function rerollRandomName() {
  try {
    if (!live.player.randomNamesMode) return;
    if (rerollNameBtn) rerollNameBtn.disabled = true;

    let nextName;
    if (live.player.mode === 'assignment') {
      const res = await api('/api/player/random-name', { method: 'GET' });
      nextName = String(res?.name || '').trim();
    } else if (live.player.pin && live.player.id && live.player.token) {
      const data = await api('/api/player/reroll-name', {
        method: 'POST',
        headers: { 'X-Player-Token': live.player.token },
        body: {
          pin: live.player.pin,
          playerId: live.player.id,
        },
      });
      nextName = String(data?.name || '').trim();
    }

    if (nextName) {
      live.player.displayName = nextName;
      setJoinTitle(nextName);
      setStatus(joinStatusEl, t('New random name: {name} ✅', { name: nextName }), 'ok');
    }
  } catch (err) {
    setStatus(joinStatusEl, String(err?.message || t('Could not change name.')), 'bad');
  } finally {
    if (rerollNameBtn) rerollNameBtn.disabled = false;
  }
}

// Cache the last rendered state so a language switch can re-render the current
// view in place (the toggle does NOT reload the page — see i18n.js).
let _i18nLastPlayerState = null;
window.onLocaleChange = function () {
  try { if (_i18nLastPlayerState) renderPlayerState(_i18nLastPlayerState); } catch (e) { console.error('locale re-render failed', e); }
};

function renderPlayerState(state) {
  refreshEditorPreviewNavigation();
  _i18nLastPlayerState = state;
  syncLobbyAvatarEditor(state);
  syncClimbTrail();
  muteMusicBtn?.classList.toggle('hidden', isExamModeAssignment() && !state.assignmentSubmitted);
  if (maybeRenderListeningSheet(state)) return;
  // Clear liveRevealApplied when the question changes (different index)
  if (live.player.liveRevealApplied && state.currentIndex !== live.player.liveRevealForIndex) {
    live.player.liveRevealApplied = false;
    live.player.liveRevealForIndex = -1;
  }
  // Also clear when the teacher closes the question (full server-driven reveal takes over)
  if (live.player.liveRevealApplied && !!state.questionClosed) {
    live.player.liveRevealApplied = false;
    live.player.liveRevealForIndex = -1;
  }

  const renderJoinReveal = () => {
    // Target the broader container to avoid flex-wrap collisions
    const wrap = document.getElementById('joinQuestionInteractive') || joinAnswersEl;
    if (!wrap) return;
    let revealEl = wrap.querySelector('[data-join-correct-reveal="1"]');

    const question = state.question;
    const isPoll = !!question?.isPoll;
    const show = !!state.questionClosed && !isPoll;
    const needsReveal = question && ['text', 'voice_text', 'puzzle', 'error_hunt', 'match_pairs', 'context_gap', 'spellingbee', 'wordle'].includes(question.type);

    if (!show || !needsReveal) {
      // Preserve reveal box placed by immediate live-mode answer reveal
      if (revealEl && !live.player.liveRevealApplied) revealEl.remove();
      return;
    }

    // Verdict for the current question. Prefer per-question record (assignment instant + review),
    // fall back to the last in-session value (live mode after immediate reveal).
    let verdict = null;
    const awcArr = state?.attempt?.answersWithCorrectness;
    if (Array.isArray(awcArr)) {
      const qIdx = Number(state?.currentIndex);
      const entry = awcArr.find((a) => Number(a?.qIndex) === qIdx);
      if (entry && typeof entry.correct === 'boolean') verdict = entry.correct;
    }
    if (verdict === null && typeof live?.player?.lastAnswerCorrect === 'boolean') {
      verdict = live.player.lastAnswerCorrect;
    }

    // When the student got it right, the answer surface itself carries the green signal —
    // showing a "Correct Answer: …" box on top would be redundant. Suppress entirely.
    if (verdict === true) {
      if (revealEl) revealEl.remove();
      return;
    }

    let correctText = String(state.correctAnswer || '').trim();

    if (!correctText) {
      if (question.type === 'text' || question.type === 'voice_text') correctText = (question.accepted || []).join(' | ');
      if (question.type === 'puzzle') correctText = (question.items || []).join(' ➔ ');
      if (question.type === 'match_pairs') correctText = (question.pairs || []).map(p => `${p.left} ➔ ${p.right}`).join(' | ');
      if (question.type === 'error_hunt') correctText = errorHuntAcceptedText(question);
      if (question.type === 'context_gap') correctText = (question.gaps || []).map((g, i) => `Gap ${i + 1}: ${g}`).join(' | ');
      if (question.type === 'spellingbee') correctText = (question.words || []).map((w) => (typeof w === 'string' ? w : (w && w.target) || '')).filter(Boolean).join(', ');
      if (question.type === 'wordle') correctText = String(question.word || '');
    }

    if (!correctText) {
      if (revealEl) revealEl.remove();
      return;
    }

    // If it doesn't exist, create it once
    if (!revealEl) {
      revealEl = document.createElement('div');
      revealEl.className = 'student-answer-reveal';
      revealEl.dataset.joinCorrectReveal = '1';

      const title = document.createElement('div');
      title.className = 'student-answer-reveal-title';
      title.textContent = t('Correct Answer');

      const content = document.createElement('div');
      content.className = 'student-answer-reveal-content';

      revealEl.append(title, content);

      // Place it above the student's answer surface, below the prompt.
      const answersAnchor = document.getElementById('joinAnswers');
      if (wrap.id === 'joinQuestionInteractive' && answersAnchor) {
        wrap.insertBefore(revealEl, answersAnchor);
      } else {
        wrap.appendChild(revealEl);
      }
    }

    // Red-tint when we know the student was wrong; stay neutral when verdict is unknown
    // (e.g. live mode pre-reveal, deferred-feedback review without per-Q correctness).
    revealEl.classList.toggle('student-answer-reveal--bad', verdict === false);

    const contentEl = revealEl.querySelector('.student-answer-reveal-content');
    if (contentEl) fillJoinRevealContent(contentEl, question, correctText, verdict);
  };

  const latestName = String(state?.name || '').trim();
  if (latestName && latestName !== live.player.displayName) {
    live.player.displayName = latestName;
    setJoinTitle(latestName);
  }
  setJoinAvatar(state?.avatar);

  if (joinProgressEl) {
    // Climb has no number to reach: the trail is the progress.
    joinProgressEl.textContent = currentClimb()
      ? t('Question {n}', { n: Math.max(0, state.currentIndex + 1) })
      : `${Math.max(0, state.currentIndex + 1)} / ${state.totalQuestions}`;
  }
  if (joinScoreEl) {
    // Deferred feedback hides the running score until submission. With no
    // feedback, only the grade explicitly released by the teacher is shown.
    const releasedGrade = state.assignmentSubmitted && state.gradeReleasedAt && state.releasedGrade != null;
    const hideScore = live.player.mode === 'assignment'
      && (state.feedbackMode === 'none' ? !releasedGrade
        : state.feedbackMode !== 'instant' && !state.assignmentSubmitted && !live.player.assignment.reviewMode);
    if (hideScore) {
      joinScoreEl.textContent = '';
      joinScoreEl.classList.add('hidden');
    } else {
      joinScoreEl.textContent = releasedGrade
        ? t('Grade: {n}/100', { n: state.releasedGrade })
        : t('Score: {n}', { n: state.score });
      joinScoreEl.classList.remove('hidden');
    }
  }

  // Clear previous feedback to avoid carryover between questions
  // (but preserve immediate live-mode answer reveal HUD)
  if (!live.player.liveRevealApplied) {
    setJoinStatusHud('', '');
  }

  const renderInlinePoints = (_points) => {
    // Removed by request: do not show separate inline "+X pts" row.
    if (!joinAnswersEl) return;
    joinAnswersEl.querySelectorAll('[data-join-points-inline="1"]').forEach((el) => el.remove());
  };

  const renderInlineCorrection = (rrNow = null) => {
    const wrap = document.getElementById('joinQuestionInteractive') || joinAnswersEl;
    if (!wrap) return;
    wrap.querySelectorAll('[data-join-correction-inline="1"]').forEach((el) => el.remove());
    const corr = String(rrNow?.correction || '').trim();
    const audioKey = String(rrNow?.correctionAudioKey || '').trim();
    if (!corr && !audioKey) return;

    const p = teacherFeedbackBox(rrNow, Number(state?.question?.points || 0), getStudentAnswerTextFromUI());
    p.dataset.joinCorrectionInline = '1';

    const submissionWrap = document.getElementById('joinSubmission');
    if (wrap.id === 'joinQuestionInteractive' && submissionWrap) {
      wrap.insertBefore(p, submissionWrap);
    } else {
      wrap.appendChild(p);
    }
  };

  // 🤖 AI check note under the answer. A teacher's own feedback replaces it.
  const renderInlineAiNote = (note, rrNow = null) => {
    const wrap = document.getElementById('joinQuestionInteractive') || joinAnswersEl;
    if (!wrap) return;
    wrap.querySelectorAll('[data-join-ai-note="1"]').forEach((el) => el.remove());
    if (!note || String(rrNow?.correction || '').trim() || rrNow?.correctionAudioKey) return;
    const box = aiNoteBox(note, rrNow?.teacherGrade, Number(state?.question?.points || 0));
    if (!box) return;
    box.dataset.joinAiNote = '1';
    const submissionWrap = document.getElementById('joinSubmission');
    if (wrap.id === 'joinQuestionInteractive' && submissionWrap) wrap.insertBefore(box, submissionWrap);
    else wrap.appendChild(box);
  };

  if (state.phase !== 'question' || !state.question) {
    cancelPendingAssignmentQuestionAutoplay();
    stopAssignmentQuestionAudioPlayback();
    const oldOverlay = document.getElementById('matchPairsCenterOverlay');
    if (oldOverlay) oldOverlay.remove();

    applyJoinLayoutMode(false, null);
    stopJoinTimer();
    if (joinTimerEl) joinTimerEl.textContent = t('Time: —');
    if (joinQuestionWrap) joinQuestionWrap.classList.add('hidden');

    const canReroll = (state.phase === 'lobby' && !!live.player.randomNamesMode)
      || (live.player.mode === 'assignment' && !!live.player.randomNamesMode && !live.player.assignment.attemptId);
    if (rerollNameBtn) rerollNameBtn.classList.toggle('hidden', !canReroll);

    if (state.phase === 'lobby') {
      setStatus(joinStatusEl, t('Waiting for teacher to start…'), 'ok');
    } else if (state.phase === 'results') {
      // A live game's end music plays on the live screen only.
      if (live.player.mode === 'assignment' && !assignmentFinalPlayed) {
        playAssignmentSfx('final');
        assignmentFinalPlayed = true;
      }
      // Update header for finished state
      const modeLabel = document.getElementById('joinModeLabel');
      if (modeLabel) modeLabel.textContent = t('Game finished 🎉');
      // Clear status (shown in header now)
      renderLeaderboardInJoin(state.leaderboard || [], {
        answerText: live?.player?.lastAnswerText || '',
        isCorrect: live?.player?.lastAnswerCorrect,
        correctText: live?.player?.correctAnswerText || state.correctAnswer || ''
      });
    }
    renderJoinReveal();
    scheduleJoinAdaptiveFit();
    return;
  }

  if (joinQuestionWrap) joinQuestionWrap.classList.remove('hidden');
  if (rerollNameBtn) rerollNameBtn.classList.add('hidden');

  // Add body class to hide topbar
  document.body.classList.add('question-active');
  initReactionRow(); // Re-init to set correct mode

  // Update mode label in header row
  const modeLabel = document.getElementById('joinModeLabel');
  if (modeLabel) {
    modeLabel.textContent = live.player.game ? t('Game') : (live.player.mode === 'assignment' ? 'Assignment' : '');
  }

  const assignmentSubmitted = live.player.mode === 'assignment' && !!state.assignmentSubmitted;
  const assignmentTotal = Number(state.totalQuestions || 0);
  const answeredSet = new Set(Array.isArray(state.answeredQIndexes) ? state.answeredQIndexes.map((x) => Number(x)) : []);
  const allAssignmentAnswersSaved = live.player.mode === 'assignment' && assignmentTotal > 0 && answeredSet.size >= assignmentTotal;

  if (allAssignmentAnswersSaved && !assignmentSubmitted && !live.player.assignment.pendingComplete && !live.player.assignment.bypassAllAnsweredScreen) {
    cancelPendingAssignmentQuestionAutoplay();
    stopAssignmentQuestionAudioPlayback();
    stopJoinTimer();
    if (joinTimerEl) joinTimerEl.textContent = t('Time: —');
    if (joinProgressEl) joinProgressEl.textContent = t('Completed {done} / {total}', { done: answeredSet.size, total: assignmentTotal });
    if (joinPromptEl) joinPromptEl.textContent = t('End of quiz 🎉');
    if (joinAnswersEl) joinAnswersEl.innerHTML = '';
    if (assignmentPrevBtn) assignmentPrevBtn.classList.add('hidden');
    if (assignmentNextBtn) assignmentNextBtn.classList.add('hidden');
    if (assignmentNextPendingBtn) assignmentNextPendingBtn.classList.add('hidden');
    const isGame = !!live.player.game;
    if (assignmentBannerEl) {
      assignmentBannerEl.classList.remove('hidden');
      assignmentBannerEl.textContent = isGame ? t('That was the last question.') : t('All answers saved. Submit assignment to finish.');
    }
    setJoinStatusHud(t('All answers saved ✅'), 'ok');
    setStatus(joinStatusEl, isGame ? t('That was the last question.') : t('End of quiz reached. Submit assignment to finish.'), 'ok');
    const allowEditing = state.feedbackMode !== 'instant' && !live.player.assignment.state?.attempt?.adaptive;
    const climbEnd = climbEndText();
    showAssignmentCompleteMessage(climbEnd ? climbEnd.text : (isGame ? t('See your score and your answers.') : 'All answers are saved. You reached the end of the quiz.'), {
      title: climbEnd ? climbEnd.title : 'End of quiz 🎉',
      showFinishButton: true,
      finishLabel: isGame ? t('🏁 See my score') : 'Submit assignment',
      showReviewButton: allowEditing,
      reviewLabel: 'Edit answers',
    });
    scheduleJoinAdaptiveFit();
    return;
  }

  if (maybeRenderListeningFinished(state)) {
    scheduleJoinAdaptiveFit();
    return;
  }

  hideAssignmentCompleteMessage();

  const key = `${state.phase}:${state.currentIndex}:${Number(state.questionStartedAt || 0)}`;
  const isAssignmentQuestionPhase = live.player.mode === 'assignment' && state.phase === 'question' && !state.assignmentSubmitted;
  const assignmentQuestionChanged = isAssignmentQuestionPhase
    && (state.currentIndex !== lastRenderedQuestionIndex || live.player.renderKey !== key);

  // Play answering ambient when entering a new question in assignment mode.
  // If the question has prompt audio, hold off — runAssignmentQuestionMediaSequence
  // will start ambient only after the audio finishes, so it never overlaps.
  if (assignmentQuestionChanged) {
    cancelPendingAssignmentQuestionAutoplay();
    stopAssignmentQuestionAudioPlayback();
    lastAssignmentAudioKey = '';
    // New question on screen — the reveal (if any) is over, ambient may flow again.
    live.player.assignment.suppressAmbientResume = false;
    lastRenderedQuestionIndex = state.currentIndex;
    pickNewAnsweringTrack();
    if (!hasAssignmentQuestionAudio(state.question)) {
      playAssignmentSfx('answering');
    }
  } else if (!isAssignmentQuestionPhase) {
    cancelPendingAssignmentQuestionAutoplay();
  }
  const shouldRenderQuestion = live.player.renderKey !== key;
  if (shouldRenderQuestion) {
    live.player.renderKey = key;
    live.player.submittedForIndex = state.answeredCurrent ? state.currentIndex : null;
    live.player.currentQuestion = state.question;
    live.player.pinSelection = null;
    live.player.pinSelections = [];
    // Fresh question render → no edits pending.
    live.player.assignment.dirtyAnswer = false;

    // --- NEW: Reset Bet UI state for the new question ---
    live.player.selectedBet = 0;
    betSelected = false;
    const betBtn = document.getElementById('betIndicator');
    if (betBtn) {
      betBtn.classList.remove('selected');
    }

    renderJoinQuestion(state.question);
    setJoinStatusHud('', '');
    animatePulse(joinQuestionWrap);
  }

  const questionClosed = !!state.questionClosed;
  const isPoll = !!state.question?.isPoll;

  if (!isAssignmentQuestionPhase || questionClosed) {
    cancelPendingAssignmentQuestionAutoplay();
  }

  if (assignmentQuestionChanged && !questionClosed && hasAssignmentQuestionAudio(state.question)) {
    const assignmentAudioKey = `${state.currentIndex}:${Number(state.questionStartedAt || 0)}`;
    if (lastAssignmentAudioKey !== assignmentAudioKey) {
      lastAssignmentAudioKey = assignmentAudioKey;
      cancelPendingAssignmentQuestionAutoplay();
      assignmentPromptAutoplayTimer = setTimeout(() => {
        assignmentPromptAutoplayTimer = null;
        runAssignmentQuestionMediaSequence(state.question, assignmentAudioKey).catch(() => { });
      }, 350);
    }
  }

  if (questionClosed) {
    stopJoinTimer();
    if (joinTimerEl) {
      const hasLimit = Number(state?.question?.timeLimit) > 0;
      joinTimerEl.textContent = hasLimit ? 'Time: 0s' : 'Time: No limit';
    }
  } else {
    startJoinTimer(state);
  }

  // Question just closed (instant feedback reveal, etc.) — silence the
  // answering loop so the student can read the result without hall.mp3
  // crashing in. The next question's render will restart ambient.
  if (questionClosed && state.currentIndex !== lastClosedQuestionIndex) {
    stopAllAssignmentAmbient();
    // Also cut the question prompt audio — the student may have answered
    // mid-playback, and the reveal shouldn't have it talking over it.
    stopAssignmentQuestionAudioPlayback();
    lastClosedQuestionIndex = state.currentIndex;
  }

  // In assignment mode with deferred feedback (non-instant) and not yet submitted,
  // a previously-saved answer can be edited and re-saved until the student finalizes.
  const isEditableSavedAnswer = live.player.mode === 'assignment'
    && !!state.answeredCurrent
    && !assignmentSubmitted
    && state.feedbackMode !== 'instant'
    && !live.player.assignment.reviewMode;

  // Inputs stay enabled in editable mode; the submit button gates re-save vs continue.
  const shouldDisable = questionClosed
    || assignmentSubmitted
    || (!!state.answeredCurrent && !isEditableSavedAnswer)
    || isAnswerFullscreenLocked();

  // Same conditions minus the (temporary) fullscreen lock: a locked question
  // ends any still-playable game round so Enter reaches the Continue button.
  if (questionClosed || assignmentSubmitted || (!!state.answeredCurrent && !isEditableSavedAnswer)) {
    freezeActiveGameRound();
  }

  if (joinSubmitBtn) {
    const isAssignment = live.player.mode === 'assignment';
    const isSlide = state.question?.type === 'slide';
    // After a saved answer, show Continue so the student can advance. If they edit the
    // inputs (dirty), flip back to Save answer so the change actually gets persisted.
    const isContinueMode = isAssignment
      && (questionClosed || (state.answeredCurrent && !live.player.assignment.dirtyAnswer))
      && !assignmentSubmitted;

    if (isSlide && !isAssignment) {
      joinSubmitBtn.classList.add('hidden');
      joinSubmitBtn.disabled = true;
      joinSubmitBtn.dataset.mode = 'slide';
    } else if (isContinueMode) {
      joinSubmitBtn.innerHTML = (live.player.assignment.pendingComplete ? t('Finish quiz') : t('Continue')) + joinSubmitEnterHint();
      joinSubmitBtn.dataset.mode = live.player.assignment.pendingComplete ? 'finish' : 'continue';
      joinSubmitBtn.disabled = false;
    } else {
      joinSubmitBtn.classList.remove('hidden');
      joinSubmitBtn.innerHTML = isSlide ? t('Continue') + joinSubmitEnterHint() : (isAssignment ? t('Save answer') + joinSubmitEnterHint() : t('Submit'));
      joinSubmitBtn.dataset.mode = isAssignment ? 'save' : 'submit';
      joinSubmitBtn.disabled = shouldDisable;
    }
    syncJoinSubmitGameMute();

    const pts = Number(state.question?.points || 0).toLocaleString('en-US');
    joinSubmitBtn.title = isSlide ? t('Teaching slide — no answer needed') : (isPoll ? t('Poll question (no points)') : t('{pts} points', { pts }));
    if (isAnswerFullscreenLocked()) {
      setJoinStatusHud('Exit fullscreen to answer.', 'bad');
    } else if (!questionClosed && joinSubmitBtn.disabled && live.player.mode === 'live' && !live.player.liveRevealApplied) {
      setJoinStatusHud(t('Answer submitted. Waiting for reveal…'), 'ok');
    }
  }

  // --- NEW: Lock the bet button if the question is closed or answered ---
  const betBtn = document.getElementById('betIndicator');
  if (betBtn) {
    betBtn.disabled = shouldDisable;
  }

  if (live.player.mode === 'assignment') {
    const total = Number(state.totalQuestions || 0);
    const idx = Number(state.currentIndex || 0);
    const answered = new Set(Array.isArray(state.answeredQIndexes) ? state.answeredQIndexes.map((x) => Number(x)) : []);
    const hasUnanswered = [...Array(Math.max(0, total)).keys()].some((i) => !answered.has(i));

    const isReview = !!live.player.assignment.reviewMode;
    const adaptiveOpen = isAdaptiveAssignmentOpen();

    if (adaptiveOpen) {
      [assignmentPrevBtn, assignmentNextBtn, assignmentNextPendingBtn].forEach((btn) => btn?.classList.add('hidden'));
    } else if (assignmentPrevBtn) {
      assignmentPrevBtn.classList.remove('hidden');
      assignmentPrevBtn.disabled = idx <= 0 || (assignmentSubmitted && !isReview);
    }
    if (assignmentNextBtn && !adaptiveOpen) {
      assignmentNextBtn.classList.remove('hidden');
      assignmentNextBtn.disabled = idx >= Math.max(0, total - 1) || (assignmentSubmitted && !isReview);
    }
    if (assignmentNextPendingBtn && !adaptiveOpen) {
      assignmentNextPendingBtn.classList.remove('hidden');
      assignmentNextPendingBtn.disabled = !hasUnanswered || assignmentSubmitted;
    }

    if (assignmentBannerEl) {
      assignmentBannerEl.classList.remove('hidden');
      assignmentBannerEl.textContent = isReview
        ? `Reviewing question ${idx + 1} of ${total}`
        : assignmentSubmitted
          ? 'Assignment submitted. Waiting for teacher review.'
          : adaptiveOpen
            ? (currentClimb() ? t('Answered: {n}', { n: answered.size }) : t('Answered {done}/{total}', { done: answered.size, total }))
            : `Answered ${answered.size}/${total}. Use Next unanswered to continue.`;
    }
  } else {
    if (assignmentPrevBtn) assignmentPrevBtn.classList.add('hidden');
    if (assignmentNextBtn) assignmentNextBtn.classList.add('hidden');
    if (assignmentNextPendingBtn) assignmentNextPendingBtn.classList.add('hidden');
    if (assignmentBannerEl) {
      assignmentBannerEl.classList.add('hidden');
      assignmentBannerEl.textContent = '';
    }
  }

  const rrNow = state.revealedResult;
  renderInlineCorrection(rrNow);
  renderInlineAiNote(state.aiNote, rrNow);
  if (rrNow && rrNow.graded !== false) renderInlinePoints(rrNow.pointsAwarded);

  if (questionClosed) {
    if (isPoll) {
      setJoinStatusHud(t('🗳️ Poll closed. Results on projector.'), 'ok');
      setStatus(joinStatusEl, t('Poll closed.'), 'ok');
    } else {
      const rr = state.revealedResult;
      const closeReason = String(state.questionCloseReason || '').trim();
      const closedMsg = closeReason === 'all_answered'
        ? t('Everyone answered. Waiting for next question…')
        : (closeReason === 'manual_reveal' ? t('Teacher closed the question. Waiting for next question…') : t('Question closed.'));
      if (rr) {
        const corr = String(rr.correction || '').trim();
        if (corr) {
          setJoinStatusHud('', '');
        } else if (rr.graded === false) {
          setJoinStatusHud(t('📝 Waiting for teacher grading.'), 'ok');
        } else {
          // Highlight items: green for correct, red for student's wrong answer
          const partialScore = Number(rr.partialScore || 0);
          const partialTotal = Number(rr.partialTotal || 0);
          const isPartial = !rr.correct && isPartialCreditType(state.question?.type) && partialScore > 0 && partialTotal > 0;
          const resultText = rr.correct
            ? t('✅ Correct')
            : (isPartial ? `⚠️ ${partialCreditLabel(state.question?.type, partialScore, partialTotal)}` : t('❌ Incorrect'));
          const pts = Number(rr.pointsAwarded || 0);

          // FIX: Show negative deductions properly
          let pointsText = '';
          if (pts > 0) pointsText = ` +${pts} points`;
          else if (pts < 0) pointsText = ` ${pts} points`;

          let feedback = `${resultText}${pointsText}`;
          if (state.question.type === 'error_hunt' && state.correctAnswer) {
            feedback += t(' · Correct: {answer}', { answer: state.correctAnswer });
          }
          // 🤖 An AI score is a mark, not right or wrong.
          const possiblePts = Number(state.question.points || 0);
          if (rr.teacherGrade?.by === 'ai') feedback = t('Score: {n}', { n: possiblePts > 0 ? `${pts} / ${possiblePts}` : pts });
          setJoinStatusHud(feedback, rr.correct || (isPartial && pts > 0) ? 'ok' : 'bad');
          highlightAnswerItems(rr.correct, state);

          // Disable all choice inputs and interactivity
          if (joinAnswersEl) {
            joinAnswersEl.querySelectorAll('input, select, button, textarea').forEach((el) => {
              el.disabled = true;
            });
            joinAnswersEl.style.pointerEvents = 'none'; // Prevent any further clicks
          }
        }
      } else {
        setJoinStatusHud(closedMsg, 'ok');
      }
    }
  } else if (assignmentSubmitted) {
    setStatus(joinStatusEl, t('Assignment submitted.'), 'ok');
  } else if (state.answeredCurrent) {
    const rr = state.revealedResult;
    const corr = String(rr?.correction || '').trim();
    if (corr) {
      setJoinStatusHud('', '');
    } else if (!live.player.liveRevealApplied) {
      // Only set generic status if immediate live reveal is not showing
    }
    if (!live.player.liveRevealApplied) {
      setStatus(joinStatusEl, live.player.mode === 'assignment' ? t('Answer saved.') : t('Answer received.'), 'ok');
    }
  } else {
    // Status shown in header row now, no need for separate status line
    setStatus(joinStatusEl, '', '');
  }

  renderJoinReveal();
  scheduleJoinAdaptiveFit();
  suppressAnswerInputSuggestions();
  autofocusFirstAnswerInput(state);
  scheduleAnswerKeyHint();
}

function suppressAnswerInputSuggestions() {
  // Stop the browser from offering previously-typed answers as autocomplete suggestions
  // (and from underlining "misspelled" words, which surfaces a similar suggestion popup).
  if (!joinAnswersEl) return;
  joinAnswersEl.querySelectorAll('input[type="text"], textarea').forEach((el) => {
    el.setAttribute('autocomplete', 'off');
    el.setAttribute('autocorrect', 'off');
    el.setAttribute('spellcheck', 'false');
  });
}

function autofocusFirstAnswerInput(state) {
  // Only on a fresh question — re-renders for the same index shouldn't steal focus
  // from wherever the student already put it (e.g. Continue button after save).
  const idx = Number(state?.currentIndex);
  if (!Number.isFinite(idx)) return;
  if (live.player.autofocusedQuestionIndex === idx) return;
  live.player.autofocusedQuestionIndex = idx;

  // Skip if the question is already answered/closed — focus belongs on Continue, not input.
  if (state?.answeredCurrent || state?.questionClosed) return;
  if (live.player.assignment.reviewMode) return;
  if (!joinAnswersEl) return;

  // Autofocus intentionally disabled: the student must click/tap into the answer
  // field themselves so the cursor doesn't jump into the first input on navigation
  // or Continue. (Index tracking above is kept harmless in case it's reinstated.)
}

// All enabled typed-answer fields in the current question, in document order.
function answerTextInputs() {
  if (!joinAnswersEl) return [];
  return Array.from(joinAnswersEl.querySelectorAll(
    'input[type="text"]:not(:disabled), textarea:not(:disabled)'
  ));
}

// First typed-answer field that is still empty, or null if all are filled.
function firstBlankAnswerInput() {
  return answerTextInputs().find((f) => !String(f.value || '').trim()) || null;
}

// Show a subtle grey "t" key hint on the first blank answer field while no text
// field is focused, signalling that pressing 't' jumps the cursor there. The hint
// is cleared whenever a field is focused or once every field is filled.
function updateAnswerKeyHint() {
  document.querySelectorAll('.answer-key-hint').forEach((n) => n.remove());

  if (!joinAnswersEl) return;
  if (live.player.mode !== 'assignment') return;
  if (live.player.assignment?.reviewMode) return;
  if (!joinQuestionWrap || joinQuestionWrap.classList.contains('hidden')) return;

  const active = document.activeElement;
  if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) return;

  const input = firstBlankAnswerInput();
  if (!input) return;
  const parent = input.parentElement;
  if (!parent) return;

  // Anchor the badge inside the field's own parent so it tracks the input under
  // any layout (single text box, inline gaps) and the adaptive-fit scale transform.
  if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';

  const hint = document.createElement('span');
  hint.className = 'answer-key-hint';
  hint.textContent = 't';
  hint.setAttribute('aria-hidden', 'true');
  hint.style.left = (input.offsetLeft + input.offsetWidth - 24) + 'px';
  hint.style.top = (input.offsetTop + 6) + 'px';
  parent.appendChild(hint);
}

// Defer past the adaptive-fit rAF so offset metrics are read after layout settles.
function scheduleAnswerKeyHint() {
  requestAnimationFrame(() => requestAnimationFrame(updateAnswerKeyHint));
}

function scheduleJoinAdaptiveFit() {
  if (live.player.adaptiveFitRaf) return;
  live.player.adaptiveFitRaf = requestAnimationFrame(() => {
    live.player.adaptiveFitRaf = null;
    applyAdaptiveFitJoin();
  });
}

function applyAdaptiveFitJoin() {
  if (!joinCardEl || !joinQuestionWrap) return;

  const active = !joinQuestionWrap.classList.contains('hidden');
  joinCardEl.classList.toggle('adaptive-active', active);
  joinCardEl.classList.remove('fit-l1', 'fit-l2', 'fit-l3', 'fit-l4', 'overflow-risk');
  joinQuestionWrap.classList.remove('adaptive-scaled');
  joinQuestionWrap.style.removeProperty('--adaptive-scale');

  if (!active) {
    joinCardEl.style.removeProperty('max-height');
    return;
  }

  const rect = joinCardEl.getBoundingClientRect();
  const viewportH = window.innerHeight || document.documentElement.clientHeight || 900;
  const available = Math.max(220, Math.floor(viewportH - rect.top - 8));
  joinCardEl.style.maxHeight = `${available}px`;

  const isOverflowing = () => (
    joinCardEl.scrollHeight > joinCardEl.clientHeight + 2
    || joinCardEl.scrollWidth > joinCardEl.clientWidth + 2
  );

  if (!isOverflowing()) return;
  joinCardEl.classList.add('fit-l1');
  if (!isOverflowing()) return;
  joinCardEl.classList.add('fit-l2');
  if (!isOverflowing()) return;
  joinCardEl.classList.add('fit-l3');
  if (!isOverflowing()) return;
  joinCardEl.classList.add('fit-l4');
  if (!isOverflowing()) return;

  const contentH = Math.max(1, joinQuestionWrap.scrollHeight);
  const scale = Math.max(0.68, Math.min(1, (available - 6) / contentH));
  if (scale < 0.995) {
    joinQuestionWrap.classList.add('adaptive-scaled');
    joinQuestionWrap.style.setProperty('--adaptive-scale', scale.toFixed(3));
  }

  if (isOverflowing()) {
    joinCardEl.classList.add('overflow-risk');
    console.warn('[PinPlay][fit][student] Overflow risk remains', {
      qType: live.player.currentQuestion?.type || null,
      qPromptLen: String(live.player.currentQuestion?.prompt || '').length,
      scrollH: joinCardEl.scrollHeight,
      clientH: joinCardEl.clientHeight,
    });
  }
}

function applyJoinLayoutMode(active, question = null) {
  if (!joinCardEl) return;
  const isActive = !!active;
  joinCardEl.classList.toggle('question-active', isActive);
  document.body.classList.toggle('question-active', isActive);
  const qType = String(question?.type || '').trim();
  if (qType) joinCardEl.dataset.qtype = qType;
  else delete joinCardEl.dataset.qtype;
  joinCardEl.classList.toggle('has-image', !!question?.imageData);
  const hasVideo = question?.media?.kind === 'video' && !!(question.media.url || question.media.embedUrl);
  joinCardEl.classList.toggle('has-video', !!hasVideo);
  joinCardEl.classList.toggle('slide-text-only', qType === 'slide' && !question?.imageData && !hasVideo && !String(question?.readingText || '').trim());
  joinSlideMarkEl?.classList.toggle('hidden', !(isActive && qType === 'slide'));
  if (joinSlideMarkEl) {
    // Climb: the slide's place in its step's lesson, as 🎓 2/4.
    const lesson = isActive && qType === 'slide' ? climbLessonPlace() : null;
    joinSlideMarkEl.dataset.lesson = lesson ? `${lesson.i}/${lesson.n}` : '';
    joinSlideMarkEl.classList.toggle('has-lesson', !!lesson);
    const label = lesson ? t('Lesson: slide {i} of {n}', { i: lesson.i, n: lesson.n }) : t('Teaching slide');
    joinSlideMarkEl.title = label;
    joinSlideMarkEl.setAttribute('aria-label', label);
  }
  if (joinSlideAudioEl) {
    joinSlideAudioEl.replaceChildren();
    joinSlideAudioEl.classList.add('hidden');
    joinSlideAudioEl.classList.remove('audio-playing');
  }
}

// Teaching slide letters: the stylesheet size is the largest. They shrink only
// as far as the room needs (halving the gap, so no room is wasted), and the
// line breaks the teacher typed stay. Then, if shrinking up to 10% more keeps
// a typed line whole instead of wrapping it, they shrink that far too.
// Mirrored in app.js and play.js.
const SLIDE_NO_WRAP_SHRINK = 0.9;
function slideTextLineCount(el) {
  const fontPx = parseFloat(getComputedStyle(el).fontSize) || 16;
  const range = document.createRange();
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const middles = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.nodeValue.trim()) continue;
    range.selectNodeContents(node);
    for (const r of range.getClientRects()) if (r.width >= 1) middles.push((r.top + r.bottom) / 2);
  }
  middles.sort((a, b) => a - b);
  let lines = 0;
  let lineMiddle = -Infinity;
  for (const y of middles) {
    if (y - lineMiddle > fontPx * 0.5) {
      lines += 1;
      lineMiddle = y;
    }
  }
  return lines;
}
function fitSlideText(el, minPx, fits, priority = '') {
  el.style.removeProperty('font-size');
  el.style.removeProperty('--slide-line-gap');
  const start = parseFloat(getComputedStyle(el).fontSize) || 48;
  const setSize = (px) => el.style.setProperty('font-size', `${px}px`, priority);
  let size = start;
  if (!fits()) {
    let lo = Math.min(minPx, start);
    let hi = start;
    setSize(lo);
    if (fits()) {
      while (hi - lo > 0.5) {
        const mid = (lo + hi) / 2;
        setSize(mid);
        if (fits()) lo = mid;
        else hi = mid;
      }
    }
    size = lo;
    setSize(size);
  }
  const floor = Math.max(minPx, size * SLIDE_NO_WRAP_SHRINK);
  if (floor < size) {
    const lines = slideTextLineCount(el);
    setSize(floor);
    const fewest = slideTextLineCount(el);
    if (fewest < lines) {
      let lo = floor;
      let hi = size;
      while (hi - lo > 0.25) {
        const mid = (lo + hi) / 2;
        setSize(mid);
        if (slideTextLineCount(el) <= fewest) lo = mid;
        else hi = mid;
      }
      size = lo;
    }
  }
  if (size === start) el.style.removeProperty('font-size');
  else setSize(size);
  return size;
}

// Each typed line of a teaching slide is its own block, so room left under
// the text spreads the lines apart and each idea or example stands on its own;
// the wrapped parts of one line stay together. At most 0.8 of the letter
// height goes between two lines. Mirrored in app.js and play.js.
const SLIDE_LINE_GAP_MAX_EM = 0.8;
function slideLinesHtml(text) {
  return formatReadingTextHtml(text).split(/\r?\n/)
    .map((line) => `<span class="slide-line">${line.trim() ? line : ''}</span>`)
    .join('');
}
function spreadSlideLines(el, fits) {
  el.style.removeProperty('--slide-line-gap');
  if (el.querySelectorAll('.slide-line').length < 2) return 0;
  const setGap = (px) => el.style.setProperty('--slide-line-gap', `${px}px`);
  let lo = 0;
  let hi = (parseFloat(getComputedStyle(el).fontSize) || 16) * SLIDE_LINE_GAP_MAX_EM;
  setGap(hi);
  if (fits()) return hi;
  while (hi - lo > 0.5) {
    const mid = (lo + hi) / 2;
    setGap(mid);
    if (fits()) lo = mid;
    else hi = mid;
  }
  lo = Math.floor(lo);
  if (lo > 0) setGap(lo);
  else el.style.removeProperty('--slide-line-gap');
  return lo;
}

// A teaching slide with a picture or a text: the title takes at most about a
// third of the screen (its letters shrink until it does), and the picture
// fills the room left between the title and the bottom bar.
const SLIDE_TITLE_MAX_SHARE = 0.3;
const SLIDE_TITLE_MIN_PX = 22;
const SLIDE_GAP_PX = 14;
// A text-only slide fills the screen: its letters shrink until the whole text
// fits between the header and the bottom bar.
const SLIDE_TEXT_MIN_PX = 16;
function fitSlideLayout() {
  if (!joinCardEl || !joinPromptEl || !joinQuestionWrap) return;
  joinPromptEl.style.removeProperty('font-size');
  const isSlide = joinCardEl.classList.contains('question-active') && joinCardEl.dataset.qtype === 'slide';
  if (!isSlide || joinCardEl.classList.contains('slide-text-only')) {
    joinQuestionWrap.style.removeProperty('--slide-top');
    joinQuestionWrap.style.removeProperty('--slide-bottom');
    if (isSlide) {
      const fits = () => joinPromptEl.scrollHeight <= joinPromptEl.clientHeight;
      fitSlideText(joinPromptEl, SLIDE_TEXT_MIN_PX, fits, 'important');
      spreadSlideLines(joinPromptEl, fits);
    }
    return;
  }
  const viewportH = window.innerHeight || document.documentElement.clientHeight || 900;
  const maxH = viewportH * SLIDE_TITLE_MAX_SHARE;
  fitSlideText(joinPromptEl, SLIDE_TITLE_MIN_PX, () => joinPromptEl.offsetHeight <= maxH, 'important');
  const bar = document.getElementById('joinQuestionInteractive');
  const top = joinPromptEl.getBoundingClientRect().bottom;
  const bottom = bar ? viewportH - bar.getBoundingClientRect().top : 0;
  joinQuestionWrap.style.setProperty('--slide-top', `${Math.round(top + SLIDE_GAP_PX)}px`);
  joinQuestionWrap.style.setProperty('--slide-bottom', `${Math.round(Math.max(0, bottom) + SLIDE_GAP_PX)}px`);
}
window.addEventListener('resize', fitSlideLayout);
if (typeof ResizeObserver === 'function') {
  const slideBar = document.getElementById('joinQuestionInteractive');
  if (slideBar) new ResizeObserver(fitSlideLayout).observe(slideBar);
}

function renderJoinQuestion(question) {
  const oldOverlay = document.getElementById('matchPairsCenterOverlay');
  if (oldOverlay) oldOverlay.remove();
  joinQuestionWrap?.querySelectorAll('.question-video-wrap').forEach((el) => el.remove());

  // Tear down any previous Spelling Bee round (removes its document keydown listener)
  // before rendering the next question.
  if (_spellingBeeController) {
    // Stash any unsaved progress for THIS question before tearing it down, so
    // arrow-navigating back to it resumes instead of restarting (client-only).
    if (_spellingBeeProgressIndex != null && typeof _spellingBeeController.getState === 'function') {
      try {
        const snap = _spellingBeeController.getState();
        if (snap) _spellingBeeProgress.set(_spellingBeeProgressIndex, snap);
      } catch (e) { /* noop */ }
    }
    try { _spellingBeeController.destroy(); } catch (e) { /* noop */ }
    _spellingBeeController = null;
  }
  _spellingBeeProgressIndex = null;
  _spellingBeeRoundActive = false;
  if (_wordleController) {
    if (_wordleProgressIndex != null && typeof _wordleController.getState === 'function') {
      try {
        const snap = _wordleController.getState();
        if (snap) _wordleProgress.set(_wordleProgressIndex, snap);
      } catch (e) { /* noop */ }
    }
    try { _wordleController.destroy(); } catch (e) { /* noop */ }
    _wordleController = null;
  }
  _wordleProgressIndex = null;
  _wordleRoundActive = false;

  applyJoinLayoutMode(true, question);
  if (question.type !== 'slide') fitSlideLayout();
  if (joinSubmitBtn) {
    if (live.player.assignment.reviewMode || (question.type === 'slide' && live.player.mode !== 'assignment')) {
      joinSubmitBtn.classList.add('hidden');
    } else {
      joinSubmitBtn.classList.remove('hidden');
    }
  }
  if (joinPromptEl) {
    if (question.type === 'context_gap') {
      // Sentence is rendered inline with input blanks below; show a generic cue here instead of duplicating it.
      const gapCount = Math.max(1, Math.min(10, Number(question.gapCount || (question.gaps || []).length || 1)));
      joinPromptEl.textContent = gapCount > 1 ? '🕳️ Fill in the gaps' : '🕳️ Fill in the gap';
    } else {
      const icon = questionTypeIcon(question.type);
      const promptText = question.prompt || '(No question text)';
      joinPromptEl.innerHTML = question.type === 'slide'
        ? `<span class="slide-prompt-text">${slideLinesHtml(promptText)}</span>`
        : escapeHtml(icon ? `${icon} ${promptText}` : promptText);
    }
    const isReplayable = live.player.mode === 'assignment' && hasAssignmentQuestionAudio(question);
    const eq = document.createElement('span');
    if (isReplayable) {
      eq.className = 'audio-eq audio-eq-replay';
      eq.setAttribute('role', 'button');
      eq.setAttribute('tabindex', '0');
      eq.title = t('Replay question audio');
      eq.setAttribute('aria-label', 'Replay question audio');
      eq.addEventListener('click', () => {
        const q = live.player.currentQuestion;
        if (!q) return;
        // Never play the prompt over a voice recording in progress.
        if (_voiceRecordRecorder && _voiceRecordRecorder.state === 'recording') return;
        stopAssignmentQuestionAudioPlayback();
        // Always attempt the resume — even when playback failed or was
        // interrupted, the answering track was paused at click time and
        // resumeAssignmentAnsweringAmbient's guards (another audio playing,
        // reveal in progress, muted) decide whether ambient belongs back.
        playAssignmentQuestionAudio(q, { preserveAmbient: true })
          .catch(() => {})
          .finally(() => { resumeAssignmentAnsweringAmbient(); });
      });
      eq.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); eq.click(); }
      });
    } else {
      eq.className = 'audio-eq';
      eq.setAttribute('aria-hidden', 'true');
    }
    eq.innerHTML = '<span class="ring r1"></span><span class="ring r2"></span><span class="ring r3"></span><span class="emoji">🎧</span>';
    if (question.type !== 'slide' || !joinSlideAudioEl) joinPromptEl.append(' ', eq);
    else if (isReplayable) {
      joinSlideAudioEl.append(eq);
      joinSlideAudioEl.classList.remove('hidden');
    }
    joinPromptEl.classList.remove('audio-playing');
  }

  // Store current question for keyboard shortcut
  live.player.currentQuestion = question;

  if (joinAnswersEl) {
    if (typeof _stopVoiceTextRecognition === 'function') _stopVoiceTextRecognition();
    joinAnswersEl.innerHTML = '';
    joinAnswersEl.style.pointerEvents = 'auto';
    joinAnswersEl.classList.remove('two-col', 'answers-locked');
  }
  if (!joinAnswersEl) return;

  const preVideoCfg = assignmentVideoEmbedConfig(question.media);
  const hasQuestionVideo = live.player.mode === 'assignment' && preVideoCfg.kind === 'video' && !!preVideoCfg.src;
  const readingText = question.type !== 'pin' ? String(question.readingText || '') : '';
  const hasReadingText = !!readingText.trim();
  const hasSharedImage = !hasReadingText && !hasQuestionVideo && question.type !== 'pin' && !!question.imageData;
  const hasAnyImage = !hasReadingText && !hasQuestionVideo && !!question.imageData;
  joinAnswersEl.classList.toggle('has-question-image', hasSharedImage);
  joinAnswersEl.classList.toggle('has-question-reading', hasReadingText);
  if (joinPromptEl) {
    joinPromptEl.classList.toggle('with-image', hasAnyImage);
    joinPromptEl.classList.toggle('with-reading', hasReadingText);
  }

  // Clear background first
  if (joinQuestionWrap) {
    joinQuestionWrap.style.backgroundImage = '';
    joinQuestionWrap.style.backgroundSize = 'contain';
    joinQuestionWrap.style.backgroundPosition = 'center';
    joinQuestionWrap.style.backgroundRepeat = 'no-repeat';
    const oldReading = joinQuestionWrap.querySelector('.reading-text-block');
    if (oldReading) oldReading.remove();
  }
  const interactiveOverlay = document.getElementById('joinQuestionInteractive');
  if (interactiveOverlay) interactiveOverlay.classList.toggle('interactive-overlay', hasAnyImage || hasReadingText);

  if (hasAnyImage) {
    let imgSrc = question.imageData;
    if (!imgSrc.startsWith("http") && !imgSrc.startsWith("data:")) {
      const base = loadBackendUrl() || "https://api.pinplay.win";
      imgSrc = `${base}/api/media/${imgSrc}`;
    }
    if (joinQuestionWrap) {
      if (question.type !== 'match_pairs') {
        joinQuestionWrap.style.backgroundImage = `url("${imgSrc}")`;
      }
    }
  }

  if (hasReadingText && joinQuestionWrap) {
    const readingBlock = document.createElement('div');
    readingBlock.className = 'reading-text-block';
    readingBlock.innerHTML = formatReadingTextHtml(readingText);
    // Block selection, drag, and context menus on the reading text — these
    // would let students extract the passage for translation / AI help.
    readingBlock.addEventListener('selectstart', (e) => e.preventDefault());
    readingBlock.addEventListener('dragstart', (e) => e.preventDefault());
    readingBlock.addEventListener('contextmenu', (e) => e.preventDefault());
    joinQuestionWrap.insertBefore(readingBlock, interactiveOverlay || null);
  }

  if (question.isPoll) {
    const note = document.createElement('p');
    note.className = 'small';
    note.textContent = t('Poll mode: anonymous results, no points.');
    joinAnswersEl.appendChild(note);
  }

  const videoCfg = assignmentVideoEmbedConfig(question.media);
  const hasVideo = videoCfg.kind === 'video' && !!videoCfg.src;
  const allowVideoForStudent = live.player.mode === 'assignment';
  const shouldRenderImage = !allowVideoForStudent || !hasVideo;
  if (!shouldRenderImage && joinQuestionWrap) {
    joinQuestionWrap.style.backgroundImage = '';
  }
  if (allowVideoForStudent && hasVideo && joinQuestionWrap) {
    const wrap = document.createElement('div');
    wrap.className = 'top-space question-video-wrap';
    if (videoCfg.provider === 'direct') {
      const v = document.createElement('video');
      v.src = videoCfg.src;
      v.controls = true;
      v.preload = 'metadata';
      v.className = 'question-video-el';
      const vStart = videoCfg.startAt || 0;
      v.addEventListener('loadedmetadata', () => { v.currentTime = vStart; }, { once: true });
      // When replaying, snap back into the configured [startAt, endAt] window
      // if the playhead is outside it (e.g. left at endAt or scrubbed to 0).
      v.addEventListener('play', () => {
        if (v.currentTime < vStart || (videoCfg.endAt != null && v.currentTime >= videoCfg.endAt)) {
          v.currentTime = vStart;
        }
        // Duck the ambient loop while the video plays, like question audio does.
        pauseAssignmentAnsweringAmbient();
      });
      v.addEventListener('timeupdate', () => {
        if (videoCfg.endAt != null && v.currentTime >= videoCfg.endAt) v.pause();
      });
      v.addEventListener('pause', () => { resumeAssignmentAnsweringAmbient(); });
      v.addEventListener('ended', () => { resumeAssignmentAnsweringAmbient(); });
      wrap.appendChild(v);
    } else {
      const iframe = document.createElement('iframe');
      iframe.src = videoCfg.src;
      iframe.allow = 'autoplay; encrypted-media';
      iframe.allowFullscreen = true;
      iframe.className = 'question-video-el';
      wrap.appendChild(iframe);
      // Enforce the [startAt, endAt] clip across the iframe boundary so the
      // configured window is honored on every (re)play, not just the first.
      const vStart = videoCfg.startAt || 0;
      if (videoCfg.provider === 'youtube') {
        setupYouTubeClip(iframe, vStart, videoCfg.endAt);
      } else if (videoCfg.provider === 'vimeo') {
        setupVimeoClip(iframe, vStart, videoCfg.endAt);
      }
    }
    joinQuestionWrap.insertBefore(wrap, document.getElementById('joinQuestionInteractive') || null);
  }

  if (question.type === 'slide') {
    fitSlideLayout();
    requestAnimationFrame(fitSlideLayout);
    return;
  }

  // Remove the old inline image preview logic for generic questions

  if (['mcq', 'multi', 'tf'].includes(question.type)) {
    const isMulti = question.type === 'multi';

    const indices = answerDisplayOrder(question);

    indices.forEach((origIdx, displayNum) => {
      const a = question.answers[origIdx];
      const row = document.createElement('label');
      row.className = 'answer-row';

      const input = document.createElement('input');
      input.type = isMulti ? 'checkbox' : 'radio';
      if (!isMulti) input.name = 'join-answer';
      input.value = String(origIdx);
      input.dataset.joinAnswer = '1';

      const text = document.createElement('span');
      text.textContent = a.text;

      // Pre-fill from saved answer. mcq/tf/audio save Number(origIdx); multi saves an
      // array of indices. Both can legitimately be 0, so don't fall back via `|| ''`.
      const state = live.player.assignment.state;
      const rawAnswers = state?.attempt?.answersByQ || {};
      const answerObj = rawAnswers[String(live.player.assignment.currentIndex)];
      const savedRaw = answerObj?.answer;
      if (savedRaw != null) {
        if (isMulti) {
          const arr = Array.isArray(savedRaw) ? savedRaw : [savedRaw];
          if (arr.some((v) => Number(v) === origIdx || String(v) === a.text)) {
            input.checked = true;
          }
        } else if (Number(savedRaw) === origIdx || String(savedRaw) === a.text) {
          input.checked = true;
        }
      }
      if (live.player.assignment.reviewMode) {
        input.disabled = true;
        row.classList.add('join-answer-locked');
      }

      row.append(text, input);
      joinAnswersEl.appendChild(row);
    });

    // Two-column layout for 4+ answer items
    if (indices.length >= 4) {
      joinAnswersEl.classList.add('two-col');
    }



    appendRiskBetBar();
    appendReactionBar();
    return;
  }

  if (question.type === 'text' || question.type === 'voice_text' || question.type === 'open' || question.type === 'image_open' || question.type === 'speaking' || question.type === 'voice_record' || question.type === 'context_gap' || question.type === 'match_pairs' || question.type === 'error_hunt') {
    if (question.type === 'image_open' && question.imageData) {
      const wrap = document.createElement('div');
      wrap.className = 'pin-preview question-image-preview';
      let bgSrc = question.imageData; if (!bgSrc.startsWith("http") && !bgSrc.startsWith("data:")) { const base = loadBackendUrl() || "https://api.pinplay.win"; bgSrc = `${base}/api/media/${bgSrc}`; } wrap.style.backgroundImage = `url(${bgSrc})`;
      wrap.style.backgroundRepeat = 'no-repeat';
      wrap.style.backgroundPosition = 'center';
      wrap.style.backgroundSize = 'contain';
      wrap.dataset.zoomable = '1';
      wrap.dataset.bgImageSrc = question.imageData; // for lightbox
      joinAnswersEl.appendChild(wrap);
    }

    if (question.type === 'context_gap') {
      const gapCount = Number(question.gapCount || (question.gaps || []).length || 1);
      const count = Math.max(1, Math.min(10, gapCount));
      renderInlineContextGapInputs(joinAnswersEl, question.prompt, count, 'joinGap');

      // Pre-fill from previously-saved answer (array of strings, one per gap).
      const savedAnswers = (() => {
        const raw = live.player.assignment.state?.attempt?.answersByQ || {};
        const obj = raw[String(live.player.assignment.currentIndex)];
        return Array.isArray(obj?.answer) ? obj.answer : null;
      })();
      if (savedAnswers) {
        joinAnswersEl.querySelectorAll('[data-join-gap]').forEach((input) => {
          const i = Number(input.dataset.joinGap);
          if (Number.isFinite(i) && savedAnswers[i] != null) {
            input.value = String(savedAnswers[i]);
            input.readOnly = false;
          }
        });
      }
    } else if (question.type === 'match_pairs') {
      const leftItems = Array.isArray(question.leftItems) ? question.leftItems : [];
      const rightOptions = Array.isArray(question.rightOptions) ? question.rightOptions : [];

      // --- NEW: Pre-fill Match Pairs ---
      const state = live.player.assignment.state;
      const rawAnswers = state?.attempt?.answersByQ || {};
      const answerObj = rawAnswers[String(live.player.assignment.currentIndex)];
      const initialValues = Array.isArray(answerObj?.answer) ? answerObj.answer : null;

      if (question.imageData) {
        const overlay = document.createElement('div');
        overlay.id = 'matchPairsCenterOverlay';
        overlay.className = 'match-pairs-center-overlay'; // Removed host-mode to allow full-screen overlay

        const imgWrap = document.createElement('div');
        imgWrap.className = 'match-pairs-img-wrap';
        const img = document.createElement('img');
        let imgSrc = question.imageData;
        if (!imgSrc.startsWith("http") && !imgSrc.startsWith("data:")) {
          const base = loadBackendUrl() || "https://api.pinplay.win";
          imgSrc = `${base}/api/media/${imgSrc}`;
        }
        img.src = imgSrc;
        img.dataset.zoomable = '1';
        imgWrap.appendChild(img);

        const pairsWrap = document.createElement('div');
        pairsWrap.className = 'match-pairs-content-wrap';
        renderMatchPairsColumns(pairsWrap, leftItems, rightOptions, 'joinPair', initialValues);

        overlay.append(imgWrap, pairsWrap);

        // Insert into the background wrap behind the interactive sticky bar
        const interactiveSection = document.getElementById('joinQuestionInteractive');
        if (joinQuestionWrap && interactiveSection) {
          joinQuestionWrap.insertBefore(overlay, interactiveSection);
        } else {
          joinAnswersEl.appendChild(overlay);
        }
      } else {
        renderMatchPairsColumns(joinAnswersEl, leftItems, rightOptions, 'joinPair', initialValues);
      }
    } else if (question.type === 'error_hunt') {
      const required = Number(question.requiredErrors) || Math.max(1, countErrorHuntRequiredTokens(question.prompt, [question.corrected, ...(question.correctedVariants || [])].filter(Boolean)));
      const promptEl = document.getElementById('joinPrompt');
      if (promptEl) {
        promptEl.innerHTML = '';
        const pref = document.createElement('span');
        pref.className = 'prompt-prefix';
        const numEl = document.createElement('span');
        numEl.className = 'prompt-edit-count';
        numEl.textContent = String(required);
        pref.append('Make ', numEl, ` ${required === 1 ? 'edit' : 'edits'} to fix the sentence: `);
        promptEl.append(pref);
      }

      const originalPrompt = String(question.prompt || '').trim();

      // Single textarea pre-loaded with the sentence for students to edit
      const ta = document.createElement('textarea');
      ta.id = 'joinErrorHuntRewrite';
      ta.className = 'join-answer-input error-hunt-textarea';
      ta.rows = 1;
      ta.maxLength = 300;
      ta.dataset.originalPrompt = originalPrompt;

      // Pre-fill from saved answer or original prompt
      const state = live.player.assignment.state;
      const rawAnswers = state?.attempt?.answersByQ || {};
      const answerObj = rawAnswers[String(live.player.assignment.currentIndex)];
      const savedRewrite = answerObj?.answer?.rewrite;
      ta.value = savedRewrite ? String(savedRewrite) : originalPrompt;

      const isLocked = !!live.player.assignment.reviewMode;
      if (isLocked) {
        ta.disabled = true;
        ta.classList.add('join-answer-locked');
      }

      const wrap = document.createElement('div');
      wrap.className = 'error-hunt-rewrite-wrap';
      wrap.appendChild(ta);

      const statusRow = document.createElement('div');
      statusRow.className = 'error-hunt-status';

      const counter = document.createElement('span');
      counter.className = 'error-hunt-counter';
      statusRow.appendChild(counter);

      const resetBtn = document.createElement('button');
      resetBtn.type = 'button';
      resetBtn.className = 'error-hunt-reset';
      resetBtn.textContent = t('↺ Reset to original');
      if (isLocked) resetBtn.disabled = true;
      statusRow.appendChild(resetBtn);

      const diff = document.createElement('div');
      diff.className = 'error-hunt-diff hidden';

      wrap.append(statusRow, diff);
      joinAnswersEl.appendChild(wrap);

      const updateErrorHuntUI = () => {
        const current = String(ta.value || '');
        const { editedCount, html } = renderErrorHuntDiff(originalPrompt, current);
        const editsLabel = required === 1 ? t('edit') : t('edits');
        counter.innerHTML = t('<strong>{count}</strong> / {required} {label} made', { count: editedCount, required, label: editsLabel });
        counter.classList.toggle('error-hunt-counter-match', editedCount === required && required > 0);
        counter.classList.toggle('error-hunt-counter-over', editedCount > required);

        const isPristine = current.trim() === originalPrompt;
        resetBtn.classList.toggle('hidden', isPristine || isLocked);

        if (isPristine || editedCount === 0) {
          diff.classList.add('hidden');
          diff.innerHTML = '';
        } else {
          diff.classList.remove('hidden');
          diff.innerHTML = html;
        }
      };

      resetBtn.addEventListener('click', () => {
        ta.value = originalPrompt;
        updateErrorHuntUI();
        ta.focus();
      });

      ta.addEventListener('input', updateErrorHuntUI);
      updateErrorHuntUI();

      const autosizeEh = () => {
        ta.style.height = 'auto';
        ta.style.height = ta.scrollHeight + 'px';
      };
      ta.addEventListener('input', autosizeEh);
      requestAnimationFrame(autosizeEh);
    } else if (question.type === 'speaking') {
      // No instruction text as requested
    } else if (question.type === 'voice_record') {
      renderVoiceRecorder(joinAnswersEl, question);
    } else if (question.type === 'voice_text') {
      renderVoiceTextRecognizer(joinAnswersEl, question);
    } else if (question.type === 'image_open') {
      renderImageAnswerInput(joinAnswersEl, question);
    } else {
      const isOpenAnswer = question.type === 'open';
      const input = document.createElement(isOpenAnswer ? 'textarea' : 'input');
      if (!isOpenAnswer) input.type = 'text';
      input.id = 'joinTextAnswer';
      input.className = 'join-answer-input';
      input.maxLength = isOpenAnswer ? 500 : 120;
      input.placeholder = t('Type your answer');
      if (isOpenAnswer) input.rows = 3;

      // --- NEW: Pre-fill answer if available ---
      const state = live.player.assignment.state;
      const rawAnswers = state?.attempt?.answersByQ || {};
      const answerObj = rawAnswers[String(live.player.assignment.currentIndex)];
      if (answerObj?.answer) {
        input.value = String(answerObj.answer);
      }
      if (live.player.assignment.reviewMode) {
        input.disabled = true;
        input.classList.add('join-answer-locked');
      }

      const row = document.createElement('div');
      row.className = 'join-answer-inline-row';
      row.appendChild(input);
      joinAnswersEl.appendChild(row);

      if (isOpenAnswer) {
        const autosize = () => {
          input.style.height = 'auto';
          input.style.height = input.scrollHeight + 'px';
        };
        input.addEventListener('input', autosize);
        requestAnimationFrame(autosize);
      }
    }
    appendRiskBetBar();
    appendReactionBar();
    return;
  }

  if (question.type === 'puzzle') {
    let options = Array.isArray(question.options) ? [...question.options] : [];

    // Saved puzzle answer is the picked-piece order (string[]). Read it before
    // building the DnD so we can replay the picks afterwards.
    const state = live.player.assignment.state;
    const rawAnswers = state?.attempt?.answersByQ || {};
    const answerObj = rawAnswers[String(live.player.assignment.currentIndex)];
    const savedOrder = Array.isArray(answerObj?.answer)
      ? answerObj.answer.map((s) => String(s).trim()).filter(Boolean)
      : [];

    createPuzzleDnd(joinAnswersEl, options, 'joinPuzzlePieces');

    // Replay the saved picks by clicking the matching bank buttons in order.
    // markAnswerDirty fires inside pickPiece, so reset the dirty flag afterwards.
    if (savedOrder.length > 0) {
      const wrap = joinAnswersEl.querySelector('.puzzle-wrap');
      savedOrder.forEach((text) => {
        const btn = wrap?.querySelector(`[data-puzzle-bank-piece="${CSS.escape(text)}"]`);
        if (btn && !btn.disabled) btn.click();
      });
      live.player.assignment.dirtyAnswer = false;
    }

    if (live.player.assignment.reviewMode) {
      joinAnswersEl.querySelectorAll('.puzzle-piece').forEach(p => {
        p.draggable = false;
        p.classList.add('join-answer-locked');
      });
      const reset = joinAnswersEl.querySelector('.puzzle-reset');
      if (reset) reset.remove();
    }

    appendRiskBetBar();
    appendReactionBar();
    return;
  }

  if (question.type === 'spellingbee') {
    renderSpellingBee(joinAnswersEl, question);
    appendRiskBetBar();
    appendReactionBar();
    return;
  }

  if (question.type === 'wordle') {
    renderWordle(joinAnswersEl, question);
    appendRiskBetBar();
    appendReactionBar();
    return;
  }

  if (question.type === 'slider') {
    const wrap = document.createElement('div');
    wrap.className = 'slider-inline-wrap';
    const value = Number(question.min || 0);
    wrap.innerHTML = `
      <input id="joinSlider" type="range" min="${question.min}" max="${question.max}" step="1" value="${value}" />
      <div id="joinSliderValue" class="slider-big-val">${value}${question.unit ? ` ${escapeHtml(question.unit)}` : ''}</div>
    `;
    joinAnswersEl.appendChild(wrap);

    const slider = document.getElementById('joinSlider');
    const out = document.getElementById('joinSliderValue');

    // --- NEW: Pre-fill slider ---
    const state = live.player.assignment.state;
    const rawAnswers = state?.attempt?.answersByQ || {};
    const answerObj = rawAnswers[String(live.player.assignment.currentIndex)];
    if (answerObj?.answer != null && slider) {
      slider.value = answerObj.answer;
      if (out) out.textContent = `${slider.value}${question.unit ? ` ${escapeHtml(question.unit)}` : ''}`; // i18n-ignore
    }
    if (live.player.assignment.reviewMode && slider) {
      slider.disabled = true;
    }

    slider?.addEventListener('input', () => {
      out.textContent = `${slider.value}${question.unit ? ` ${escapeHtml(question.unit)}` : ''}`; // i18n-ignore
    });
    appendRiskBetBar();
    appendReactionBar();
    return;
  }

  if (question.type === 'pin') {
    if (!question.imageData) {
      const p = document.createElement('p');
      p.className = 'small';
      p.textContent = t('No image set for this question.');
      joinAnswersEl.appendChild(p);
      appendRiskBetBar();
      appendReactionBar();
      return;
    }

    const container = document.createElement('div');
    container.style.display = 'flex';
    container.style.flexDirection = 'column';
    container.style.alignItems = 'center';
    container.style.gap = '.4rem';

    const wrap = document.createElement('div');
    wrap.className = 'pin-preview';
    wrap.style.margin = '0 auto';

    const img = document.createElement('img');
    let imgSrc = question.imageData; if (!imgSrc.startsWith("http") && !imgSrc.startsWith("data:")) { const base = loadBackendUrl() || "https://api.pinplay.win"; imgSrc = `${base}/api/media/${imgSrc}`; } img.src = imgSrc;
    img.alt = 'Pin question image';

    const picksLayer = document.createElement('div');
    picksLayer.className = 'pin-picks-layer';

    syncPicksLayerBounds(wrap, picksLayer, img);

    const zonesCount = question.zoneCount || (Array.isArray(question.zones) && question.zones.length ? question.zones.length : 1);
    const pinMode = String(question.pinMode || 'all');
    let required = 1;
    if (pinMode === 'all') required = Math.max(1, Math.min(12, zonesCount));
    else if (pinMode === 'any') required = 1;
    else { const n = parseInt(pinMode, 10); if (n >= 1) required = Math.max(1, Math.min(zonesCount, n)); }

    const countLabel = document.createElement('div');
    countLabel.className = 'pin-count-big';
    countLabel.textContent = `0 / ${required}`;

    wrap.append(img, picksLayer);
    container.append(countLabel, wrap);
    joinAnswersEl.appendChild(container);

    // Pre-fill from saved answer (array of {x, y}). Pin selections were reset to []
    // at the start of the render pass; restore them here so the dots reappear.
    {
      const state2 = live.player.assignment.state;
      const rawAnswers2 = state2?.attempt?.answersByQ || {};
      const answerObj2 = rawAnswers2[String(live.player.assignment.currentIndex)];
      const savedPicks = Array.isArray(answerObj2?.answer)
        ? answerObj2.answer.filter((p) => p && Number.isFinite(Number(p.x)) && Number.isFinite(Number(p.y)))
        : [];
      if (savedPicks.length > 0) {
        live.player.pinSelections = savedPicks.map((p) => ({ x: Number(p.x), y: Number(p.y) }));
        live.player.pinSelection = live.player.pinSelections[0] || null;
      }
    }

    const renderPicks = () => {
      picksLayer.innerHTML = '';
      const picks = live.player.pinSelections || [];
      countLabel.textContent = `${Math.min(picks.length, required)} / ${required}`;
      picks.forEach((p) => {
        const dot = document.createElement('div');
        dot.className = 'pin-dot';
        dot.style.left = `${p.x}%`;
        dot.style.top = `${p.y}%`;
        picksLayer.appendChild(dot);
      });
    };

    attachPinPicker(wrap, (point) => {
      // Ensure pinSelections is an array before using it
      const picks = Array.isArray(live.player.pinSelections) ? [...live.player.pinSelections] : [];
      console.debug('pin click', point, 'existing picks', picks, 'required', required);

      const nearIdx = picks.findIndex((p) => distance2D(p.x, p.y, point.x, point.y) <= 4);
      if (nearIdx >= 0) {
        // Toggle-remove existing nearby pick
        picks.splice(nearIdx, 1);
      } else if (picks.length < required) {
        // Add a new pick if under the required limit
        picks.push(point);
      } else {
        // Reached allowed number of picks; log for diagnostics
        console.info('pin limit reached', { current: picks.length, required });
      }

      live.player.pinSelections = picks;
      live.player.pinSelection = picks[0] || null;
      renderPicks();
      markAnswerDirty();
    });

    renderPicks();
    appendRiskBetBar();
    appendReactionBar();
  }
}

function isAnswerFullscreenLocked() {
  const fsEl = document.fullscreenElement;
  if (!fsEl) return false;
  return fsEl.tagName === 'IFRAME' || fsEl.tagName === 'VIDEO' || !!fsEl.closest?.('#joinAnswers');
}

function appendRiskBetBar() {
  // Show +40% bet button only in live mode (not assignment)
  const betInd = document.getElementById('betIndicator');
  if (betInd) {
    if (live.player.mode === 'assignment') {
      betInd.style.display = 'none';
    } else {
      betInd.style.display = 'inline-flex';
      const btn = betInd.querySelector('.bet-btn');
      if (btn) btn.textContent = '+40%';
    }
  }
  return; // Skip full bet bar

  // Old code preserved for reference:
  /*
  if (!joinAnswersEl) return;

  const wrap = document.createElement('div');
  wrap.className = 'top-space risk-bet-wrap';

  const bg = document.createElement('div');
  bg.className = 'risk-danger-bg';
  bg.textContent = t("Danger");
  wrap.appendChild(bg);

  const controls = document.createElement('div');
  controls.className = 'row gap risk-bet-controls';

  const row = document.createElement('div');
  row.className = 'row gap risk-bet-row';

  const legend = document.createElement('p');
  legend.className = 'small risk-bet-legend';
  legend.innerHTML = '<span>🤔</span><span>😬</span><span>🔥</span>';

  const bets = [
    { value: 1, emoji: '🤔', bonus: '+15%', penalty: '-5%' },
    { value: 2, emoji: '😬', bonus: '+25%', penalty: '-15%' },
    { value: 3, emoji: '🔥', bonus: '+40%', penalty: '-40%' }, // <-- FIXED: Displays -40% accurately now instead of 30%
  ];

  bets.forEach((b) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn risk-bet-btn';
    btn.dataset.bet = String(b.value);
    btn.textContent = b.bonus;
    btn.dataset.bonus = b.bonus;
    btn.dataset.emoji = b.emoji;
    btn.removeAttribute('title');
    btn.setAttribute('aria-label', `${b.bonus} / ${b.penalty}`);
    if (Number(live.player.selectedBet || 0) === b.value) btn.classList.add('active');

    const showEmoji = () => { btn.textContent = b.emoji; btn.classList.add('is-emoji'); };
    const showBonus = () => { btn.textContent = b.bonus; btn.classList.remove('is-emoji'); };
    btn.addEventListener('mouseenter', showEmoji);
    btn.addEventListener('mouseleave', showBonus);
    btn.addEventListener('focus', showEmoji);
    btn.addEventListener('blur', showBonus);

    btn.addEventListener('click', () => {
      live.player.selectedBet = b.value;
      row.querySelectorAll('.risk-bet-btn').forEach((el) => el.classList.remove('active'));
      btn.classList.add('active');
    });
    row.appendChild(btn);
  });

  if (joinSubmitBtn) {
    joinSubmitBtn.classList.remove('top-space');
    joinSubmitBtn.classList.add('risk-submit-btn');
    controls.appendChild(joinSubmitBtn);
  }

  controls.appendChild(row);

  wrap.appendChild(controls);
  joinAnswersEl.appendChild(wrap);
  */
}

function getStudentAnswerTextFromUI() {
  const textInput = joinAnswersEl?.querySelector('input[type="text"], textarea');
  if (textInput && typeof textInput.value === 'string') return String(textInput.value || '').trim();

  const errorHuntChips = joinAnswersEl?.querySelectorAll('[data-error-token]');
  if (errorHuntChips && errorHuntChips.length > 0) {
    return [...errorHuntChips].map(el => el.dataset.tokenText || el.textContent || '').join(' ').trim();
  }

  const selected = [...(joinAnswersEl?.querySelectorAll('[data-puzzle-piece], input:checked + span') || [])]
    .map((el) => String(el.textContent || '').trim())
    .filter(Boolean)
    .join(' ');
  return selected;
}

function escapeHtmlText(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

const CORRECTION_DIFF_PREFIX = '§§DIFF§§';
// Optional teacher comment appended after the diff/correction body. Peeled off
// before the diff parser runs (see splitCorrectionNote), so the diff color
// coding is never affected — and old corrections without the marker render
// exactly as before.
const CORRECTION_NOTE_PREFIX = '§§NOTE§§';

function splitCorrectionNote(stored) {
  const s = String(stored || '');
  const i = s.indexOf(CORRECTION_NOTE_PREFIX);
  if (i === -1) return { body: s, note: '' };
  return { body: s.slice(0, i), note: s.slice(i + CORRECTION_NOTE_PREFIX.length) };
}

function renderStructuredCorrectionDiff(text) {
  const safe = escapeHtmlText(text);
  return safe
    .replace(/\[-([\s\S]+?)-\]\s*\{\+([\s\S]+?)\+\}/g, (_, a, b) =>
      `<span class="diff-del">${a}</span> <span class="diff-arrow">&rarr;</span> <span class="diff-ins">${b}</span>`)
    .replace(/\[-([\s\S]+?)-\]/g, (_, a) => `<span class="diff-del">${a}</span>`)
    .replace(/\{\+([\s\S]+?)\+\}/g, (_, b) => `<span class="diff-ins">${b}</span>`);
}

// Teacher's guidance comment, rendered as a distinct block below the diff.
// Inline styles so it matches regardless of which stylesheet is loaded.
function renderCorrectionNoteHtml(note) {
  const n = String(note || '').trim();
  if (!n) return '';
  const safe = escapeHtmlText(n).replace(/\n/g, '<br>');
  return `<span class="correction-note" style="display:block;margin-top:6px;padding-top:6px;border-top:1px dashed rgba(120,120,120,0.35);font-style:italic;opacity:0.92;">💬 ${safe}</span>`;
}

function buildCorrectionDiffHtml(correction, original) {
  const { body, note } = splitCorrectionNote(correction);
  const corr = String(body || '');
  let html;
  if (corr.startsWith(CORRECTION_DIFF_PREFIX)) {
    html = renderStructuredCorrectionDiff(corr.slice(CORRECTION_DIFF_PREFIX.length));
  } else {
    const origWords = new Set(String(original || '').toLowerCase().match(/[\p{L}\p{N}']+/gu) || []);
    const tokens = corr.match(/\s+|[^\s]+/g) || [];
    html = tokens.map((tok) => {
      const safe = escapeHtmlText(tok);
      const core = (tok.match(/[\p{L}\p{N}']+/u) || [null])[0];
      const word = core ? String(core).toLowerCase() : null;
      if (!word || origWords.has(word)) return safe;
      return `<span class="join-correction-diff">${safe}</span>`;
    }).join('');
  }
  return html + renderCorrectionNoteHtml(note);
}

// 🤖 What the AI check tells the student about an answer, or null. Used by the
// one-question screen and the listening sheet. `grade`: the answer's grade, the
// AI's own while the teacher has not changed it.
function aiNoteBox(note, grade = null, possiblePts = 0) {
  const aiScored = !!note.feedback && grade?.by === 'ai';
  const lines = [];
  if (note.feedback) {
    const task = { done: t('✅ Task done'), partly: t('⚠️ Part of the task is missing'), not_done: t('❌ This does not answer the task') }[note.task];
    if (task) lines.push({ text: task, strong: true });
    lines.push({ text: String(note.feedback) });
    if (!aiScored && !grade?.graded) lines.push({ text: t('Your teacher still grades this answer.'), muted: true });
  } else if (!note.ok && note.why) {
    // An answer the AI accepted is graded right like any other: no note.
    // A refused one gets its reason.
    lines.push({ text: String(note.why) });
  }
  if (!lines.length) return null;
  const box = document.createElement('div');
  box.className = 'student-answer-reveal ai-note-reveal';
  box.setAttribute('role', 'status');
  if (aiScored && possiblePts > 0) {
    const title = document.createElement('div');
    title.className = 'student-answer-reveal-title';
    const earnedPts = Number(grade.pointsAwarded || 0);
    title.appendChild(gradePointsBadge(earnedPts, possiblePts, earnedPts * 2 >= possiblePts));
    box.appendChild(title);
  }
  const content = document.createElement('div');
  content.className = 'student-answer-reveal-content';
  lines.forEach((line) => {
    const el = document.createElement('div');
    el.textContent = line.text;
    if (line.strong) el.style.fontWeight = '700';
    if (line.muted) el.className = 'small muted';
    content.appendChild(el);
  });
  box.appendChild(content);
  return box;
}

function gradePointsBadge(earnedPts, possiblePts, positive = earnedPts > 0) {
  const scoreBadge = document.createElement('span');
  scoreBadge.style.background = positive ? '#3fb950' : '#dc2626';
  scoreBadge.style.color = 'white';
  scoreBadge.style.borderRadius = '999px';
  scoreBadge.style.padding = '2px 10px';
  scoreBadge.style.fontSize = '0.78rem';
  scoreBadge.style.fontWeight = '700';
  scoreBadge.style.letterSpacing = '0.02em';
  scoreBadge.textContent = possiblePts > 0
    ? `${earnedPts} / ${possiblePts} pts`
    : `${earnedPts} pts`;
  return scoreBadge;
}

// The teacher's feedback under an answer: red-tinted, the points as a badge,
// the correction and the voice comment. Used by the one-question screen and
// the listening sheet.
function teacherFeedbackBox(grade, possiblePts, studentText) {
  const corr = String(grade?.correction || '').trim();
  const audioKey = String(grade?.correctionAudioKey || '').trim();
  const p = document.createElement('div');

  // Reuse the modern block, but color it for a teacher correction (red)
  p.className = 'student-answer-reveal';
  p.style.background = '#fef2f2';
  p.style.borderColor = '#fca5a5';
  p.style.boxShadow = '0 4px 12px rgba(220, 38, 38, 0.06)';

  const title = document.createElement('div');
  title.className = 'student-answer-reveal-title';
  title.style.color = '#dc2626';
  title.style.display = 'flex';
  title.style.alignItems = 'center';
  title.style.justifyContent = 'space-between';
  title.style.gap = '0.5rem';

  const titleText = document.createElement('span');
  titleText.textContent = t('Teacher Feedback');
  title.appendChild(titleText);

  const earnedPts = Number(grade?.pointsAwarded || 0);
  if (Number.isFinite(earnedPts) && (possiblePts > 0 || earnedPts !== 0)) {
    title.appendChild(gradePointsBadge(earnedPts, possiblePts));
  }
  p.appendChild(title);

  if (corr || audioKey) {
    const content = document.createElement('div');
    content.className = 'student-answer-reveal-content';
    content.style.color = '#7f1d1d';
    if (corr) {
      content.innerHTML = `${buildCorrectionDiffHtml(corr, studentText)}`;
    } else {
      content.textContent = t('(Voice comment only)');
    }
    p.appendChild(content);
  }

  // Audio feedback
  if (audioKey) {
    const audioWrap = document.createElement('div');
    audioWrap.style.marginTop = '0.75rem';
    audioWrap.style.display = 'flex';
    audioWrap.style.alignItems = 'center';
    audioWrap.style.gap = '0.5rem';

    const audioBtn = document.createElement('button');
    audioBtn.className = 'btn';
    audioBtn.type = 'button';
    audioBtn.style.padding = '0.4rem 0.8rem';
    audioBtn.style.fontSize = '0.9rem';
    audioBtn.innerHTML = t('🔊 Play Voice Comment');

    const audioEl = new Audio();
    const base = loadBackendUrl() || 'https://api.pinplay.win';
    audioEl.src = `${base}/api/media/${audioKey}`;

    audioBtn.onclick = () => {
      if (audioEl.paused) {
        audioEl.play().catch(err => console.warn('Audio playback failed:', err));
        audioBtn.innerHTML = t('⏸️ Pause');
      } else {
        audioEl.pause();
        audioBtn.innerHTML = t('🔊 Play Voice Comment');
      }
    };

    audioEl.onended = () => {
      audioBtn.innerHTML = t('🔊 Play Voice Comment');
    };

    audioWrap.appendChild(audioBtn);
    p.appendChild(audioWrap);
  }
  return p;
}

function appendReactionBar() {
  // Disabled - reactions are now in the submission row
  return;

  /*
  const host = joinAnswersEl;
  if (!host) return;

  const old = host.querySelector('#joinReactionBar');
  if (old) old.remove();

  const wrap = document.createElement('div');
  wrap.id = 'joinReactionBar';
  wrap.className = 'join-reaction-row';

  const row = document.createElement('div');
  row.className = 'row gap';

  REACTION_EMOJIS.forEach((emoji) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn';
    btn.textContent = emoji;
    btn.style.padding = '.3rem .5rem';
    btn.addEventListener('click', () => sendReaction(emoji));
    row.appendChild(btn);
  });

  wrap.appendChild(row);

  host.appendChild(wrap);
  */
}

// Throttle student taps so a single kid spam-tapping can't flood the room DO
// with writes (each accepted reaction costs a storage write server-side).
const REACTION_COOLDOWN_MS = 600;
let lastReactionAt = 0;
async function sendReaction(emoji) {
  const now = Date.now();
  if (now - lastReactionAt < REACTION_COOLDOWN_MS) return;
  if (live.player.lastLiveState?.reactionsPaused) return;
  lastReactionAt = now;
  // Over the live connection when there is one: nearly free (see LIVE_SOCKETS_PLAN.md).
  if (live.player.liveSocket?.send({ t: 'react', emoji })) return;
  try {
    if (!live.player.pin || !live.player.id || !live.player.token) return;
    await api('/api/react', {
      method: 'POST',
      headers: { 'X-Player-Token': live.player.token },
      body: {
        pin: live.player.pin,
        playerId: live.player.id,
        emoji,
      },
    });
  } catch {
    // ignore reaction failures silently
  }
}

async function submitLiveAnswer(opts = {}) {
  // Never submit the hidden single-question UI behind a listening sheet.
  if (listeningSheet.el) return;
  // Arena rounds grade over their own socket (arena.js).
  if (window.PinArena && window.PinArena.active) {
    window.PinArena.submit();
    return;
  }
  try {
    // Retake mode short-circuit: all grading is client-side, no server roundtrip.
    if (live.player.assignment?.retake?.active) {
      await handleRetakeSubmit();
      return;
    }

    if (joinSubmitBtn && (joinSubmitBtn.dataset.mode === 'continue' || joinSubmitBtn.dataset.mode === 'finish')) {
      if (live.player.assignment.pendingComplete) {
        live.player.assignment.pendingComplete = false;
        const mapped = mapAssignmentStateToPlayerState();
        if (mapped) renderPlayerState(mapped);
        return;
      }
      moveAssignmentIndex(1);
      return;
    }

    let answer = readJoinAnswer();
    // Giving up mid-round via "Show answer?" (allowEmpty): a half-finished game
    // round still submits its partial result — the student keeps the credit for
    // the words/guesses they already got instead of saving a blank.
    if ((answer === null || answer === '') && opts.allowEmpty) {
      const qType = live.player.currentQuestion?.type;
      if (qType === 'spellingbee' && _spellingBeeController) answer = _spellingBeeController.getResult();
      else if (qType === 'wordle' && _wordleController) answer = _wordleController.getResult();
    }
    if (answer === null || answer === '') {
      const isAssignment = live.player.mode === 'assignment';
      const isInstant = String(live.player.assignment?.state?.attempt?.assignment?.feedbackMode || '') === 'instant';
      const isPoll = !!live.player.currentQuestion?.isPoll;
      if (isAssignment && !isPoll && !opts.allowEmpty) {
        // Instant → "Show answer?" (saves empty + reveals).
        // Deferred/exam → "Leave blank?" (advance only, finalize confirms blanks).
        // Adaptive has no "come back later": skipping saves an empty (wrong) answer.
        const adaptive = isAdaptiveAssignmentOpen();
        showSkipAnswerModal({ leaveBlank: !isInstant && !adaptive, skip: !isInstant && adaptive });
        return;
      }
      if (!opts.allowEmpty) throw new Error('Choose/type an answer first.');
    }

    if (live.player.mode === 'assignment') {
      const code = String(live.player.assignment.code || '').trim();
      const attemptId = String(live.player.assignment.attemptId || '').trim();
      if (!code || !attemptId) throw new Error('Start assignment first.');

      const qIndex = Number(live.player.assignment.currentIndex || 0);
      // If this question was already answered before this save, treat the call as an
      // edit (deferred-feedback mode) and stay put rather than auto-advancing.
      const wasAlreadyAnswered = Array.isArray(live.player.assignment.state?.attempt?.answeredQIndexes)
        && live.player.assignment.state.attempt.answeredQIndexes.map(Number).includes(qIndex);

      // Saving closes (instant) or advances past (deferred) the question — cut
      // any still-playing prompt audio now, and invalidate the in-flight media
      // sequence so its trailing playAssignmentSfx('answering') can't start the
      // ambient loop over the reveal once the audio would have ended.
      cancelPendingAssignmentQuestionAutoplay();
      stopAssignmentQuestionAudioPlayback();
      lastAssignmentAudioKey = '';
      // Instant mode reveals in place — hold ambient-resume callbacks (e.g.
      // an interrupted replay's) until the next question renders.
      if (String(live.player.assignment.state?.attempt?.assignment?.feedbackMode || '') === 'instant') {
        live.player.assignment.suppressAmbientResume = true;
      }

      // 🤖 AI check can take a moment on a wrong typed answer or an open one.
      const aiTimer = !live.player.game && live.player.assignment.state?.attempt?.assignment?.aiCheck
        && ['text', 'context_gap', 'error_hunt', 'open'].includes(live.player.currentQuestion?.type)
        ? setTimeout(() => setJoinStatusHud(t('Checking your answer…'), 'ok'), 700) : null;
      const data = await api('/api/assignment/answer', {
        method: 'POST',
        body: {
          code,
          attemptId,
          qIndex,
          answer,
          bet: Number(live.player.selectedBet || 0), // <--- FIX: Sends bet to server
        },
      }).finally(() => clearTimeout(aiTimer));

      const mode = data?.attempt?.assignment?.feedbackMode || 'none';
      const viewedSlide = live.player.currentQuestion?.type === 'slide';
      if ((mode !== 'instant' || viewedSlide) && !wasAlreadyAnswered) {
        live.player.assignment.forceAutoAdvance = true;
      }
      // Save succeeded → clear dirty so the button rebuilds as Continue (deferred mode)
      // or whatever the post-save state dictates.
      live.player.assignment.dirtyAnswer = false;

      // Check if this save just completed the quiz. In instant mode, always pause on
      // the last question's feedback before End-of-quiz. In deferred modes, only pause
      // on the *first* completion (so re-saving an answer post-completion doesn't trap
      // the student back on this question).
      const totalQs = Number(data?.attempt?.assignment?.totalQuestions || data?.attempt?.assignment?.quiz?.questions?.length || 0);
      const answeredQs = Array.isArray(data?.attempt?.answeredQIndexes) ? data.attempt.answeredQIndexes.length : 0;
      const justCompleted = totalQs > 0 && answeredQs >= totalQs;
      if (justCompleted && (mode === 'instant' || !wasAlreadyAnswered)) {
        live.player.assignment.pendingComplete = true;
        live.player.assignment.forceAutoAdvance = false;
      }

      setJoinStatusHud(t('Answer saved ✅'), 'ok');
      await loadAssignmentState();
      renderInstantFeedbackFromState();

      // Instant feedback: fire the verdict effect once, at grading time.
      // Teacher-graded types (open/speaking/voice) have no auto verdict and
      // stay pending, so they get no effect. Partial credit counts as wrong
      // here — the HUD's ⚠️ line carries the nuance.
      if (mode === 'instant' && !wasAlreadyAnswered) {
        const autoList = live.player.assignment.state?.attempt?.answersWithCorrectness;
        const auto = Array.isArray(autoList)
          ? autoList.find((a) => Number(a.qIndex) === qIndex)
          : null;
        if (auto) playVerdictFx(auto.correct === true);
      }
      // Re-render replaces the focused input, so focus falls back to <body> and the next
      // Enter never reaches joinAnswersEl's keydown handler. Move focus to the submit
      // button so Enter advances to the next question (matches the <kbd>↵</kbd> hint).
      if (joinSubmitBtn && !joinSubmitBtn.disabled && !joinSubmitBtn.classList.contains('hidden')) {
        joinSubmitBtn.focus({ preventScroll: true });
      }
      return;
    }

    if (!live.player.pin || !live.player.id || !live.player.token) throw new Error('Join first.');

    const data = await api('/api/answer', {
      method: 'POST',
      headers: { 'X-Player-Token': live.player.token },
      body: {
        pin: live.player.pin,
        playerId: live.player.id,
        answer,
        bet: Number(live.player.selectedBet || 0), // <--- FIX: Sends bet to server
        // The question this answer is for: if the teacher has moved on, the
        // server rejects it instead of recording it on the new question.
        qIndex: live.player.lastLiveState?.currentIndex,
        questionStartedAt: live.player.lastLiveState?.questionStartedAt || undefined,
      },
    });

    // Newer than any push already on its way: those are ignored.
    if (Number(data.rev || 0) > Number(live.player.shownRev || 0)) live.player.shownRev = Number(data.rev);
    live.player.submittedForIndex = data.currentIndex;
    if (joinSubmitBtn) joinSubmitBtn.disabled = true;

    // Store answer info for leaderboard feedback
    const question = live.player.currentQuestion;
    const correctIdx = (question?.answers || []).findIndex(a => a.correct);
    live.player.correctAnswerText = correctIdx >= 0 ? (question?.answers?.[correctIdx]?.text || '') : '';
    const answerIdx = Number(answer);
    live.player.lastAnswerText = (question?.answers?.[answerIdx]?.text || '');
    live.player.lastAnswerCorrect = !!data.correct;

    if (joinScoreEl) joinScoreEl.textContent = t('Score: {n}', { n: data.score });

    // --- Live mode: defer the reveal to the teacher ---
    // Students never see correctness on submit, regardless of question type or
    // grading (instant/end/etc. don't apply in live mode). The teacher's reveal
    // on the projector closes the question, and the polling renderPlayerState
    // path (questionClosed + revealedResult, ~line 3422) then drives the full
    // reveal — verdict HUD, choice highlighting, and correct-answer box. Here we
    // only lock the answer surface and show a waiting message; we deliberately do
    // NOT set liveRevealApplied, so nothing reveals before the teacher acts.
    if (joinAnswersEl) {
      joinAnswersEl.querySelectorAll('input, select, button, textarea').forEach((el) => {
        el.disabled = true;
      });
      joinAnswersEl.style.pointerEvents = 'none';
    }
    setJoinStatusHud(t('Answer submitted. Waiting for reveal…'), 'ok');
  } catch (err) {
    // The save didn't land — the student is still on an open question, so
    // release the reveal hold set on the way in (audio stays stopped; they
    // can replay it, and ambient resume paths work again).
    if (live.player?.assignment) live.player.assignment.suppressAmbientResume = false;
    const msg = String(err?.message || t('Could not submit answer.'));
    if (err?.code === 'question_ended') {
      // This screen was behind: fetch where the game really is.
      if (joinSubmitBtn) joinSubmitBtn.disabled = true;
      setJoinStatusHud(t('That question has ended.'), 'bad');
      pollPlayerState();
      return;
    }
    if (msg.includes('Question is closed') || msg.includes('Question is not active')) {
      if (joinSubmitBtn) joinSubmitBtn.disabled = true;
      setJoinStatusHud(t('Question is closed. Waiting for next one…'), 'ok');
      return;
    }
    setJoinStatusHud(msg, 'bad');
  }
}

function readJoinAnswer() {
  const q = live.player.currentQuestion;
  if (!q || !joinAnswersEl) return null;

  if (q.type === 'slide') return '__viewed__';

  if (['mcq', 'tf'].includes(q.type)) {
    const checked = joinAnswersEl.querySelector('input[name="join-answer"]:checked');
    return checked ? Number(checked.value) : null;
  }

  if (q.type === 'multi') {
    const selected = [...joinAnswersEl.querySelectorAll('input[data-join-answer]:checked')].map((el) => Number(el.value));
    return selected.length ? selected : null;
  }

  if (q.type === 'text' || q.type === 'voice_text' || q.type === 'open') {
    const text = document.getElementById('joinTextAnswer');
    return text ? text.value : '';
  }

  if (q.type === 'speaking') {
    return '__spoken__';
  }

  if (q.type === 'voice_record') {
    if (!_voiceRecordUpload || _voiceRecordUpload.uploading || _voiceRecordUpload.error) return null;
    return {
      audioUrl: _voiceRecordUpload.url,
      durationMs: _voiceRecordUpload.durationMs,
      mimeType: _voiceRecordUpload.mimeType,
      transcript: String(_voiceRecordUpload.transcript || ''),
    };
  }

  if (q.type === 'image_open') {
    if (!_imageAnswerUpload || _imageAnswerUpload.uploading || _imageAnswerUpload.error || !_imageAnswerUpload.url) return null;
    return {
      imageUrl: _imageAnswerUpload.url,
      mimeType: _imageAnswerUpload.mimeType || '',
    };
  }

  if (q.type === 'context_gap') {
    const fields = [...joinAnswersEl.querySelectorAll('[data-join-gap]')];
    const values = fields.map((el) => String(el.value || '').trim());
    return values.every(Boolean) ? values : null;
  }

  if (q.type === 'match_pairs') {
    const fields = [...document.querySelectorAll('[data-join-pair]')]; // Scope broadened to catch elements in the overlay
    const values = fields.map((el) => String(el.value || '').trim());
    return values.every(Boolean) ? values : null;
  }

  if (q.type === 'error_hunt') {
    const ta = document.getElementById('joinErrorHuntRewrite');
    const rewrite = String(ta?.value || '').trim();
    if (!rewrite) return null;
    const originalPrompt = String(ta?.dataset.originalPrompt || q.prompt || '').trim();
    const required = Number(q.requiredErrors) || countErrorHuntRequiredTokens(q.prompt, [q.corrected, ...(q.correctedVariants || [])].filter(Boolean));
    // Compute selectedTokens by diffing original prompt tokens vs student's rewrite tokens
    const origTokens = tokenizeWords(originalPrompt);
    const rewriteTokens = tokenizeWords(rewrite);
    const selected = [];
    const maxLen = Math.max(origTokens.length, rewriteTokens.length);
    for (let i = 0; i < maxLen; i++) {
      if ((origTokens[i] || '') !== (rewriteTokens[i] || '')) {
        if (i < origTokens.length) selected.push(i);
        else selected.push(origTokens.length - 1);
      }
    }
    if (required === 0) {
      const normalizedPrompt = normalizeTextAnswer(originalPrompt);
      const normalizedRewrite = normalizeTextAnswer(rewrite);
      return normalizedRewrite === normalizedPrompt ? { rewrite, selectedTokens: [] } : null;
    }
    if (selected.length === 0) return null;
    return { rewrite, selectedTokens: selected };
  }

  if (q.type === 'puzzle') {
    const pieces = [...joinAnswersEl.querySelectorAll('[data-puzzle-piece]')]
      .map((el) => String(el.dataset.puzzlePiece || '').trim())
      .filter(Boolean);
    const expected = Number(q.length || (q.options || []).length || 0);
    return pieces.length === expected ? pieces : null;
  }

  if (q.type === 'slider') {
    const slider = document.getElementById('joinSlider');
    return slider ? Number(slider.value) : null;
  }

  if (q.type === 'pin') {
    const picks = Array.isArray(live.player.pinSelections) ? live.player.pinSelections : [];
    return picks.length ? picks : null;
  }

  if (q.type === 'spellingbee') {
    // null until the ROUND is complete, so a mid-round Save doesn't silently grade
    // a half-finished round as wrong — it routes to the "Show answer?" flow instead
    // (which pulls the partial result via readGameRoundPartial, keeping any credit
    // already earned).
    return (_spellingBeeController && _spellingBeeController.isComplete && _spellingBeeController.isComplete())
      ? _spellingBeeController.getResult() : null;
  }

  if (q.type === 'wordle') {
    // Same contract as spellingbee: only a finished round reads as an answer.
    return (_wordleController && _wordleController.isComplete && _wordleController.isComplete())
      ? _wordleController.getResult() : null;
  }

  return null;
}

function startPlayerPolling() {
  stopPlayerPolling();
  live.player.liveActive = true;
  live.player.shownRev = 0;
  live.player.pollTimer = setInterval(pollPlayerState, 2000);
}

function stopPlayerPolling() {
  if (live.player.pollTimer) clearInterval(live.player.pollTimer);
  live.player.pollTimer = null;
  live.player.liveActive = false;
  live.player.pollPaused = false;
  stopLivePlayerSocket();
  if (live.player.assignment.pollingTimer) clearInterval(live.player.assignment.pollingTimer);
  live.player.assignment.pollingTimer = null;
  stopJoinTimer();
}

function startJoinTimer(state) {
  if (!joinTimerEl) return;

  const setJoinTimerBar = (remainingSec, limitSec, active = true) => {
    if (!joinTimerBarFill) return;
    const limit = Math.max(1, Number(limitSec || 1));
    const remaining = Math.max(0, Number(remainingSec || 0));
    const pct = Math.max(0, Math.min(100, (remaining / limit) * 100));
    joinTimerBarFill.style.width = `${pct}%`;
    joinTimerBarFill.parentElement?.classList.toggle('active', !!active && pct > 0);
  };

  const startedAt = Number(state?.questionStartedAt || live.player.timerStartedAt || Date.now());
  const rawLimitSec = Number(state?.question?.timeLimit);
  const hasTimeLimit = Number.isFinite(rawLimitSec) ? rawLimitSec > 0 : true;
  const limitSec = hasTimeLimit ? Math.max(1, rawLimitSec || 20) : null;

  if (!hasTimeLimit) {
    stopJoinTimer();
    live.player.timerStartedAt = startedAt;
    live.player.timerLimitSec = 0;
    live.player.timerDeadlineAt = null;
    joinTimerEl.textContent = t('Time: No limit');
    setJoinTimerBar(0, 1, false);
    return;
  }

  const capMs = limitSec * 1000;
  const deadlineFromState = Number(state?.questionDeadlineAt || 0);
  const deadlineAt = Number.isFinite(deadlineFromState) && deadlineFromState > 0
    ? deadlineFromState
    : (startedAt + capMs);

  if (
    live.player.timerStartedAt === startedAt
    && live.player.timerLimitSec === limitSec
    && live.player.timerDeadlineAt === deadlineAt
    && live.player.timerTicker
  ) {
    return;
  }

  const serverNow = Number(state?.serverNow || 0);
  const initialRemainingMs = Number.isFinite(serverNow) && serverNow > 0
    ? Math.max(0, deadlineAt - serverNow)
    : Math.max(0, deadlineAt - Date.now());

  stopJoinTimer();

  live.player.timerStartedAt = startedAt;
  live.player.timerLimitSec = limitSec;
  live.player.timerDeadlineAt = deadlineAt;
  live.player.timerAnchorAt = Date.now();
  live.player.timerInitialRemainingMs = initialRemainingMs;

  const paint = () => {
    const elapsedMs = Math.max(0, Date.now() - Number(live.player.timerAnchorAt || Date.now()));
    const remainingMsRaw = Math.max(0, Number(live.player.timerInitialRemainingMs || 0) - elapsedMs);
    const remainingMs = Math.min(capMs, remainingMsRaw);
    const sec = Math.ceil(remainingMs / 1000);
    joinTimerEl.textContent = t('Time: {sec}s', { sec });
    setJoinTimerBar(remainingMs / 1000, limitSec, true);
  };

  paint();
  live.player.timerTicker = setInterval(paint, 250);
}

function stopJoinTimer() {
  if (live.player.timerTicker) clearInterval(live.player.timerTicker);
  live.player.timerTicker = null;
  live.player.timerDeadlineAt = null;
  live.player.timerAnchorAt = null;
  live.player.timerInitialRemainingMs = null;
  if (joinTimerBarFill) {
    joinTimerBarFill.style.width = '0%';
    joinTimerBarFill.parentElement?.classList.remove('active');
  }
}

function renderLeaderboardInJoin(leaderboard, lastQuestionState) {
  if (!joinQuestionWrap || !joinPromptEl || !joinAnswersEl) return;

  joinQuestionWrap.classList.remove('hidden');
  document.body.classList.add('question-active');
  joinPromptEl.textContent = t('Final leaderboard');
  joinAnswersEl.innerHTML = '';
  if (joinSubmitBtn) joinSubmitBtn.classList.add('hidden');

  if (leaderboard?.length) {
    const ul = document.createElement('ul');
    ul.className = 'list';

    leaderboard.forEach((p, i) => {
      const li = document.createElement('li');
      li.textContent = t("{p1}. {p2} - {p3} pts", { p1: i + 1, p2: p.name, p3: p.score });
      ul.appendChild(li);
    });

    joinAnswersEl.appendChild(ul);
  }

  const hint = document.createElement('p');
  hint.className = 'small';
  hint.textContent = t('React to the final result 👇');
  joinAnswersEl.appendChild(hint);
  appendReactionBar();
}

function renderMatchPairsColumns(container, leftItems, rightOptions, datasetKey, initialValues = null) {
  const wrap = document.createElement('div');
  wrap.className = 'match-pairs-wrap match-pairs-wrap-interactive';

  const svgNs = 'http://www.w3.org/2000/svg';
  const lineLayer = document.createElementNS(svgNs, 'svg');
  lineLayer.classList.add('match-pairs-lines');

  const leftCol = document.createElement('div');
  leftCol.className = 'match-pairs-col match-pairs-col-left';
  const rightCol = document.createElement('div');
  rightCol.className = 'match-pairs-col match-pairs-col-right';

  const rightButtonsByValue = new Map();

  let selectedLeft = -1;
  let selectedRight = '';
  const rows = [];

  const clearDropTargets = () => {
    leftCol.querySelectorAll('.match-drop-target').forEach((el) => el.classList.remove('match-drop-target'));
  };

  const assignPair = (leftIdx, rightValue) => {
    const value = String(rightValue || '').trim();
    if (leftIdx < 0 || !value) return;
    rows.forEach((r) => {
      if (String(r.hidden.value || '') === value) r.hidden.value = '';
    });
    rows[leftIdx].hidden.value = value;
    selectedLeft = -1;
    selectedRight = '';
    refreshUi();
    markAnswerDirty();
  };

  // Tapping the two ends of a link again cuts it: the touch-screen way to
  // undo a pair (right-click still works with a mouse).
  const unpair = (leftIdx) => {
    rows[leftIdx].hidden.value = '';
    selectedLeft = -1;
    selectedRight = '';
    refreshUi();
    markAnswerDirty();
  };

  const drawConnections = () => {
    lineLayer.innerHTML = '';
    const wrapRect = wrap.getBoundingClientRect();
    if (!wrapRect.width || !wrapRect.height) return;

    lineLayer.setAttribute('viewBox', `0 0 ${wrapRect.width} ${wrapRect.height}`);
    lineLayer.setAttribute('width', String(wrapRect.width));
    lineLayer.setAttribute('height', String(wrapRect.height));

    rows.forEach((row, idx) => {
      const value = String(row.hidden.value || '').trim();
      if (!value) return;
      const target = rightButtonsByValue.get(value);
      if (!target) return;

      const leftRect = row.container.getBoundingClientRect();
      const rightRect = target.getBoundingClientRect();

      const x1 = leftRect.right - wrapRect.left;
      const y1 = leftRect.top + (leftRect.height / 2) - wrapRect.top;
      const x2 = rightRect.left - wrapRect.left;
      const y2 = rightRect.top + (rightRect.height / 2) - wrapRect.top;

      // Each link keeps its own colour, also once marked, so crossing lines
      // stay apart; the green/red verdict is on the left item.
      const colorList = ['#FF3B30', '#FF9500', '#FFCC00', '#4CD964', '#5AC8FA', '#007AFF', '#5856D6', '#FF2D55'];
      const lineColor = colorList[idx % colorList.length];

      const line = document.createElementNS(svgNs, 'line');
      line.setAttribute('x1', String(Math.max(0, x1)));
      line.setAttribute('y1', String(Math.max(0, y1)));
      line.setAttribute('x2', String(Math.max(0, x2)));
      line.setAttribute('y2', String(Math.max(0, y2)));
      line.setAttribute('stroke', lineColor);
      line.classList.add('match-connection-line');
      lineLayer.appendChild(line);
    });
  };

  // "paired" (has a link) and "active" (picked, waiting for its partner) are
  // separate looks, so a student can always see which item is picked.
  const refreshUi = () => {
    rows.forEach((row, idx) => {
      row.container.classList.toggle('active', idx === selectedLeft);
      const val = String(row.hidden.value || '').trim();
      row.container.classList.toggle('filled', !!val);
    });

    const used = new Set(rows.map((r) => String(r.hidden.value || '').trim()).filter(Boolean));
    rightCol.querySelectorAll('[data-match-right]').forEach((btn) => {
      const value = String(btn.dataset.matchRight || '');
      btn.classList.toggle('paired', used.has(value));
      btn.classList.toggle('active', value === selectedRight);
      btn.disabled = false;
    });

    requestAnimationFrame(drawConnections);
  };

  leftItems.forEach((left, i) => {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'match-pair-left';

    const hidden = document.createElement('input');
    hidden.type = 'hidden';
    hidden.dataset[datasetKey] = String(i);

    const item = document.createElement('div');
    item.className = 'match-pairs-item match-pairs-item-left';
    item.textContent = String(left || '').trim();
    item.dataset.index = String(i);

    // Support pre-filling
    if (Array.isArray(initialValues) && initialValues[i]) {
      hidden.value = String(initialValues[i]);
    }

    // The whole button takes the tap, not just the text inside it.
    if (!live.player.assignment.reviewMode) {
      row.addEventListener('click', () => {
        if (selectedRight) {
          if (String(hidden.value || '') === selectedRight) unpair(i);
          else assignPair(i, selectedRight);
          return;
        }
        selectedLeft = selectedLeft === i ? -1 : i;
        refreshUi();
      });
    } else {
      item.classList.add('join-answer-locked');
    }

    row.append(item, hidden);
    row.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (live.player.assignment.reviewMode) return;
      hidden.value = '';
      refreshUi();
      markAnswerDirty();
    });

    row.addEventListener('dragover', (e) => {
      if (live.player.assignment.reviewMode) return;
      const value = e.dataTransfer?.getData('text/match-right');
      if (!value) return;
      e.preventDefault();
      clearDropTargets();
      row.classList.add('match-drop-target');
    });

    row.addEventListener('dragleave', () => {
      row.classList.remove('match-drop-target');
    });

    row.addEventListener('drop', (e) => {
      if (live.player.assignment.reviewMode) return;
      const value = e.dataTransfer?.getData('text/match-right');
      if (!value) return;
      e.preventDefault();
      clearDropTargets();
      assignPair(i, value);
    });

    rows.push({ container: row, hidden });
    leftCol.appendChild(row);
  });

  rightOptions.forEach((opt) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'match-pairs-item match-pairs-item-right';
    btn.textContent = String(opt || '').trim();
    btn.dataset.matchRight = String(opt || '').trim();
    btn.draggable = !live.player.assignment.reviewMode;

    if (!live.player.assignment.reviewMode) {
      btn.addEventListener('click', () => {
        const value = btn.dataset.matchRight || '';
        if (selectedLeft >= 0) {
          if (String(rows[selectedLeft].hidden.value || '') === value) unpair(selectedLeft);
          else assignPair(selectedLeft, value);
          return;
        }
        selectedRight = selectedRight === value ? '' : value;
        refreshUi();
      });

      btn.addEventListener('dragstart', (e) => {
        if (!e.dataTransfer) return;
        e.dataTransfer.setData('text/match-right', btn.dataset.matchRight || '');
        e.dataTransfer.effectAllowed = 'move';
      });
    } else {
      btn.disabled = true;
      btn.classList.add('join-answer-locked');
    }

    rightButtonsByValue.set(String(opt || ''), btn);
    rightCol.appendChild(btn);
  });

  wrap.append(leftCol, rightCol, lineLayer);
  container.appendChild(wrap);
  window.addEventListener('resize', drawConnections);
  refreshUi();
}

function createPuzzleDnd(container, options, listId = 'puzzlePieces') {
  const wrap = document.createElement('div');
  wrap.className = 'puzzle-wrap';

  const bank = document.createElement('div');
  bank.className = 'puzzle-bank';

  const selected = document.createElement('div');
  selected.className = 'answers-grid puzzle-selected top-space';
  selected.dataset.puzzleList = listId;

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'btn puzzle-reset';
  resetBtn.textContent = t('Reset order');

  let draggedRow = null;

  const refreshSelectedIndexes = () => {
    [...selected.querySelectorAll('[data-puzzle-piece]')].forEach((el, i) => {
      el.dataset.puzzleIndex = String(i);
      const n = el.querySelector('strong');
      if (n) n.textContent = `${i + 1}.`;
    });
  };

  const clearDropHints = () => {
    selected.querySelectorAll('.puzzle-drop-before, .puzzle-drop-after').forEach((el) => {
      el.classList.remove('puzzle-drop-before', 'puzzle-drop-after');
    });
  };

  const setupRowDnD = (row) => {
    row.draggable = true;
    row.style.cursor = 'grab';

    row.addEventListener('dragstart', () => {
      draggedRow = row;
      row.classList.add('puzzle-dragging');
    });

    row.addEventListener('dragend', () => {
      row.classList.remove('puzzle-dragging');
      clearDropHints();
      draggedRow = null;
      refreshSelectedIndexes();
    });

    row.addEventListener('dragover', (e) => {
      e.preventDefault();
      if (!draggedRow || draggedRow === row) return;
      clearDropHints();
      const rect = row.getBoundingClientRect();
      const before = e.clientY < rect.top + rect.height / 2;
      row.classList.add(before ? 'puzzle-drop-before' : 'puzzle-drop-after');
    });

    row.addEventListener('drop', (e) => {
      e.preventDefault();
      if (!draggedRow || draggedRow === row) return;
      const rect = row.getBoundingClientRect();
      const before = e.clientY < rect.top + rect.height / 2;
      if (before) selected.insertBefore(draggedRow, row);
      else selected.insertBefore(draggedRow, row.nextSibling);
      clearDropHints();
      refreshSelectedIndexes();
      markAnswerDirty();
    });
  };

  const refreshBankButtons = () => {
    const pickedIds = new Set(
      [...selected.querySelectorAll('[data-puzzle-piece-id]')].map((el) => String(el.dataset.puzzlePieceId || '')),
    );

    [...bank.querySelectorAll('[data-puzzle-bank-id]')].forEach((btn) => {
      const id = String(btn.dataset.puzzleBankId || '');
      const picked = pickedIds.has(id);
      btn.disabled = picked;
      btn.classList.toggle('puzzle-picked', picked);
      btn.classList.toggle('hidden', picked);
      if (picked) btn.setAttribute('aria-label', `${btn.dataset.puzzleBankPiece || btn.textContent} (selected)`);
      else btn.removeAttribute('aria-label');
    });
  };

  const unpickRow = (rowEl) => {
    if (!rowEl) return;
    rowEl.remove();
    refreshSelectedIndexes();
    refreshBankButtons();
    markAnswerDirty();
  };

  const buildBankButton = (value, pieceId) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn puzzle-bank-btn';
    btn.dataset.puzzleBankPiece = value;
    btn.dataset.puzzleBankId = String(pieceId);
    btn.textContent = value;
    btn.draggable = true;

    btn.addEventListener('click', () => pickPiece(btn));
    btn.addEventListener('dragstart', (e) => {
      if (btn.disabled) {
        e.preventDefault();
        return;
      }
      if (e.dataTransfer) {
        e.dataTransfer.setData('text/puzzle-bank-id', String(pieceId));
        e.dataTransfer.effectAllowed = 'copy';
      }
    });
    return btn;
  };

  const resetSelection = () => {
    selected.querySelectorAll('[data-puzzle-piece]').forEach((el) => el.remove());
    refreshSelectedIndexes();
    refreshBankButtons();
    markAnswerDirty();
  };

  selected.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    resetSelection();
  });
  resetBtn.addEventListener('click', () => resetSelection());

  selected.addEventListener('dragover', (e) => {
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  });

  selected.addEventListener('drop', (e) => {
    e.preventDefault();
    const pieceId = e.dataTransfer?.getData('text/puzzle-bank-id');
    if (!pieceId) return;
    const btn = bank.querySelector(`[data-puzzle-bank-id="${CSS.escape(pieceId)}"]`);
    if (btn) pickPiece(btn);
  });

  const pickPiece = (bankBtn) => {
    if (!bankBtn || bankBtn.disabled) return;
    const text = String(bankBtn.dataset.puzzleBankPiece || bankBtn.textContent || '').trim();
    const pieceId = String(bankBtn.dataset.puzzleBankId || '').trim();
    if (!text || !pieceId) return;
    if (selected.querySelector(`[data-puzzle-piece-id="${CSS.escape(pieceId)}"]`)) return;

    const row = document.createElement('div');
    row.className = 'answer-row';
    row.dataset.puzzlePiece = text;
    row.dataset.puzzlePieceId = pieceId;

    const pos = document.createElement('strong');
    const label = document.createElement('span');
    label.textContent = text;
    row.append(pos, label);

    row.addEventListener('click', () => unpickRow(row));

    setupRowDnD(row);
    selected.appendChild(row);
    refreshSelectedIndexes();
    refreshBankButtons();
    markAnswerDirty();
  };

  options.forEach((text, i) => {
    bank.appendChild(buildBankButton(String(text || ''), i));
  });
  bank.appendChild(resetBtn);
  refreshBankButtons();

  wrap.append(bank, selected);
  container.appendChild(wrap);
}

// Public games (opened from /games/ with ?game=CODE) run the normal assignment
// flow. Signed in, its calls go to the assignment routes with via: 'play' (the
// worker applies the public-play settings). Anonymous, they are answered by the
// stateless public-game routes: the play token carries the attempt, so nothing
// about the player is stored. See PUBLIC_GAMES_PLAN.md.
async function api(path, opts = {}) {
  const game = live.player.game;
  if (game?.started && String(path).startsWith('/api/assignment/')) {
    if (game.anonymous) return publicGameApi(path, opts);
    if (opts.body) return apiFetch(path, { ...opts, body: { ...opts.body, via: 'play', ...(game.count ? { count: game.count } : {}) } });
    return apiFetch(`${path}${path.includes('?') ? '&' : '?'}via=play`, opts);
  }
  // The page navigates in the attempt's display order; the API and teacher
  // grading always address the authored quiz indexes. Translate at this boundary.
  const attempt = live.player.assignment?.state?.attempt;
  const isAssignment = String(path).startsWith('/api/assignment/');
  const body = opts.body;
  const order = attempt?.questionOrder;
  const requestOpts = isAssignment && body?.qIndex != null && Array.isArray(order)
    && body.attemptId === attempt.id && body.code === attempt.code
    ? { ...opts, body: { ...body, qIndex: order[Number(body.qIndex)] ?? -1 } } : opts;
  const data = await apiFetch(path, requestOpts);
  if (!isAssignment) return data;
  const out = data.attempt ? { ...data, attempt: assignmentAttemptDisplayView(data.attempt) } : data;
  if (Array.isArray(order) && Number.isInteger(data.qIndex)) {
    return { ...out, qIndex: order.indexOf(data.qIndex) };
  }
  return out;
}

// Keep every player feature (navigation, drafts, listening sheets, feedback and
// review) on one consistent numbering, while leaving the server response intact.
function assignmentAttemptDisplayView(attempt) {
  const questions = attempt?.assignment?.quiz?.questions || [];
  const order = attempt?.questionOrder;
  if (attempt?.adaptive || !Array.isArray(order) || order.length !== questions.length
    || new Set(order).size !== questions.length
    || order.some(index => !Number.isInteger(index) || index < 0 || index >= questions.length)) return attempt;
  const positions = new Map(order.map((index, position) => [index, position]));
  return {
    ...attempt,
    assignment: { ...attempt.assignment, quiz: { ...attempt.assignment.quiz, questions: order.map(index => questions[index]) } },
    answersByQ: Object.fromEntries(Object.entries(attempt.answersByQ || {})
      .filter(([index]) => positions.has(Number(index)))
      .map(([index, answer]) => [positions.get(Number(index)), answer])),
    answeredQIndexes: (attempt.answeredQIndexes || []).map(index => positions.get(Number(index)))
      .filter(index => index != null).sort((a, b) => a - b),
    answersWithCorrectness: Array.isArray(attempt.answersWithCorrectness)
      ? attempt.answersWithCorrectness.map(answer => ({ ...answer, qIndex: positions.get(Number(answer.qIndex)) }))
        .filter(answer => answer.qIndex != null).sort((a, b) => a.qIndex - b.qIndex)
      : attempt.answersWithCorrectness,
  };
}

// Anonymous games keep a listening section's answers in the page (the server
// takes each /play answer once); Submit section, or finishing the game, sends
// them all together.
function publicGameSectionDrafts(attempt) {
  const questions = attempt?.assignment?.quiz?.questions || [];
  const done = attempt?.sectionsSubmitted || {};
  const drafts = {};
  Object.entries(attempt?.answersByQ || {}).forEach(([i, item]) => {
    const id = questions[Number(i)]?.listeningSection;
    if (!id || done[id] || item?.answer == null) return;
    drafts[id] = drafts[id] || {};
    drafts[id][i] = item.answer;
  });
  return drafts;
}

async function publicGameApi(path, opts = {}) {
  const game = live.player.game;
  const route = String(path).split('?')[0];
  const body = opts.body || {};
  const remember = (data) => {
    // Keep section drafts typed in the page that the server doesn't have yet.
    const drafts = publicGameSectionDrafts(game.last?.attempt);
    game.token = data.token;
    game.last = { ok: true, attempt: data.attempt };
    const fresh = data.attempt;
    if (fresh) {
      fresh.answersByQ = fresh.answersByQ || {};
      Object.values(drafts).forEach((answers) => Object.entries(answers).forEach(([i, answer]) => {
        const id = fresh.assignment?.quiz?.questions?.[Number(i)]?.listeningSection;
        if (id && !fresh.sectionsSubmitted?.[id] && !fresh.answersByQ[i]) fresh.answersByQ[i] = { answer };
      }));
    }
    return data.attempt;
  };
  const call = (route2, payload) => apiFetch(route2, { method: 'POST', body: payload });
  if (route === '/api/assignment/check-status') {
    return { ok: true, hasSubmittedAttempts: false, canRetake: true, feedbackMode: 'instant', examMode: false };
  }
  if (route === '/api/assignment/start') {
    return { ok: true, alreadyStarted: false, attempt: remember(await call('/api/public/game/start', { code: game.code, ...(game.count ? { count: game.count } : {}) })) };
  }
  if (route === '/api/assignment/state') return game.last;
  if (route === '/api/assignment/answer') {
    const attempt0 = game.last?.attempt;
    const sectionId = attempt0?.assignment?.quiz?.questions?.[Number(body.qIndex)]?.listeningSection;
    if (sectionId && !attempt0.sectionsSubmitted?.[sectionId]) {
      attempt0.answersByQ = attempt0.answersByQ || {};
      attempt0.answersByQ[String(body.qIndex)] = { answer: body.answer };
      return { ok: true, saved: true, qIndex: body.qIndex, attempt: attempt0 };
    }
    const attempt = remember(await call('/api/public/game/answer', {
      token: game.token, qIndex: body.qIndex, answer: body.answer, bet: body.bet,
    }));
    return { ok: true, saved: true, qIndex: body.qIndex, metrics: attempt?.metrics, attempt };
  }
  if (route === '/api/assignment/submit-section') {
    const answers = publicGameSectionDrafts(game.last?.attempt)[body.sectionId] || {};
    return { ok: true, attempt: remember(await call('/api/public/game/section', { token: game.token, sectionId: body.sectionId, answers })) };
  }
  if (route === '/api/assignment/submit') {
    const sectionAnswers = publicGameSectionDrafts(game.last?.attempt);
    return { ok: true, alreadySubmitted: false, attempt: remember(await call('/api/public/game/finish', { token: game.token, sectionAnswers })) };
  }
  // Review marks, self-correct, focus events, deleting: nothing is stored.
  return { ok: true };
}

async function apiFetch(path, opts = {}) {
  const base = normalizeBackendUrl(loadBackendUrl()) || DEFAULT_BACKEND_URL;
  if (!base) throw new Error('Backend URL is not configured.');

  const method = opts.method || 'GET';
  const headers = {
    ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
    // Every identity-bearing student route reads this; sending it globally
    // keeps call sites from having to thread the token through by hand.
    ...(studentSession.token ? { 'X-Student-Token': studentSession.token } : {}),
    ...(opts.headers || {}),
  };

  const res = await fetch(`${base}${path}`, {
    method,
    headers,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });

  const text = (await res.text()).replaceAll('https://pinplay-api.eugenime.workers.dev', 'https://api.pinplay.win');
  let data = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text };
    }
  }

  if (!res.ok) {
    const err = new Error(data.error || `${res.status} ${res.statusText}`);
    // The backend flags an unusable student session so callers can re-prompt
    // for sign-in instead of showing a dead-end error.
    if (data.reason) err.code = String(data.reason);
    err.data = data;
    throw err;
  }
  return data;
}

function loadBackendUrl() {
  return localStorage.getItem(BACKEND_KEY) || '';
}

function getOrCreateClientId() {
  const existing = localStorage.getItem(CLIENT_ID_KEY);
  if (existing) return existing;

  let id = '';
  try {
    id = `c_${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`;
  } catch {
    id = `c_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`;
  }

  localStorage.setItem(CLIENT_ID_KEY, id);
  return id;
}

function animatePulse(el) {
  if (!el) return;
  el.classList.remove('fx-pop');
  void el.offsetWidth;
  el.classList.add('fx-pop');
}

// Highlight answer items with visual feedback
// Dispatches by question type for appropriate feedback
function highlightAnswerItems(isCorrect, state) {
  if (!joinAnswersEl) return;
  const question = state?.question;
  if (!question) return;

  // Cache verdict so renderJoinReveal can read it without re-deriving (covers live mode,
  // where state.attempt.answersWithCorrectness isn't populated on the synthetic state).
  if (typeof isCorrect === 'boolean') {
    live.player.lastAnswerCorrect = isCorrect;
  }

  // MCQ / TF / Multi-select
  if (['mcq', 'tf', 'multi'].includes(question.type)) {
    highlightChoiceAnswers(question, state.correctAnswer);
    return;
  }

  // Text / Voice text: color the input surface so the verdict lives where the student typed.
  if (question.type === 'text' || question.type === 'voice_text') {
    const input = document.getElementById('joinTextAnswer');
    if (input) {
      input.classList.remove('correct-highlight', 'incorrect-highlight');
      if (isCorrect === true) input.classList.add('correct-highlight');
      else if (isCorrect === false) input.classList.add('incorrect-highlight');
    }
    return;
  }

  // Match pairs
  if (question.type === 'match_pairs') {
    highlightMatchPairs(question, state.correctAnswer);
    return;
  }

  // Error hunt
  if (question.type === 'error_hunt') {
    highlightErrorHunt(question, isCorrect);
    return;
  }

  // Context gap
  if (question.type === 'context_gap') {
    highlightContextGap(question, isCorrect, state?.correctAnswer);
    return; // Text reveal handled inline
  }

  // Slider: show correct value
  if (question.type === 'slider') {
    showSliderFeedback(question, state);
    return;
  }

  // Pin: show correct zone on image
  if (question.type === 'pin') {
    showPinFeedback(question, state);
    return;
  }

  // Puzzle: each piece green or red by whether it sits in its right slot.
  if (question.type === 'puzzle') {
    highlightPuzzle(question, isCorrect, state.correctAnswer);
    return;
  }
}

// MCQ/TF/Multi highlighting
function highlightChoiceAnswers(question, correctAnswerStr) {
  const rows = joinAnswersEl.querySelectorAll('.answer-row');
  if (!rows.length) return;
  const isMulti = question.type === 'multi';
  const correctIndexes = new Set();

  // Parse correct answer index from server's correctAnswer string
  if (correctAnswerStr && typeof correctAnswerStr === 'string') {
    if (isMulti) {
      correctAnswerStr.split('|').forEach(part => {
        const match = part.trim().match(/^(\d+)\./);
        if (match) correctIndexes.add(Number(match[1]) - 1);
      });
    } else {
      const match = correctAnswerStr.trim().match(/^(\d+)\./);
      if (match) correctIndexes.add(Number(match[1]) - 1);
    }
  }

  // Fallback: use question.answers[].correct if available
  if (correctIndexes.size === 0) {
    question.answers.forEach((a, idx) => { if (a.correct) correctIndexes.add(idx); });
  }

  const selectedIndexes = new Set();
  joinAnswersEl.querySelectorAll('input:checked').forEach(input => {
    selectedIndexes.add(Number(input.value));
  });

  rows.forEach((row) => {
    const origIdx = Number(row.querySelector('input')?.value ?? -1);
    const isCorrect = correctIndexes.has(origIdx);
    const isSelected = selectedIndexes.has(origIdx);

    // Reset any previous states
    row.classList.remove('correct-highlight', 'incorrect-highlight', 'correct-missed', 'ignored-option');

    if (isCorrect && isSelected) {
      row.classList.add('correct-highlight');         // Option 2 (True Positive)
    } else if (!isCorrect && isSelected) {
      row.classList.add('incorrect-highlight');       // Option 1 (False Positive)
    } else if (isCorrect && !isSelected) {
      row.classList.add('correct-missed'); // Option 4 (Missed)
    } else {
      row.classList.add('ignored-option');            // Option 3 (True Negative)
    }
  });
}

// Match pairs: each left item's link (chosen, '' when unlinked) and its right
// match. The right match comes from the server's reveal ("left→right | …"),
// or the answer key once the attempt is submitted. Fields follow
// question.leftItems order.
function matchPairsMarks(question, correctAnswer) {
  const rightFor = new Map();
  (Array.isArray(question?.pairs) ? question.pairs : []).forEach((p) => {
    rightFor.set(String(p?.left || '').trim(), String(p?.right || '').trim());
  });
  String(correctAnswer || '').split(' | ').forEach((part) => {
    const pair = part.match(/^(.+?)\s*[→➔]\s*(.+)$/);
    if (pair) rightFor.set(pair[1].trim(), pair[2].trim());
  });
  const leftItems = Array.isArray(question?.leftItems) ? question.leftItems : (question?.pairs || []).map((p) => p?.left);
  const fields = [...document.querySelectorAll('[data-join-pair]')]; // Scope broadened to catch elements in the overlay
  return fields.map((field, idx) => {
    const left = String(leftItems[idx] || '').trim();
    const chosen = String(field.value || '').trim();
    const correct = rightFor.get(left) || '';
    const ok = !!chosen && !!correct && normalizeTextAnswer(chosen) === normalizeTextAnswer(correct);
    return { field, left, chosen, correct, ok };
  });
}

// Match pairs: each linked pair turns green or red at both ends, the left
// item and the right item it links to. The lines keep their own colours.
function highlightMatchPairs(question, correctAnswer) {
  const marks = matchPairsMarks(question, correctAnswer);
  document.querySelectorAll('.match-pairs-wrap [data-match-right]')
    .forEach((btn) => btn.classList.remove('correct-highlight', 'incorrect-highlight'));
  marks.forEach(({ field, chosen, correct, ok }) => {
    const row = field.closest('.answer-row') || field.parentElement;
    if (!row) return;
    row.classList.remove('correct-highlight', 'incorrect-highlight');
    if (!chosen || !correct) return;
    const mark = ok ? 'correct-highlight' : 'incorrect-highlight';
    row.classList.add(mark);
    const wrap = field.closest('.match-pairs-wrap');
    const target = wrap && [...wrap.querySelectorAll('[data-match-right]')].find((btn) => btn.dataset.matchRight === chosen);
    if (target) target.classList.add(mark);
  });
}

// Error hunt: color the rewrite textarea by verdict. The correct-answer panel is owned by
// renderJoinReveal — don't create a second reveal element here.
function highlightErrorHunt(question, isCorrect) {
  const ta = document.getElementById('joinErrorHuntRewrite');
  if (!ta) return;
  ta.disabled = true;
  ta.classList.add('join-answer-locked');
  ta.classList.remove('correct-highlight', 'incorrect-highlight');
  if (isCorrect === true) ta.classList.add('correct-highlight');
  else if (isCorrect === false) ta.classList.add('incorrect-highlight');
}

// Slider: show correct value with visual indicator
function showSliderFeedback(question, state) {
  const slider = document.getElementById('joinSlider');
  const out = document.getElementById('joinSliderValue');
  if (!slider) return;
  slider.disabled = true;
  let correctVal = parseFloat(state.correctAnswer);
  if (isNaN(correctVal)) {
    correctVal = Number(question.target ?? question.correctSliderValue ?? question.correctAnswer);
  }
  const studentVal = Number(slider.value);
  if (!isNaN(correctVal)) {
    const unit = question.unit ? ` ${escapeHtml(question.unit)}` : '';
    if (out) out.innerHTML = `<span style="color:var(--muted);font-size:1.5rem;margin-right:12px;">${studentVal}</span> <strong>${correctVal}${unit}</strong>`;
  }
}

// Pin: show correct zone marker on the image
function showPinFeedback(question, state) {
  const preview = joinAnswersEl.querySelector('.pin-preview');
  if (!preview) return;
  // Disable further picks
  preview.style.pointerEvents = 'none';

  const picksLayer = preview.querySelector('.pin-picks-layer');
  const targetContainer = picksLayer || preview;

  // Show correct zone(s) as green circles — prefer zones from state (server response) over question
  const zones = Array.isArray(state?.correctZones) && state.correctZones.length
    ? state.correctZones
    : (Array.isArray(question.zones) ? question.zones : []);
  zones.forEach(zone => {
    const marker = document.createElement('div');
    marker.className = 'pin-correct-marker';
    const r = (zone.r || 15);
    marker.style.cssText = `position:absolute;left:${zone.x}%;top:${zone.y}%;width:${r * 2}%;height:${r * 2}%;border:3px solid var(--ok);background:rgba(19,138,54,0.15);border-radius:50%;transform:translate(-50%,-50%);pointer-events:none;z-index:50;`;
    targetContainer.appendChild(marker);
  });
}



// Context gap: highlight each input
// Accepted answers per gap from the reveal text ("dreamed, dreamt | apples"):
// gaps are joined with " | ", alternatives within a gap with commas.
function contextGapAcceptedFromReveal(correctAnswer, question) {
  const text = String(correctAnswer || '').trim()
    || (Array.isArray(question?.gaps) ? question.gaps.filter(Boolean).join(' | ') : '');
  if (!text) return [];
  return text.split(' | ').map((gap) => gap.split(',').map((x) => x.trim()).filter(Boolean));
}

function highlightContextGap(question, isCorrect, correctAnswer) {
  // Highlight each gap input on its own. When the answer was wrong, each wrong
  // gap gets every accepted answer for it right beside it ("dreamed / dreamt").
  const fields = [...joinAnswersEl.querySelectorAll('[data-join-gap]')];
  joinAnswersEl.querySelectorAll('.context-gap-accepted').forEach((el) => el.remove());
  const accepted = isCorrect === false ? contextGapAcceptedFromReveal(correctAnswer, question) : [];
  fields.forEach((field) => {
    field.classList.remove('correct-highlight', 'incorrect-highlight');
    if (isCorrect === true) { field.classList.add('correct-highlight'); return; }
    if (isCorrect !== false) return;
    const options = accepted[Number(field.dataset.joinGap)] || [];
    if (!options.length) { field.classList.add('incorrect-highlight'); return; }
    const guess = normalizeTextAnswer(field.value);
    const right = !!guess && options.some((o) => normalizeTextAnswer(o) === guess);
    field.classList.add(right ? 'correct-highlight' : 'incorrect-highlight');
    if (right) return;
    const hint = document.createElement('span');
    hint.className = 'context-gap-accepted';
    hint.textContent = `✓ ${options.join(' / ')}`;
    field.insertAdjacentElement('afterend', hint);
  });
}

// The puzzle's pieces in the answer key's order: question.items when the
// question carries the key, else split back out of the reveal text the server
// sends ("Mercury > Venus > …"). Null when that text doesn't split into exactly
// the puzzle's pieces (a piece that itself contains " > ").
function puzzleExpectedOrder(question, correctAnswer) {
  if (Array.isArray(question?.items) && question.items.length) return question.items.map((s) => String(s ?? ''));
  const text = String(correctAnswer || '').trim();
  const count = Number(question?.length) || (Array.isArray(question?.options) ? question.options.length : 0);
  if (!text || !count) return null;
  const parts = text.split(/\s+[>➔]\s+/);
  return parts.length === count ? parts : null;
}

// Which placed pieces are right (kept) and which the student should move.
// Each piece is matched to its place in the answer key (repeated words in
// turn, compared after normalizeTextAnswer as the server grades). A piece is
// right when both hold:
//  - it is joined the right way to something: a neighbour that is also its
//    neighbour in the key (a chunk built right, joinsNext), or the start/end
//    of the row when it is the key's first/last piece. A piece on its own
//    between mistakes is not right, even in its own slot.
//  - it lies on every longest run of correctly ordered pieces. So a phrase
//    moved as a block marks only that phrase, not everything it pushed
//    along, and when two pieces are swapped either could be the one to move,
//    so both are marked.
//   pieces: per placed piece, { kept, joinsNext }
//   slots:  per slot of the key, { text, fix }: fix when no kept piece fills it
//           (its piece is to move, or was never placed)
function puzzleOrderMarks(question, correctAnswer, placed) {
  const expected = puzzleExpectedOrder(question, correctAnswer);
  if (!expected) return null;
  const free = new Map();
  expected.forEach((text, slot) => {
    const key = normalizeTextAnswer(text);
    free.set(key, [...(free.get(key) || []), slot]);
  });
  const at = placed.map((text) => free.get(normalizeTextAnswer(text))?.shift() ?? -1);
  const n = at.length;
  // ending[i] / starting[i]: the longest correctly ordered run ending / starting at piece i.
  const ending = at.map(() => 0);
  const starting = at.map(() => 0);
  for (let i = 0; i < n; i++) {
    if (at[i] < 0) continue;
    ending[i] = 1;
    for (let j = 0; j < i; j++) if (at[j] >= 0 && at[j] < at[i]) ending[i] = Math.max(ending[i], ending[j] + 1);
  }
  for (let i = n - 1; i >= 0; i--) {
    if (at[i] < 0) continue;
    starting[i] = 1;
    for (let j = i + 1; j < n; j++) if (at[j] > at[i]) starting[i] = Math.max(starting[i], starting[j] + 1);
  }
  const longest = Math.max(0, ...ending);
  const onSome = at.map((slot, i) => slot >= 0 && ending[i] + starting[i] - 1 === longest);
  // A piece is on every longest run when no other piece could take its step.
  const perStep = new Map();
  onSome.forEach((on, i) => { if (on) perStep.set(ending[i], (perStep.get(ending[i]) || 0) + 1); });
  const joinsNext = at.map((slot, i) => slot >= 0 && i + 1 < n && at[i + 1] === slot + 1);
  const joined = at.map((slot, i) => slot >= 0 && (
    joinsNext[i] || (i > 0 && joinsNext[i - 1])
    || (i === 0 && slot === 0) || (i === n - 1 && slot === expected.length - 1)));
  const kept = onSome.map((on, i) => on && perStep.get(ending[i]) === 1 && joined[i]);
  const keptSlots = new Set(at.filter((slot, i) => kept[i]));
  return {
    pieces: at.map((slot, i) => ({ kept: kept[i], joinsNext: joinsNext[i] })),
    slots: expected.map((text, slot) => ({ text, fix: !keptSlots.has(slot) })),
  };
}

// The "Correct Answer" box's text. A wrong puzzle's answer shows only the
// pieces to move (and any never placed), dashed green like a missed MCQ
// choice, matching the red pieces in the student's row; the pieces already
// right are left out, a "…" where each run of them goes. A wrong match
// lists only the pairs to fix (linked wrong or left unlinked), one per line.
// Rewritten only when the content changes, since the screen re-renders often.
function fillJoinRevealContent(contentEl, question, correctText, verdict) {
  const placed = question?.type === 'puzzle' && verdict === false
    ? [...document.querySelectorAll('.puzzle-selected [data-puzzle-piece]')].map((el) => el.dataset.puzzlePiece)
    : null;
  const slots = placed ? puzzleOrderMarks(question, correctText, placed)?.slots : null;
  const fixes = question?.type === 'match_pairs' && verdict === false
    ? matchPairsMarks(question, correctText).filter((m) => m.correct && !m.ok)
    : [];
  const key = slots ? `${correctText}\n${slots.map((s) => (s.fix ? 1 : 0)).join('')}`
    : fixes.length ? `${correctText}\n${fixes.map((m) => m.left).join('\n')}`
      : correctText;
  if (contentEl.dataset.revealKey === key) return;
  contentEl.dataset.revealKey = key;
  if (fixes.length) {
    contentEl.textContent = '';
    fixes.forEach(({ left, correct }) => {
      const line = document.createElement('div');
      line.className = 'match-reveal-fix';
      const leftEl = document.createElement('strong');
      leftEl.textContent = left;
      const rightEl = document.createElement('span');
      rightEl.className = 'puzzle-reveal-fix';
      rightEl.textContent = correct;
      line.append(leftEl, ' → ', rightEl);
      contentEl.append(line);
    });
    return;
  }
  if (!slots || !slots.some((slot) => slot.fix)) {
    contentEl.textContent = correctText;
    return;
  }
  // The pieces already right are green in the student's row: each run of them
  // is one "…" here, so the box shows only the pieces to move, in their places.
  contentEl.textContent = '';
  slots.forEach((slot, i) => {
    if (!slot.fix && i && !slots[i - 1].fix) return;
    if (i) contentEl.append(' > ');
    const piece = document.createElement('span');
    piece.className = slot.fix ? 'puzzle-reveal-piece puzzle-reveal-fix' : 'puzzle-reveal-kept';
    piece.textContent = slot.fix ? slot.text : '…';
    contentEl.append(piece);
  });
}

// A wrong puzzle: the pieces to keep turn green and the pieces to move turn
// red (puzzleOrderMarks), and each chunk built right is drawn as one joined
// block, so the student sees what to move rather than a whole row of red.
// When the key isn't known, the row is coloured as one; when nothing needs
// moving but the verdict is wrong, the puzzle was left unfinished and the row
// itself carries the red.
function highlightPuzzle(question, isCorrect, correctAnswer) {
  const selected = document.querySelector('.puzzle-selected');
  if (!selected) return;
  const rows = [...selected.querySelectorAll('[data-puzzle-piece]')];
  selected.classList.remove('correct-highlight', 'incorrect-highlight');
  rows.forEach((row) => row.classList.remove('correct-highlight', 'incorrect-highlight', 'puzzle-join-next', 'puzzle-join-prev'));
  if (isCorrect === true) {
    rows.forEach((row) => row.classList.add('correct-highlight'));
    return;
  }
  if (isCorrect !== false) return;
  const marks = puzzleOrderMarks(question, correctAnswer, rows.map((row) => row.dataset.puzzlePiece));
  if (!marks) {
    selected.classList.add('incorrect-highlight');
    return;
  }
  rows.forEach((row, i) => {
    const piece = marks.pieces[i];
    row.classList.add(piece.kept ? 'correct-highlight' : 'incorrect-highlight');
    if (piece.joinsNext) {
      row.classList.add('puzzle-join-next');
      rows[i + 1].classList.add('puzzle-join-prev');
    }
  });
  if (marks.pieces.every((piece) => piece.kept)) selected.classList.add('incorrect-highlight');
}

function setStatus(el, text, mode = '') {
  if (!el) return;
  el.textContent = text;
  el.className = 'feedback';
  if (mode === 'ok') el.classList.add('ok');
  if (mode === 'bad') el.classList.add('bad');
}

// Condensed status messages for the student HUD (top row, right of Score)
function setJoinStatusHud(text, mode = '') {
  if (!joinStatusHudEl) return;
  const condensed = condenseStatusText(text);
  const prevText = joinStatusHudEl.dataset.prevText ?? '';
  const prevMode = joinStatusHudEl.dataset.prevMode ?? '';
  const changed = prevText !== condensed || prevMode !== mode;

  joinStatusHudEl.textContent = condensed;
  joinStatusHudEl.className = 'join-hud-status';
  if (mode === 'ok') joinStatusHudEl.classList.add('ok');
  if (mode === 'bad') joinStatusHudEl.classList.add('bad');

  joinStatusHudEl.dataset.prevText = condensed;
  joinStatusHudEl.dataset.prevMode = mode;

  if (!changed) return;

  joinStatusHudEl.classList.remove('status-pop');
  void joinStatusHudEl.offsetWidth;
  joinStatusHudEl.classList.add('status-pop');

  if (joinStatusHudEl._statusPopTimeout) {
    clearTimeout(joinStatusHudEl._statusPopTimeout);
  }
  joinStatusHudEl._statusPopTimeout = setTimeout(() => {
    joinStatusHudEl.classList.remove('status-pop');
    joinStatusHudEl._statusPopTimeout = null;
  }, 900);
}

function condenseStatusText(text) {
  const t = String(text || '').trim();
  if (!t) return '';
  // Waiting states
  if (/Waiting for next question/i.test(t)) return 'Waiting…';
  if (/Waiting for teacher grading/i.test(t)) return 'Grading…';
  if (/Waiting for reveal/i.test(t)) return 'Waiting…';
  if (/Teacher closed.*Waiting/i.test(t)) return 'Waiting…';
  if (/Question is closed.*Waiting/i.test(t)) return 'Waiting…';
  // Submitted states
  if (/Answer submitted/i.test(t)) return 'Submitted ✓';
  if (/Assignment submitted/i.test(t)) return 'Submitted ✓';
  if (/Assignment was already submitted/i.test(t)) return 'Already submitted';
  if (/Could not submit/i.test(t)) return 'Submit failed';
  // Poll
  if (/Poll closed/i.test(t)) return 'Poll closed ✓';
  // Saved
  if (/Answer saved/i.test(t)) return 'Saved ✓';
  // Default: return first 30 chars
  return t.length > 30 ? t.slice(0, 27) + '…' : t;
}

function showLoginError(msg) {
  const panel = document.getElementById('loginErrorPanel');
  const text = document.getElementById('loginErrorText');
  if (panel && text) {
    text.textContent = '❌ ' + msg;
    panel.classList.remove('hidden');
  }
}

function hideLoginError() {
  const panel = document.getElementById('loginErrorPanel');
  if (panel) panel.classList.add('hidden');
}

function setJoinTitle(name = '') {
  if (!joinTitleEl) return;
  const safe = String(name || '').trim();
  joinTitleEl.textContent = safe ? safe : '';
  // Also update player name in header row
  const playerNameEl = document.getElementById('joinPlayerName');
  if (playerNameEl) playerNameEl.textContent = safe ? safe : '';
}

// ---------------------------------------------------------------- Climb
// An adaptive quiz assigned as a climb (BUILDUP_MODE_PLAN.md): the server sends
// attempt.climb with every state; buildup.js draws the Everest trail.
let climbTrail = null;

function currentClimb() {
  const a = live.player.assignment;
  if (live.player.mode !== 'assignment' || a?.reviewMode) return null;
  const c = a?.state?.attempt?.climb;
  return c && c.n >= 2 ? c : null;
}

// A step's lesson slide on screen: its place in the lesson ({ i, n }), while
// it is the item the climb is serving (not one looked back at).
function climbLessonPlace() {
  const c = currentClimb();
  if (!c?.lesson) return null;
  const a = live.player.assignment;
  const served = Number(a.state.attempt.adaptive?.step || 0);
  return Number(a.currentIndex || 0) === served ? c.lesson : null;
}

function syncClimbTrail() {
  const c = currentClimb();
  document.body.classList.toggle('climb-active', !!c);
  if (!c) {
    if (climbTrail) climbTrail.el.classList.add('hidden');
    return;
  }
  if (!window.PinBuildup) return;
  if (!climbTrail) climbTrail = window.PinBuildup.mountTrail(document.body, { onToken: openClimbAvatarEditor });
  const attempt = live.player.assignment.state.attempt;
  // Once the climb is over and the last feedback has been read, the end
  // screen speaks: the trail keeps its picture but drops the line about the
  // last move and the tip.
  const ending = c.done && !live.player.assignment.pendingComplete;
  climbTrail.update(c, { name: attempt.studentName || live.player.displayName, quiet: ending });
  // The words about the last move go with the feedback on the question just
  // answered; on a fresh question there is nothing to say yet.
  const served = Number(attempt.adaptive?.step || 0);
  const viewing = Number(live.player.assignment.currentIndex || 0);
  climbTrail.say(!ending && (viewing < served || attempt.submitted) ? c : null);
}

// The end screen: the summit, or how high the climb got.
function climbEndText() {
  const c = currentClimb();
  if (!c || !window.PinBuildup) return null;
  const B = window.PinBuildup;
  const high = B.fmtAlt(B.altitude(c.best, c.n));
  if (c.summit) return { title: t('Summit reached! 🚩'), text: t('You climbed all the way to {alt}. Well done!', { alt: high }) };
  // Never left Base Camp: no "great climb", just an invitation to try again.
  if (c.best === 0) return { title: t('You have started the climb 🧗'), text: t('You are at Base Camp. Come back and try again: every try builds you up!') };
  return { title: t('Great climb! 🏔️'), text: t('You reached {camp} ({alt}). Come back and climb higher!', { camp: B.campName(c.best, c.n), alt: high }) };
}

// Tap the token to choose another climber: the same avatar editor as in a Cup.
function openClimbAvatarEditor() {
  const arena = window.PinArena;
  if (!arena || typeof arena.mountAvatarEditor !== 'function' || document.getElementById('climbAvatarModal')) return;
  const overlay = document.createElement('div');
  overlay.id = 'climbAvatarModal';
  overlay.className = 'climb-modal';
  overlay.innerHTML = `<div class="climb-modal-card" role="dialog" aria-modal="true" aria-label="${escapeHtml(t('Choose your climber'))}">
    <h3>${escapeHtml(t('Choose your climber'))}</h3>
    <div data-climb-editor></div>
    <button type="button" class="btn primary" data-climb-close>${escapeHtml(t('Done'))}</button></div>`;
  document.body.appendChild(overlay);
  const close = () => { overlay.remove(); syncClimbTrail(); };
  const attempt = live.player.assignment?.state?.attempt;
  arena.mountAvatarEditor(overlay.querySelector('[data-climb-editor]'), { avatar: window.PinBuildup.avatarFor(attempt?.studentName || live.player.displayName) });
  overlay.addEventListener('click', (e) => { if (e.target === overlay || e.target.closest('[data-climb-close]')) close(); });
  overlay.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  overlay.querySelector('[data-climb-close]').focus();
}

// Classic live games: the student's avatar next to their name in the header.
// null clears it (assignments share the header).
function setJoinAvatar(avatar) {
  const el = document.getElementById('joinPlayerAvatar');
  if (!el) return;
  const key = avatar ? JSON.stringify(avatar) : '';
  if (el.dataset.key === key) return;
  el.dataset.key = key;
  el.innerHTML = avatar && window.PinArena?.avatarSvg ? window.PinArena.avatarSvg(avatar, 'join-avatar') : '';
  el.classList.toggle('hidden', !el.innerHTML);
}

// Classic live lobby: students build their avatar as in a Cup, until the game
// starts. A change is sent once they stop clicking (one request, not one per click).
const lobbyAvatar = { editor: null, timer: null };

function syncLobbyAvatarEditor(state) {
  const box = document.getElementById('joinAvatarEditor');
  if (!box) return;
  const on = live.player.mode === 'live' && state?.phase === 'lobby' && !!live.player.token
    && !window.PinArena?.active && typeof window.PinArena?.mountAvatarEditor === 'function';
  box.classList.toggle('hidden', !on);
  if (!on) {
    if (lobbyAvatar.editor) { lobbyAvatar.editor.destroy(); lobbyAvatar.editor = null; }
    return;
  }
  if (!lobbyAvatar.editor) {
    lobbyAvatar.editor = window.PinArena.mountAvatarEditor(box, { avatar: state.avatar, onChange: queueLobbyAvatar });
  }
}

function queueLobbyAvatar(avatar) {
  clearTimeout(lobbyAvatar.timer);
  lobbyAvatar.timer = setTimeout(() => {
    if (!live.player.pin || !live.player.id || !live.player.token) return;
    api('/api/avatar', {
      method: 'POST',
      headers: { 'X-Player-Token': live.player.token },
      body: { pin: live.player.pin, playerId: live.player.id, avatar },
    }).catch(() => { /* the next change tries again */ });
  }, 700);
}

// Bet selection toggle
let betSelected = false;
function initBetControl() {
  const betBtn = document.getElementById('betIndicator');
  if (!betBtn) return;
  betBtn.addEventListener('click', () => {
    if (betBtn.disabled) return; // Prevent toggling if already answered
    betSelected = !betSelected;
    betBtn.classList.toggle('selected', betSelected);
    live.player.selectedBet = betSelected ? 3 : 0; // 3 = +40%
  });
}

// Reaction emojis (live mode only) - defined at top of file
// The teacher can pause emojis (E on the host page); the bar disappears meanwhile.
function syncReactionRowPaused(paused) {
  const row = document.getElementById('reactionRow');
  if (!row || live.player.mode === 'assignment') return;
  row.style.display = paused ? 'none' : '';
}

function initReactionRow() {
  const row = document.getElementById('reactionRow');
  if (!row) return;
  // Only show in live mode (not assignment)
  if (live.player.mode === 'assignment') {
    row.style.display = 'none';
    return;
  }
  row.innerHTML = '';
  REACTION_EMOJIS.forEach(emoji => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'reaction-btn';
    btn.textContent = emoji;
    btn.addEventListener('click', () => sendReaction(emoji));
    row.appendChild(btn);
  });
}

// Ambient sounds for assignment mode (like live mode)
const assignmentAmbient = {
  hall: null,
  final: null,
  answering: [],
  verdictCorrect: [],
  verdictIncorrect: [],
};
let currentAnsweringIdx = -1; // Track current answering track per question
let lastRenderedQuestionIndex = -1; // Track last rendered question to play ambient on change
let lastClosedQuestionIndex = -1; // Track last question where hall sound was played
let assignmentFinalPlayed = false; // Track final sound for completed assignment
let assignmentPromptAutoplayTimer = null;
let lastAssignmentAudioKey = '';
let activeAssignmentQuestionAudioEl = null;
// Resolver of the in-flight playAudioEl promise. A paused <audio> never fires
// 'ended', so manual stops must settle the promise themselves — otherwise
// awaiting callers (replay resume, media sequence) hang forever.
let activeAssignmentQuestionAudioFinish = null;
// Bumped on every manual stop. playAssignmentQuestionAudio captures it on
// entry and aborts its source-fallback chain when it changes, so a
// deliberately-stopped prompt can't resurrect itself via the next source.
let assignmentQuestionAudioStopGen = 0;

function initAssignmentSfx() {
  try {
    assignmentAmbient.hall = new Audio('music/hall.mp3');
    assignmentAmbient.final = new Audio('music/final.mp3');
    // All answering sounds
    assignmentAmbient.answering = [
      new Audio('music/answering.mp3'),
      new Audio('music/answering2.mp3'),
      new Audio('music/answering3.mp3'),
      new Audio('music/answering4.mp3'),
      new Audio('music/answering5.mp3'),
      new Audio('music/answering6.mp3'),
      new Audio('music/answering7.mp3'),
    ];
    // If a track fails to load (file deleted/renamed on the server), drop it
    // from the rotation so questions that drew it aren't silently ambient-less.
    assignmentAmbient.answering.forEach((a) => {
      a.addEventListener('error', () => {
        const i = assignmentAmbient.answering.indexOf(a);
        if (i < 0) return;
        assignmentAmbient.answering.splice(i, 1);
        // Indices shifted — drop the current pick; the next question (or
        // resume) re-picks from the surviving tracks.
        currentAnsweringIdx = -1;
      });
    });
    // Short verdict stingers for instant-feedback reveals. A random track is
    // picked per answer so repeated questions don't sound monotonous.
    assignmentAmbient.verdictCorrect = [
      new Audio('music/correct.mp3'),
      new Audio('music/correct2.mp3'),
      new Audio('music/correct3.mp3'),
      new Audio('music/correct4.mp3'),
    ];
    assignmentAmbient.verdictIncorrect = [
      new Audio('music/incorrect.mp3'),
      new Audio('music/incorrect2.mp3'),
    ];
    Object.values(assignmentAmbient).flat().forEach(a => {
      if (!a) return;
      a.volume = 0.7;
      a.addEventListener('play', updateMuteMusicPlayingState);
      a.addEventListener('pause', updateMuteMusicPlayingState);
      a.addEventListener('ended', updateMuteMusicPlayingState);
    });
    // Stingers sit on top of (already-silenced) ambient — keep them crisp.
    [...assignmentAmbient.verdictCorrect, ...assignmentAmbient.verdictIncorrect]
      .forEach((a) => { a.volume = 0.85; });
  } catch { }
}

function stopAllAssignmentAmbient() {
  try {
    if (assignmentAmbient.hall) { assignmentAmbient.hall.pause(); assignmentAmbient.hall.currentTime = 0; }
    if (assignmentAmbient.final) { assignmentAmbient.final.pause(); assignmentAmbient.final.currentTime = 0; }
    assignmentAmbient.answering.forEach(a => { a.pause(); a.currentTime = 0; });
  } catch { }
}

function cancelPendingAssignmentQuestionAutoplay() {
  if (assignmentPromptAutoplayTimer) {
    clearTimeout(assignmentPromptAutoplayTimer);
    assignmentPromptAutoplayTimer = null;
  }
}

function supportsAssignmentQuestionAudio(type) {
  return ['slide', 'mcq', 'multi', 'tf', 'text', 'voice_text', 'open', 'image_open', 'context_gap', 'match_pairs', 'error_hunt', 'puzzle', 'slider', 'pin', 'speaking', 'voice_record'].includes(String(type || ''));
}

function normalizeAssignmentQuestionMedia(rawMedia) {
  const raw = rawMedia && typeof rawMedia === 'object' ? rawMedia : {};
  const rawUrl = String(raw.url || '').trim();
  const rawEmbedUrl = String(raw.embedUrl || '').trim();
  const kind = (raw.kind === 'video' || rawUrl || rawEmbedUrl) ? 'video' : 'none';
  const detectProvider = (src) => {
    const value = String(src || '').toLowerCase();
    if (value.includes('youtube.com') || value.includes('youtu.be')) return 'youtube';
    if (value.includes('vimeo.com')) return 'vimeo';
    return 'direct';
  };
  const provider = ['youtube', 'vimeo', 'direct'].includes(String(raw.provider || ''))
    ? String(raw.provider)
    : detectProvider(rawUrl || rawEmbedUrl || '');
  const startAt = Math.max(0, Number(raw.startAt || 0) || 0);
  let endAt = raw.endAt == null || raw.endAt === '' ? null : Number(raw.endAt);
  if (!Number.isFinite(endAt) || endAt <= startAt) endAt = null;
  return { kind, provider, url: rawUrl, embedUrl: rawEmbedUrl, startAt, endAt };
}

function assignmentVideoEmbedConfig(media) {
  const m = normalizeAssignmentQuestionMedia(media);
  let src = m.url || m.embedUrl || '';
  if (!src) return { ...m, src: '' };
  try {
    const u = new URL(src);
    if (m.provider === 'youtube' && u.hostname.includes('youtu')) {
      let id = u.searchParams.get('v') || '';
      if (!id && u.hostname.includes('youtu.be')) id = u.pathname.slice(1);
      if (!id && u.pathname.includes('/embed/')) id = u.pathname.split('/embed/')[1].split('/')[0];
      if (!id && u.pathname.includes('/shorts/')) id = u.pathname.split('/shorts/')[1].split('/')[0];
      if (!id) return { ...m, src: '' };
      const e = new URL(`https://www.youtube.com/embed/${id}`);
      if (m.startAt > 0) e.searchParams.set('start', String(Math.floor(m.startAt)));
      if (m.endAt != null) e.searchParams.set('end', String(Math.floor(m.endAt)));
      // enablejsapi lets us drive seek/play/pause across the iframe boundary
      // (needed to re-clip on replay; the `start`/`end` params only apply once).
      e.searchParams.set('enablejsapi', '1');
      try { e.searchParams.set('origin', window.location.origin); } catch { }
      src = e.toString();
    }
    if (m.provider === 'vimeo' && u.hostname.includes('vimeo.com')) {
      const id = u.pathname.split('/').filter(Boolean).find((x) => /^\d+$/.test(x));
      if (id) {
        const e = new URL(`https://player.vimeo.com/video/${id}`);
        src = e.toString();
      }
    }
    return { ...m, src };
  } catch { return { ...m, src: '' }; }
}

// Drive a YouTube embed across the iframe boundary so the configured
// [startAt, endAt] clip is honored on every (re)play, not just the first.
// Requires the embed URL to carry enablejsapi=1 (see assignmentVideoEmbedConfig).
function setupYouTubeClip(iframe, startAt, endAt) {
  const post = (func, args) => {
    try {
      iframe.contentWindow.postMessage(
        JSON.stringify({ event: 'command', func, args: args || [] }), '*');
    } catch { }
  };
  const subscribe = () => {
    try { iframe.contentWindow.postMessage(JSON.stringify({ event: 'listening' }), '*'); } catch { }
  };
  iframe.addEventListener('load', subscribe, { once: true });
  let attempts = 0;
  const poller = setInterval(() => { subscribe(); if (++attempts >= 10) clearInterval(poller); }, 500);

  let prevState = -1;
  // Tear down once the iframe leaves the DOM (question changed) so window
  // message listeners don't accumulate over a session.
  const guard = setInterval(() => {
    if (!iframe.isConnected) {
      window.removeEventListener('message', onMessage);
      clearInterval(poller); clearInterval(guard);
    }
  }, 1000);
  const onMessage = (e) => {
    if (e.source !== iframe.contentWindow) return;
    if (!e.data || typeof e.data !== 'string') return;
    let msg; try { msg = JSON.parse(e.data); } catch { return; }
    const info = msg && msg.info;
    if (!info || typeof info.playerState !== 'number') return;
    const t = Number(info.currentTime || 0);
    const playing = info.playerState === 1;
    // On a fresh play that starts outside the window (from 0, or replayed
    // from the end), snap back to startAt; otherwise stop once we hit endAt.
    if (playing && prevState !== 1 && (t < startAt - 0.3 || (endAt != null && t >= endAt - 0.1))) {
      post('seekTo', [startAt, true]);
    } else if (playing && endAt != null && t >= endAt) {
      post('pauseVideo');
    }
    // Duck the ambient loop while the video plays, like question audio does
    // (playerState 1 = playing, 0 = ended, 2 = paused).
    if (playing) pauseAssignmentAnsweringAmbient();
    else if (info.playerState === 0 || info.playerState === 2) resumeAssignmentAnsweringAmbient();
    prevState = info.playerState;
  };
  window.addEventListener('message', onMessage);
}

// Vimeo equivalent. Vimeo's postMessage API uses method/event envelopes and
// fires timeupdate only while playing, so we track the last seen time and
// re-clip on the play event.
function setupVimeoClip(iframe, startAt, endAt) {
  const post = (method, value) => {
    try {
      const payload = { method };
      if (value !== undefined) payload.value = value;
      iframe.contentWindow.postMessage(JSON.stringify(payload), '*');
    } catch { }
  };
  const subscribe = () => {
    ['timeupdate', 'play', 'pause', 'finish'].forEach((ev) => post('addEventListener', ev));
    post('setCurrentTime', startAt);
  };
  iframe.addEventListener('load', subscribe, { once: true });
  let attempts = 0;
  const poller = setInterval(() => { subscribe(); if (++attempts >= 10) clearInterval(poller); }, 500);

  let lastT = startAt;
  const guard = setInterval(() => {
    if (!iframe.isConnected) {
      window.removeEventListener('message', onMessage);
      clearInterval(poller); clearInterval(guard);
    }
  }, 1000);
  const onMessage = (e) => {
    if (e.source !== iframe.contentWindow) return;
    if (!e.data || typeof e.data !== 'string') return;
    let msg; try { msg = JSON.parse(e.data); } catch { return; }
    if (msg.event === 'timeupdate') {
      lastT = Number(msg.data && msg.data.seconds || 0);
      if (endAt != null && lastT >= endAt) post('pause');
    } else if (msg.event === 'play') {
      // Replayed from outside the window (e.g. from the end) -> re-clip.
      if (lastT < startAt - 0.3 || (endAt != null && lastT >= endAt - 0.1)) {
        post('setCurrentTime', startAt);
      }
      // Duck the ambient loop while the video plays, like question audio does.
      pauseAssignmentAnsweringAmbient();
    } else if (msg.event === 'pause' || msg.event === 'finish') {
      resumeAssignmentAnsweringAmbient();
    }
  };
  window.addEventListener('message', onMessage);
}

function hasAssignmentQuestionAudio(question) {
  if (!question) return false;
  if (!supportsAssignmentQuestionAudio(question.type)) return false;
  return !!question.audioEnabled;
}

let _assignmentAudioPlaying = false;

function setAssignmentAudioPlayingUi(playing) {
  _assignmentAudioPlaying = !!playing;
  if (joinPromptEl) joinPromptEl.classList.toggle('audio-playing', _assignmentAudioPlaying);
  if (joinSlideAudioEl) joinSlideAudioEl.classList.toggle('audio-playing', _assignmentAudioPlaying);
}

// Hide just the visual bars (used to fade them out ~0.7s before audio ends
// so the indicator doesn't disappear at the exact moment audio stops, which
// felt abrupt). The record-button lock stays until actual audio end.
function hideAssignmentAudioBarsEarly() {
  if (joinPromptEl) joinPromptEl.classList.remove('audio-playing');
  if (joinSlideAudioEl) joinSlideAudioEl.classList.remove('audio-playing');
}

function stopAssignmentQuestionAudioPlayback() {
  assignmentQuestionAudioStopGen += 1;
  try {
    if (activeAssignmentQuestionAudioEl) {
      activeAssignmentQuestionAudioEl.pause();
      activeAssignmentQuestionAudioEl.currentTime = 0;
      activeAssignmentQuestionAudioEl = null;
    }
  } catch { }

  // Settle the in-flight playback promise — pausing alone leaves it pending
  // forever, which used to strand the replay handler's ambient-resume callback.
  const finish = activeAssignmentQuestionAudioFinish;
  activeAssignmentQuestionAudioFinish = null;
  if (finish) { try { finish(false); } catch { } }

  try {
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  } catch { }

  setAssignmentAudioPlayingUi(false);
}

// --- Exam mode: focus-loss tracking ---------------------------------------
// Detects when the student leaves the tab/window during an open attempt of an
// exam-mode assignment. Pauses audio + dims the page, requires an explicit
// click to resume, and logs the event server-side so the teacher can see how
// often (and how long) the student was away during the attempt.

const examFocus = {
  listenersAttached: false,
  blurAt: null,
  overlayEl: null,
  count: 0,
  countBadgeEl: null,
  noticeShownForCode: null,
  noticePromise: null,
};

function maybeActivateExamModeFocusTracking() {
  if (live.player.mode !== 'assignment') return;
  const state = live.player.assignment?.state;
  const examOn = !!state?.attempt?.assignment?.examMode;
  const open = !state?.attempt?.submitted && !live.player.assignment?.reviewMode;
  if (!examOn || !open) return;

  // Sync the visible counter with the server-tracked total whenever state arrives
  // (handles resumed attempts that already accumulated focus losses).
  const serverCount = Math.max(0, Math.round(Number(state?.attempt?.focusEventsCount || 0)));
  if (serverCount > examFocus.count) examFocus.count = serverCount;
  updateExamFocusCountBadge();

  if (examFocus.listenersAttached) return;
  document.addEventListener('visibilitychange', onExamFocusVisibilityChange);
  window.addEventListener('blur', onExamFocusBlur);
  document.addEventListener('fullscreenchange', onExamFullscreenChange);
  examFocus.listenersAttached = true;
}

function onExamFullscreenChange() {
  // Only treat exits as a focus-loss event — entering fullscreen is fine.
  if (document.fullscreenElement) return;
  // Exiting fullscreen *from an embedded video* (the student opened the video's own
  // fullscreen, then closed it) hands focus back to the in-page iframe/video — the
  // tab stays visible and they never left. Same guard as onExamFocusBlur; a real
  // leave still trips visibilitychange. Defer a tick so activeElement settles.
  setTimeout(() => {
    if (examFocus.blurAt != null) return; // visibilitychange already handled it
    const tag = document.activeElement?.tagName;
    if (!document.hidden && (tag === 'IFRAME' || tag === 'VIDEO')) return;
    handleExamFocusLost();
  }, 0);
}

// Live, Cup and assignments go fullscreen on the student's first click or key
// press once they're in (the same idea as Classroom Screen's relaxed mode): no
// pill, no prompt, and the click still does what it was for. Only once — if
// they leave fullscreen, that's their choice. Exam-mode assignments enforce
// fullscreen their own way, and the teacher's Live preview tab is left alone.
function armFirstInteractionFullscreen() {
  const preview = new URLSearchParams(window.location.search || '').get('autojoin') === '1';
  if (preview) return;
  const inGame = () => {
    const p = live.player;
    if (p.mode === 'assignment') {
      return !!p.assignment.attemptId && !p.assignment.state?.attempt?.assignment?.examMode;
    }
    return !!p.token || document.body.classList.contains('arena-mode');
  };
  const disarm = () => {
    document.removeEventListener('pointerdown', onFirst, true);
    document.removeEventListener('keydown', onFirst, true);
  };
  function onFirst(e) {
    if (document.fullscreenElement) { disarm(); return; }
    if (e.type === 'keydown' && (e.key === 'Escape' || ['Shift', 'Control', 'Alt', 'Meta', 'Tab'].includes(e.key))) return;
    if (!inGame()) return;
    disarm();
    requestExamFullscreen();
  }
  document.addEventListener('pointerdown', onFirst, true);
  document.addEventListener('keydown', onFirst, true);
}

function requestExamFullscreen() {
  // Best-effort: must be called from a user-gesture handler. Silently no-ops on
  // platforms that block the request (iOS Safari, some embedded webviews).
  try {
    const el = document.documentElement;
    const req = el.requestFullscreen || el.webkitRequestFullscreen || el.mozRequestFullScreen;
    if (!req) return;
    const p = req.call(el);
    if (p && typeof p.catch === 'function') p.catch(() => { });
  } catch { }
}

async function maybeShowExamModeNoticeBeforeRender() {
  if (live.player.mode !== 'assignment') return;
  const state = live.player.assignment?.state;
  const examOn = !!state?.attempt?.assignment?.examMode;
  if (!examOn) return;
  if (state?.attempt?.submitted || live.player.assignment?.reviewMode) return;

  const code = String(live.player.assignment?.code || '').trim();
  if (!code) return;

  // If a notice is currently on screen, every concurrent caller must wait on
  // the same dismissal promise — otherwise the 5s polling loop short-circuits
  // past the gate and triggers a render + audio behind the still-open dialog.
  if (examFocus.noticePromise) {
    await examFocus.noticePromise;
    return;
  }

  if (examFocus.noticeShownForCode === code) return; // already dismissed earlier

  examFocus.noticeShownForCode = code;
  examFocus.noticePromise = showExamFocusStartNotice().finally(() => {
    examFocus.noticePromise = null;
  });
  await examFocus.noticePromise;
}

function showExamFocusStartNotice() {
  return new Promise((resolve) => {
    if (document.getElementById('examFocusStartNotice')) { resolve(); return; }

  const overlay = document.createElement('div');
  overlay.id = 'examFocusStartNotice';
  overlay.style.cssText = [
    'position:fixed',
    'inset:0',
    'z-index:99998',
    'background:rgba(10,12,18,0.65)',
    'backdrop-filter:blur(3px)',
    '-webkit-backdrop-filter:blur(3px)',
    'display:flex',
    'align-items:center',
    'justify-content:center',
    'padding:20px',
  ].join(';');

  const card = document.createElement('div');
  card.style.cssText = [
    'max-width:460px',
    'width:100%',
    'background:rgba(20,24,34,0.97)',
    'border:1px solid rgba(120,180,255,0.4)',
    'border-radius:12px',
    'padding:22px 26px',
    'color:#fff',
    'text-align:left',
    'box-shadow:0 10px 40px rgba(0,0,0,0.5)',
  ].join(';');
  card.innerHTML = `
    <div style="display:flex; align-items:center; gap:10px; margin-bottom:10px;">
      <span style="font-size:26px; line-height:1;">👀</span>
      <strong style="font-size:1.1rem;">${t('Please stay on this page')}</strong>
    </div>
    <p style="margin:0 0 16px 0; font-size:0.95rem; line-height:1.45; opacity:0.92;">
      ${t('Your teacher can see if you leave this page.')}
    </p>
    <div style="display:flex; justify-content:flex-end;">
      <button type="button" id="examFocusStartOk" class="btn" style="background:#3b82f6; color:white; border:none; padding:8px 16px; border-radius:8px; font-weight:600; cursor:pointer;">
        ${t("OK, I'm ready")}
      </button>
    </div>
  `;

    overlay.appendChild(card);
    document.body.appendChild(overlay);

    const dismiss = () => { overlay.remove(); resolve(); };
    card.querySelector('#examFocusStartOk')?.addEventListener('click', () => {
      // Button click is a user gesture — fullscreen request is allowed here.
      requestExamFullscreen();
      dismiss();
    });
    // Escape key also dismisses (but cannot trigger fullscreen — Esc *exits* it).
    document.addEventListener('keydown', function escClose(e) {
      if (e.key === 'Escape') {
        document.removeEventListener('keydown', escClose);
        dismiss();
      }
    });
  });
}

function updateExamFocusCountBadge() {
  const n = examFocus.count;
  if (!examFocus.countBadgeEl) {
    if (n <= 0) return;
    const badge = document.createElement('div');
    badge.id = 'examFocusCountBadge';
    badge.title = t('Each time you leave this tab is recorded for your teacher.');
    badge.style.cssText = [
      'position:fixed',
      'top:10px',
      'right:10px',
      'z-index:9000',
      'background:rgba(245,158,11,0.95)',
      'color:#1f2937',
      'font-weight:700',
      'font-size:0.78rem',
      'padding:4px 10px',
      'border-radius:999px',
      'box-shadow:0 2px 8px rgba(0,0,0,0.25)',
      'pointer-events:auto',
    ].join(';');
    document.body.appendChild(badge);
    examFocus.countBadgeEl = badge;
  }
  examFocus.countBadgeEl.textContent = t('⚠ Left tab {n}×', { n });
  examFocus.countBadgeEl.style.display = n > 0 ? 'block' : 'none';
}

function onExamFocusVisibilityChange() {
  if (document.hidden) handleExamFocusLost();
}

function onExamFocusBlur() {
  // Clicking Play on an embedded video (YouTube/Vimeo iframe) moves focus *into* the
  // iframe, firing window 'blur' even though the student is still on the page.
  // document.hasFocus() stays true while focus is anywhere inside our page — including
  // a child iframe — and only goes false when focus leaves the window entirely:
  // another app, another tab, or a different virtual desktop (the four-finger swipe).
  // So it cleanly separates "clicked into the video" (stay) from a real leave (count),
  // even when the desktop switch doesn't flip document.hidden. Defer one tick so focus
  // settles before we read it; a real leave also trips visibilitychange, handled below.
  setTimeout(() => {
    if (examFocus.blurAt != null) return; // visibilitychange already handled it
    if (document.hasFocus()) return; // focus is still inside our page (e.g. video iframe)
    handleExamFocusLost();
  }, 0);
}

function handleExamFocusLost() {
  // Ignore once student has submitted, entered review, or switched into a
  // non-exam-mode assignment in the same browser session.
  const state = live.player.assignment?.state;
  if (!state) return;
  if (!state?.attempt?.assignment?.examMode) return;
  if (state?.attempt?.submitted || live.player.assignment?.reviewMode) return;
  if (examFocus.blurAt != null) return; // already in lost state

  examFocus.blurAt = Date.now();
  examFocus.count = (Number(examFocus.count) || 0) + 1;
  updateExamFocusCountBadge();
  try { stopAssignmentQuestionAudioPlayback(); } catch { }
  showExamFocusOverlay();
}

function showExamFocusOverlay() {
  // The local counter is incremented when we enter the lost-focus state, so the
  // overlay text reflects the trip the student is currently on.
  const n = examFocus.count;
  const numHtml = `<span style="color:#f87171; font-size:1.15em; font-weight:800;">${n}</span>`;
  const suffix = n === 1 ? t('time') : t('times');
  const timesHtml = t("You've left this page {num} {unit} so far.", { num: numHtml, unit: suffix });

  if (examFocus.overlayEl) {
    examFocus.overlayEl.classList.remove('hidden');
    examFocus.overlayEl.style.display = 'flex';
    const countEl = examFocus.overlayEl.querySelector('[data-exam-count]');
    if (countEl) countEl.innerHTML = timesHtml;
    return;
  }
  const overlay = document.createElement('div');
  overlay.id = 'examFocusOverlay';
  overlay.style.cssText = [
    'position:fixed',
    'inset:0',
    'z-index:99999',
    'background:rgba(10,12,18,0.78)',
    'backdrop-filter:blur(4px)',
    '-webkit-backdrop-filter:blur(4px)',
    'display:flex',
    'align-items:center',
    'justify-content:center',
    'cursor:pointer',
  ].join(';');

  const card = document.createElement('div');
  card.style.cssText = [
    'max-width:420px',
    'background:rgba(20,24,34,0.95)',
    'border:1px solid rgba(255,200,80,0.5)',
    'border-radius:12px',
    'padding:20px 24px',
    'color:#fff',
    'text-align:center',
    'box-shadow:0 10px 40px rgba(0,0,0,0.5)',
  ].join(';');
  card.innerHTML = `
    <div style="font-size:34px; line-height:1; margin-bottom:8px;">⚠️</div>
    <div style="font-weight:700; font-size:1.05rem; margin-bottom:6px;">${t('Quiz paused')}</div>
    <div style="font-size:0.9rem; opacity:0.85; margin-bottom:8px;">${t('You left this page. Your teacher will see this on your results.')}</div>
    <div data-exam-count style="font-size:0.85rem; opacity:0.95; color:#fbbf24; margin-bottom:14px; font-weight:600;">${timesHtml}</div>
    <div style="font-size:0.8rem; opacity:0.6;">${t('Click anywhere to resume')}</div>
  `;

  overlay.appendChild(card);
  overlay.addEventListener('click', resumeFromExamFocusOverlay);
  document.body.appendChild(overlay);
  examFocus.overlayEl = overlay;
}

function resumeFromExamFocusOverlay() {
  // The click is a user gesture, so this is our chance to put the page back
  // into fullscreen if the student exited it.
  if (!document.fullscreenElement) requestExamFullscreen();

  const startedAt = examFocus.blurAt;
  examFocus.blurAt = null;
  if (examFocus.overlayEl) {
    examFocus.overlayEl.classList.add('hidden');
    examFocus.overlayEl.style.display = 'none';
  }
  if (!startedAt) return;

  const durationMs = Math.max(0, Date.now() - startedAt);
  const code = String(live.player.assignment?.code || '').trim();
  const attemptId = String(live.player.assignment?.attemptId || '').trim();
  if (!code || !attemptId) return;

  api('/api/assignment/focus-event', {
    method: 'POST',
    body: { code, attemptId, startedAt, durationMs },
  }).catch((err) => console.warn('focus-event log failed:', err?.message));
}

// Wakes the sound output before a question's audio. After a quiet spell a
// projector (HDMI), Bluetooth headphones or a Chromebook's power saving take
// a moment to start, and the first syllable of the voice was lost (a replay,
// with the output awake, was whole). AUDIO_WAKE_MS of silence plays first; it
// never holds the clip up for more than a moment. Identical in app.js and play.js.
const AUDIO_WAKE_MS = 300;
let audioWakeUrl = '';
function wakeAudioOutput() {
  if (!audioWakeUrl) {
    // A WAV of silence: 8 kHz, 16-bit, mono.
    const rate = 8000;
    const size = Math.round(rate * AUDIO_WAKE_MS / 1000) * 2;
    const bytes = new Uint8Array(44 + size);
    const view = new DataView(bytes.buffer);
    [...'RIFF'].forEach((c, i) => { bytes[i] = c.charCodeAt(0); });
    view.setUint32(4, 36 + size, true);
    [...'WAVEfmt '].forEach((c, i) => { bytes[8 + i] = c.charCodeAt(0); });
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, rate, true);
    view.setUint32(28, rate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    [...'data'].forEach((c, i) => { bytes[36 + i] = c.charCodeAt(0); });
    view.setUint32(40, size, true);
    audioWakeUrl = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
  }
  return new Promise((resolve) => {
    const silence = new Audio(audioWakeUrl);
    silence.addEventListener('ended', () => resolve(), { once: true });
    silence.addEventListener('error', () => resolve(), { once: true });
    silence.play().catch(() => resolve());
    setTimeout(resolve, AUDIO_WAKE_MS + 400);
  });
}

async function playAssignmentQuestionAudio(question, opts = {}) {
  if (!hasAssignmentQuestionAudio(question)) return false;

  const audioKey = String(opts?.audioKey || '');
  if (opts?.preserveAmbient) {
    pauseAssignmentAnsweringAmbient();
  } else {
    stopAllAssignmentAmbient();
  }
  stopAssignmentQuestionAudioPlayback();

  // Captured after our own entry-stop above: any later stop (answer saved,
  // second replay click, exam blur) bumps the generation and we abort.
  const gen = assignmentQuestionAudioStopGen;
  const aborted = () => gen !== assignmentQuestionAudioStopGen;

  await wakeAudioOutput();
  if (aborted()) return 'aborted';

  const playAudioEl = (audioEl) => new Promise((resolve) => {
    activeAssignmentQuestionAudioEl = audioEl;
    setAssignmentAudioPlayingUi(true);
    let earlyHideTimer = null;
    const clearEarlyHide = () => {
      if (earlyHideTimer) { clearTimeout(earlyHideTimer); earlyHideTimer = null; }
    };
    let settled = false;
    const onFinish = (ok) => {
      if (settled) return;
      settled = true;
      clearEarlyHide();
      if (activeAssignmentQuestionAudioFinish === onFinish) activeAssignmentQuestionAudioFinish = null;
      if (activeAssignmentQuestionAudioEl === audioEl) activeAssignmentQuestionAudioEl = null;
      setAssignmentAudioPlayingUi(false);
      resolve(ok);
    };
    activeAssignmentQuestionAudioFinish = onFinish;
    audioEl.addEventListener('loadedmetadata', () => {
      const dur = audioEl.duration;
      if (!Number.isFinite(dur) || dur <= 0.7) return;
      clearEarlyHide();
      earlyHideTimer = setTimeout(() => {
        if (activeAssignmentQuestionAudioEl === audioEl) hideAssignmentAudioBarsEarly();
      }, Math.max(0, (dur - 0.7) * 1000));
    }, { once: true });
    audioEl.addEventListener('ended', () => onFinish(true), { once: true });
    audioEl.addEventListener('error', () => onFinish(false), { once: true });
    audioEl.play().catch(() => onFinish(false));
  });

  if (question.audioMode === 'file' && question.audioData) {
    let audioUrl = question.audioData;
    if (!audioUrl.startsWith('http') && !audioUrl.startsWith('data:')) {
      const base = loadBackendUrl() || DEFAULT_BACKEND_URL;
      audioUrl = `${base}/api/media/${audioUrl}`;
    }
    let ok = false;
    try { ok = await playAudioEl(new Audio(audioUrl)); } catch { ok = false; }
    if (ok) return true;
    if (aborted()) return 'aborted';
    // File missing/undecodable: the question text is never read in its place.
    // The teacher chose this file, and reading the question in a voice they
    // never picked (a No audio quiz has none) is the worse surprise. Only a
    // script written for it is read: an old assignment stored its read-aloud
    // as a generated file with the script beside it (a file question
    // published now carries no script).
    if (!String(question.audioText || '').trim()) return false;
  }

  const text = questionSpeechText(question);
  if (!text) {
    return false;
  }

  // Prefer the pre-rendered R2 cache (instant, survives Edge cold-starts). Students
  // can't synthesize/store, so on a miss we just fall through to live Edge TTS.
  // A key from before gaps were pauses holds "underscore underscore": the clip is made live instead.
  const ttsKey = String(question.ttsAudioKey || '').trim();
  if (ttsKey && !(TTS_GAP.test(text) && !ttsKey.includes('tts/gap1-'))) {
    const cb = loadBackendUrl() || DEFAULT_BACKEND_URL;
    const cacheUrl = (ttsKey.startsWith('http')) ? ttsKey : `${cb}/api/media/${ttsKey}`;
    try {
      if (await playAudioEl(new Audio(cacheUrl))) return true;
    } catch { /* fall through to live Edge synthesis */ }
    if (aborted()) return 'aborted';
  }

  try {
    const base = normalizeBackendUrl(loadBackendUrl()) || DEFAULT_BACKEND_URL;
    const voice = question.language?.includes('Neural')
      ? question.language
      : ((question.language || 'en-US').replace('-Wave', '') + '-JennyNeural');
    const key = `${voice}::${text}`;
    let audioUrl = studentEdgeTtsCache.get(key);
    if (!audioUrl) {
      const res = await fetch(`${base}/api/tts/edge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voice }),
      });
      if (!res.ok) throw new Error(`Edge TTS failed (${res.status})`);
      const blob = await res.blob();
      audioUrl = URL.createObjectURL(blob);
      studentEdgeTtsCache.set(key, audioUrl);
    }
    if (aborted()) return 'aborted';
    const played = await playAudioEl(new Audio(audioUrl));
    if (aborted()) return 'aborted';
    // A clip the browser would not play goes to the browser's own voice below.
    if (!played) throw new Error('Edge TTS playback failed');
    return true;
  } catch {
    if (aborted()) return 'aborted';
    if (!('speechSynthesis' in window)) {
      return false;
    }
    try {
      setAssignmentAudioPlayingUi(true);
      const ok = await new Promise((resolve) => {
        let settled = false;
        const finish = (result) => {
          if (settled) return;
          settled = true;
          if (activeAssignmentQuestionAudioFinish === finish) activeAssignmentQuestionAudioFinish = null;
          if (!aborted()) setAssignmentAudioPlayingUi(false);
          resolve(result);
        };
        activeAssignmentQuestionAudioFinish = finish;
        speakTtsSegmentsInBrowser(text, question.language || 'en-US').then(finish, () => finish(false));
      });
      return aborted() ? 'aborted' : ok;
    } catch {
      setAssignmentAudioPlayingUi(false);
      return false;
    }
  }
}

async function playAssignmentQuestionVideo(question) {
  const media = normalizeAssignmentQuestionMedia(question?.media);
  if (media.kind !== 'video' || media.provider !== 'direct' || !media.url) return true;
  return await new Promise((resolve) => {
    const v = document.createElement('video');
    v.src = media.url;
    v.onloadedmetadata = () => {
      v.currentTime = media.startAt || 0;
      v.play().catch(() => resolve(false));
    };
    v.ontimeupdate = () => {
      if (media.endAt != null && v.currentTime >= media.endAt) {
        v.pause(); resolve(true);
      }
    };
    v.onended = () => resolve(true);
    v.onerror = () => resolve(false);
  });
}

async function runAssignmentQuestionMediaSequence(question, audioKey) {
  // A recording already running (Record pressed before the prompt audio got
  // going) owns the audio channel — playing over it can cut the mic off.
  if (_voiceRecordRecorder && _voiceRecordRecorder.state === 'recording') return;
  const audioResult = await playAssignmentQuestionAudio(question, { audioKey });
  // Playback was deliberately stopped mid-play (answer saved, replay clicked,
  // exam blur). Whoever stopped it owns what happens next — don't proceed to
  // the video or start ambient.
  if (audioResult === 'aborted') return;
  await playAssignmentQuestionVideo(question);
  const s = live.player.assignment.state;
  const attempt = s?.attempt;
  if (live.player.mode !== 'assignment') return;
  if (!attempt || attempt.submitted) return;
  if (audioKey && audioKey !== lastAssignmentAudioKey) return;

  // Answered while the prompt audio was still playing (instant feedback) —
  // the question is now revealed, so don't start ambient over the verdict.
  const qIdx = Number(live.player.assignment.currentIndex || 0);
  const answeredNow = Array.isArray(attempt.answeredQIndexes)
    && attempt.answeredQIndexes.map(Number).includes(qIdx);
  if (answeredNow && String(attempt.assignment?.feedbackMode || '') === 'instant') return;

  // A manual replay owns the audio channel right now — its own resume
  // callback restarts ambient when it ends, so don't layer ambient under it.
  if (_assignmentAudioPlaying || activeAssignmentQuestionAudioEl) return;
  // Recording in progress — its onstop resumes ambient when the take ends.
  if (_voiceRecordRecorder && _voiceRecordRecorder.state === 'recording') return;

  playAssignmentSfx('answering');
}

// User-controlled mute for ambient/game music (answering loop, final.mp3).
// Question audio (`playAssignmentQuestionAudio`) is intentionally not gated —
// the student still needs to hear question prompts.
const MUSIC_MUTE_KEY = 'pinplay.assignmentMusicMuted';
let assignmentMusicMuted = (() => {
  try { return localStorage.getItem(MUSIC_MUTE_KEY) === '1'; } catch { return false; }
})();

function refreshMuteMusicBtnUi() {
  if (!muteMusicBtn) return;
  const emoji = assignmentMusicMuted ? '🔇' : '🎵';
  muteMusicBtn.innerHTML =
    '<span class="audio-eq audio-eq-inline">' +
      '<span class="ring r1"></span><span class="ring r2"></span><span class="ring r3"></span>' +
      `<span class="emoji">${emoji}</span>` +
    '</span>';
  muteMusicBtn.setAttribute('aria-pressed', assignmentMusicMuted ? 'true' : 'false');
  muteMusicBtn.title = assignmentMusicMuted ? 'Unmute music' : 'Mute music';
  muteMusicBtn.setAttribute('aria-label', muteMusicBtn.title);
  updateMuteMusicPlayingState();
}

// Toggle the pulsing-rings effect on the mute button so it visually identifies
// itself as the control for the currently-playing ambient track, mirroring the
// 🎧 indicator next to question audio.
function updateMuteMusicPlayingState() {
  if (!muteMusicBtn) return;
  if (assignmentMusicMuted) {
    muteMusicBtn.classList.remove('audio-playing');
    return;
  }
  const tracks = [
    assignmentAmbient.hall,
    assignmentAmbient.final,
    ...(assignmentAmbient.answering || []),
  ];
  const anyPlaying = tracks.some((a) => a && !a.paused && !a.ended);
  muteMusicBtn.classList.toggle('audio-playing', anyPlaying);
}

function setAssignmentMusicMuted(muted) {
  assignmentMusicMuted = !!muted;
  try { localStorage.setItem(MUSIC_MUTE_KEY, assignmentMusicMuted ? '1' : '0'); } catch { }
  if (assignmentMusicMuted) {
    // Pause (not stop) the answering track so the same position is kept for unmute.
    pauseAssignmentAnsweringAmbient();
    // Stop hall/final which are not resumable mid-play.
    try {
      if (assignmentAmbient.hall) { assignmentAmbient.hall.pause(); assignmentAmbient.hall.currentTime = 0; }
      if (assignmentAmbient.final) { assignmentAmbient.final.pause(); assignmentAmbient.final.currentTime = 0; }
    } catch { }
  } else {
    // Unmute — resume the same answering track from where it was paused.
    resumeAssignmentAnsweringAmbient();
  }
  refreshMuteMusicBtnUi();
}

function initMuteMusicBtn() {
  refreshMuteMusicBtnUi();
  if (!muteMusicBtn) return;
  muteMusicBtn.addEventListener('click', () => setAssignmentMusicMuted(!assignmentMusicMuted));
}

function isExamModeAssignment() {
  return live.player.mode === 'assignment' && !!live.player.assignment?.state?.attempt?.assignment?.examMode;
}

function playAssignmentSfx(name) {
  // User has muted ambient/game music. Question audio is handled in
  // `playAssignmentQuestionAudio` and stays audible.
  if (assignmentMusicMuted) return;
  if (name === 'answering' && (isExamModeAssignment() || listeningSheet.el)) return;
  try {
    // Stop any currently playing ambient first
    stopAllAssignmentAmbient();
    if (name === 'answering') {
      // Use pre-selected track for current question
      if (currentAnsweringIdx < 0) pickNewAnsweringTrack();
      const a = assignmentAmbient.answering[currentAnsweringIdx];
      if (a) { a.currentTime = 0; a.play().catch(() => { }); }
    } else {
      const a = assignmentAmbient[name];
      if (a) { a.currentTime = 0; a.play().catch(() => { }); }
    }
  } catch { }
}

function pickNewAnsweringTrack() {
  currentAnsweringIdx = Math.floor(Math.random() * assignmentAmbient.answering.length);
}

// Shuffle-bag picker for the verdict stingers. Uniform random draws on a
// small pool repeat constantly (same clip twice in a row 25% of the time on
// 4 clips), which students perceive as "always the same sound". Instead each
// pool plays through in full, in a random order, before any clip repeats —
// and a fresh bag never leads with the clip that just played.
const verdictClipBags = { correct: [], incorrect: [] };
const verdictLastClipIdx = { correct: -1, incorrect: -1 };
function nextVerdictClip(correct) {
  const key = correct ? 'correct' : 'incorrect';
  const pool = correct ? assignmentAmbient.verdictCorrect : assignmentAmbient.verdictIncorrect;
  if (!pool || !pool.length) return null;
  let bag = verdictClipBags[key];
  if (!bag.length) {
    bag = pool.map((_, i) => i);
    // Fisher–Yates shuffle
    for (let i = bag.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
    // Clips are drawn from the end — if the fresh bag would lead with the
    // clip that just played, swap it deeper into the bag.
    if (bag.length > 1 && bag[bag.length - 1] === verdictLastClipIdx[key]) {
      [bag[0], bag[bag.length - 1]] = [bag[bag.length - 1], bag[0]];
    }
    verdictClipBags[key] = bag;
  }
  const idx = bag.pop();
  verdictLastClipIdx[key] = idx;
  return pool[idx] || null;
}

// Instant-feedback verdict: short sound stinger + full-screen flash/badge.
// Called once at the moment an answer is graded (save or retake submit) —
// never from render paths, so navigating back to an answered question
// doesn't replay it. Feedback sounds stay audible when music is muted; motion respects
// prefers-reduced-motion (the HUD text + answer highlights already convey
// the verdict, so the overlay is purely celebratory).
function playVerdictFx(correct) {
  try {
    const a = nextVerdictClip(correct);
    if (a) { a.currentTime = 0; a.play().catch(() => { }); }
  } catch { }

  try {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    document.getElementById('verdictFxOverlay')?.remove();
    const overlay = document.createElement('div');
    overlay.id = 'verdictFxOverlay';
    overlay.className = `verdict-fx ${correct ? 'correct' : 'incorrect'}`;
    overlay.setAttribute('aria-hidden', 'true');

    const badge = document.createElement('div');
    badge.className = 'verdict-fx-badge';
    badge.innerHTML = correct
      ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path class="verdict-fx-path" d="M4.5 12.5l5 5L19.5 7"/></svg>'
      : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path class="verdict-fx-path" d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>';
    overlay.appendChild(badge);

    document.body.appendChild(overlay);
    setTimeout(() => overlay.remove(), 1100);

    if (!correct) {
      const card = joinQuestionWrap || joinCardEl;
      if (card) {
        card.classList.remove('verdict-shake');
        // Force reflow so back-to-back wrong answers restart the animation.
        void card.offsetWidth;
        card.classList.add('verdict-shake');
        setTimeout(() => card.classList.remove('verdict-shake'), 600);
      }
    }
  } catch { }
}

// Browsers (esp. iOS Safari) only allow Audio.play() inside a user gesture.
// `joinLiveGame` -> `startAssignmentAttempt` chains several awaits before the
// first ambient .play() is called, which breaks the gesture link and the
// .play() promise rejects silently. This warmup runs fully synchronously
// inside the click handler — play() then pause() on each track within the
// same tick — to register the user-activation flag on every Audio element.
// We restore volume synchronously so a later .play() can never find the
// element in a half-muted state from a still-pending unlock promise.
let assignmentAmbientUnlocked = false;
function unlockAssignmentAmbient() {
  if (assignmentAmbientUnlocked) return;
  const all = [
    assignmentAmbient.hall,
    assignmentAmbient.final,
    ...(assignmentAmbient.answering || []),
    ...(assignmentAmbient.verdictCorrect || []),
    ...(assignmentAmbient.verdictIncorrect || []),
  ].filter(Boolean);
  if (!all.length) return;
  all.forEach((a) => {
    try {
      const prevVolume = a.volume;
      a.volume = 0;
      const p = a.play();
      a.pause();
      a.currentTime = 0;
      a.volume = prevVolume;
      if (p && typeof p.catch === 'function') p.catch(() => { });
    } catch { }
  });
  assignmentAmbientUnlocked = true;
}

// Soft-pause the current answering track (no currentTime reset) so a mic
// recording can run without the loop bleeding in. Pair with
// resumeAssignmentAnsweringAmbient to continue from the same spot, matching
// live mode's stopFx/resumeFx semantics.
function pauseAssignmentAnsweringAmbient() {
  try {
    if (currentAnsweringIdx < 0) return;
    const a = assignmentAmbient.answering[currentAnsweringIdx];
    if (a) a.pause();
  } catch { }
}

// Opening the mic (voice_record / voice_text) stops the question audio —
// playing, loading, or still queued for autoplay — and pauses ambient.
function silenceAssignmentAudioForMic() {
  if (live.player.mode !== 'assignment') return;
  pauseAssignmentAnsweringAmbient();
  cancelPendingAssignmentQuestionAutoplay();
  stopAssignmentQuestionAudioPlayback();
}

// Resume the answering ambient after a mic-driven pause (voice_record /
// voice_text). Guarded so we don't restart if the student has already left
// the question, submitted, or while the question's prompt audio is still
// playing.
function resumeAssignmentAnsweringAmbient() {
  if (live.player.mode !== 'assignment') return;
  if (assignmentMusicMuted || isExamModeAssignment()) return;
  // Held during an instant-feedback reveal: when a save interrupts a replay,
  // the replay's resume callback fires immediately — before the fresh state
  // (with the question now marked answered) has loaded — and must not restart
  // ambient over the verdict. Cleared when the next question renders.
  if (live.player.assignment?.suppressAmbientResume) return;
  // A listening sheet is open: its recording is the only sound.
  if (listeningSheet.el) return;
  const s = live.player.assignment?.state;
  const attempt = s?.attempt;
  if (!attempt || attempt.submitted) return;
  if (_assignmentAudioPlaying) return;
  if (_voiceRecordRecorder && _voiceRecordRecorder.state === 'recording') return;
  try {
    if (currentAnsweringIdx < 0) { playAssignmentSfx('answering'); return; }
    const a = assignmentAmbient.answering[currentAnsweringIdx];
    if (a) a.play().catch(() => { });
  } catch { }
}

function ensureTimerProgressBar(cardEl, id) {
  if (!cardEl) return null;
  let bar = cardEl.querySelector(`[data-timer-bar="${id}"]`);
  if (!bar) {
    bar = document.createElement('div');
    bar.className = 'timer-progress-bar';
    bar.dataset.timerBar = id;
    const fill = document.createElement('div');
    fill.className = 'timer-progress-fill';
    bar.appendChild(fill);
    cardEl.prepend(bar);
  }
  return bar.querySelector('.timer-progress-fill');
}

function normalizeBackendUrl(url) {
  if (!url) return '';
  try {
    const u = new URL(url);
    if (!['http:', 'https:'].includes(u.protocol)) return '';
    return u.origin;
  } catch {
    return '';
  }
}

// Edge TTS cache for student UI
const studentEdgeTtsCache = new Map();

// Bilingual question audio (BILINGUAL_TTS_PLAN.md): "[ca] Escolta. [en] She has
// lived here." switches the voice at each tag. A tag is a two-letter language
// code or an Edge voice id; text before the first tag keeps the question's own
// voice, and so does a tag of that voice's language. Identical in app.js,
// play.js and worker.js.
const TTS_TAG_VOICES = {
  en: 'en-US-AriaNeural', ca: 'ca-ES-JoanaNeural', fr: 'fr-FR-DeniseNeural', es: 'es-ES-ElviraNeural',
  de: 'de-DE-KatjaNeural', it: 'it-IT-ElsaNeural', pt: 'pt-PT-RaquelNeural', nl: 'nl-NL-ColetteNeural',
};

// A gap in a sentence ("it ___ wet", or []) is not read out: the text is cut
// there and the piece after it is marked `gap`, where the server leaves a
// pause. Punctuation alone beside a gap closes the piece before it.
const TTS_GAP = /__+|\[\s*\]/;

function splitTtsSegments(text, voice) {
  const base = String(voice || '').trim() || 'en-US-AriaNeural';
  const src = String(text || '');
  const tag = /\[([a-z]{2}(?:-[a-z]{2}-[a-z]+neural)?)\]/gi;
  const out = [];
  const push = (part, v) => {
    let said = false;
    part.split(new RegExp(TTS_GAP.source, 'g')).forEach((piece, i, pieces) => {
      const s = piece.replace(/\s+/g, ' ').trim();
      if (!s) return;
      if (pieces.length > 1 && !/[\p{L}\p{N}]/u.test(s)) {
        if (said) out[out.length - 1].text += s;
        return;
      }
      out.push(said ? { text: s, voice: v, gap: true } : { text: s, voice: v });
      said = true;
    });
  };
  let current = base;
  let last = 0;
  let m;
  while ((m = tag.exec(src))) {
    push(src.slice(last, m.index), current);
    if (/neural$/i.test(m[1])) {
      current = m[1];
    } else {
      const lang = m[1].toLowerCase();
      current = base.toLowerCase().startsWith(`${lang}-`) ? base : (TTS_TAG_VOICES[lang] || base);
    }
    last = m.index + m[0].length;
  }
  push(src.slice(last), current);
  return out;
}

// The browser's own voices as the last resort: one utterance per tagged
// segment, queued in order, each in its language. Resolves when the last ends.
function speakTtsSegmentsInBrowser(text, voice) {
  return new Promise((resolve) => {
    if (!('speechSynthesis' in window)) return resolve(false);
    const segments = splitTtsSegments(text, voice);
    if (!segments.length) return resolve(false);
    try {
      window.speechSynthesis.cancel();
      segments.forEach((seg, i) => {
        const utterance = new SpeechSynthesisUtterance(seg.text);
        utterance.lang = (seg.voice.match(/^[a-z]{2}-[A-Za-z]{2}/) || [seg.voice])[0];
        if (i === segments.length - 1) {
          utterance.addEventListener('end', () => resolve(true), { once: true });
          utterance.addEventListener('error', () => resolve(false), { once: true });
        }
        window.speechSynthesis.speak(utterance);
      });
    } catch {
      resolve(false);
    }
  });
}

// --- Spelling Bee (audio-first spelling game) -----------------------------
// The interactive engine + UI lives in spellingbee.js (window.SpellingBee). We
// just host it: feed it our Edge-TTS player (sharing studentEdgeTtsCache) and
// stash the live controller so readJoinAnswer can read the round result.
let _spellingBeeController = null;
// True while an interactive Spelling Bee round owns the Enter key (it captures
// keydown for word submit/advance). The host "Save answer ↵" button can't fire
// then, so we hide its keycap to keep the ↵ hint meaningful — see renderPlayerState.
let _spellingBeeRoundActive = false;
// Unsaved in-progress rounds, keyed by question index, so the student can arrow-
// navigate away and back without losing work. CLIENT-ONLY (no server write → zero
// DO/R2 quota, no cleanup path); lives for the page session and is cleared at the
// start of each attempt to avoid bleeding across attempts.
const _spellingBeeProgress = new Map();
let _spellingBeeProgressIndex = null;
const _spellingBeeTtsPlayer = () => window.SpellingBee && window.SpellingBee.makeEdgeTtsPlayer({
  cache: studentEdgeTtsCache,
  getBackendUrl: () => loadBackendUrl() || DEFAULT_BACKEND_URL,
});

function renderSpellingBee(container, question) {
  _spellingBeeController = null;
  _spellingBeeRoundActive = false;
  _spellingBeeProgressIndex = null;
  if (!window.SpellingBee) {
    const p = document.createElement('p');
    p.className = 'small';
    p.textContent = t('Spelling Bee could not load.');
    container.appendChild(p);
    return;
  }
  const currentIndex = live.player.assignment.currentIndex;
  const reviewMode = !!live.player.assignment.reviewMode;
  const rawAnswers = live.player.assignment.state?.attempt?.answersByQ || {};
  const answerObj = rawAnswers[String(currentIndex)];
  const savedResult = (answerObj && answerObj.answer && typeof answerObj.answer === 'object'
    && Array.isArray(answerObj.answer.words)) ? answerObj.answer : null;

  // Resume an unsaved round the student left when arrow-navigating away (skipped
  // in review mode, which renders the saved summary instead).
  _spellingBeeProgressIndex = currentIndex;
  const resumeState = reviewMode ? undefined : _spellingBeeProgress.get(currentIndex);

  // A locked question (instant feedback already saved, or attempt submitted)
  // must never come back as a playable round — it would recapture Enter and
  // strand the Continue button. A finished round still restores its final view
  // via the resume snapshot; without one (page reload, or the round was
  // abandoned via "Show answer?"), fall back to the read-only summary.
  const attemptInfo = live.player.assignment.state?.attempt;
  const answerLocked = !!savedResult
    && (String(attemptInfo?.assignment?.feedbackMode || '') === 'instant' || !!attemptInfo?.submitted);
  const summaryMode = (reviewMode && !!savedResult)
    || (answerLocked && !(resumeState && resumeState.roundDone));

  // The summary is static (no Enter capture); the interactive round owns Enter,
  // so suppress the host button's duplicate ↵ for its duration.
  _spellingBeeRoundActive = !summaryMode;

  // Duck the ambient/background loop while a word plays and resume after — same
  // behaviour as the standard question audio (mirrors the 🎧 replay path).
  const basePlayer = _spellingBeeTtsPlayer();
  const playWord = basePlayer
    ? (text, v) => {
      pauseAssignmentAnsweringAmbient();
      return Promise.resolve(basePlayer(text, v)).finally(() => resumeAssignmentAnsweringAmbient());
    }
    : undefined;

  _spellingBeeController = window.SpellingBee.render(container, question, {
    t,
    voice: question.language || 'en-US',
    playWord,
    reviewMode: summaryMode,
    savedResult,
    resumeState: summaryMode ? undefined : resumeState,
    onChange: () => { markAnswerDirty(); },
    onComplete: () => { _spellingBeeRoundActive = false; restoreJoinSubmitEnterHint(); },
  });

  // A resumed round that was already finished hands Enter back to the host button.
  if (_spellingBeeController && _spellingBeeController.isComplete && _spellingBeeController.isComplete()) {
    _spellingBeeRoundActive = false;
  }
}

// ============================================================
// Wordle question type — host wiring. The engine + UI lives in wordle.js
// (window.Wordle); this mirrors the Spelling Bee host pattern: stash the live
// controller for readJoinAnswer, keep unsaved progress client-side across
// arrow-navigation, and suppress the host ↵ while the game captures Enter.
// ============================================================
let _wordleController = null;
let _wordleRoundActive = false;
const _wordleProgress = new Map(); // unsaved in-progress rounds by question index (client-only)
let _wordleProgressIndex = null;

function renderWordle(container, question) {
  _wordleController = null;
  _wordleRoundActive = false;
  _wordleProgressIndex = null;
  if (!window.Wordle) {
    const p = document.createElement('p');
    p.className = 'small';
    p.textContent = t('Word puzzle could not load.');
    container.appendChild(p);
    return;
  }
  const currentIndex = live.player.assignment.currentIndex;
  const reviewMode = !!live.player.assignment.reviewMode;
  const rawAnswers = live.player.assignment.state?.attempt?.answersByQ || {};
  const answerObj = rawAnswers[String(currentIndex)];
  const savedResult = (answerObj && answerObj.answer && typeof answerObj.answer === 'object'
    && Array.isArray(answerObj.answer.guesses)) ? answerObj.answer : null;

  _wordleProgressIndex = currentIndex;
  const resumeState = reviewMode ? undefined : _wordleProgress.get(currentIndex);

  // Locked question (instant feedback saved / attempt submitted) → never rebuild
  // a playable round. A finished round restores its final board via the resume
  // snapshot; without one (page reload, or abandoned via "Show answer?"), fall
  // back to the read-only summary. Mirrors renderSpellingBee.
  const attemptInfo = live.player.assignment.state?.attempt;
  const answerLocked = !!savedResult
    && (String(attemptInfo?.assignment?.feedbackMode || '') === 'instant' || !!attemptInfo?.submitted);
  const summaryMode = (reviewMode && !!savedResult)
    || (answerLocked && !(resumeState && (resumeState.done || resumeState.solved)));
  _wordleRoundActive = !summaryMode;

  _wordleController = window.Wordle.render(container, question, {
    t,
    reviewMode: summaryMode,
    savedResult,
    resumeState: summaryMode ? undefined : resumeState,
    onChange: () => { markAnswerDirty(); },
    onComplete: () => {
      _wordleRoundActive = false;
      restoreJoinSubmitEnterHint();
      maybeAutoSaveWordleRound();
    },
  });

  // A resumed round that was already finished hands Enter back to the host button.
  if (_wordleController && _wordleController.isComplete && _wordleController.isComplete()) {
    _wordleRoundActive = false;
  }
}

// A finished Wordle round leaves nothing more to input, so in flows where saving
// shows the verdict IN PLACE — assignment instant mode, retake, and live mode —
// the final Enter saves automatically: the student goes straight from the last
// guess to the feedback, and the next Enter is already "Continue". Deferred
// assignments keep the manual save: there Enter=Save advances to the next
// question immediately, which would yank a failed round off its
// "The word was: X" toast. (Fires only from onComplete, which a restored
// already-finished round never re-triggers.)
function maybeAutoSaveWordleRound() {
  if (live.player.mode === 'assignment' && !live.player.assignment?.retake?.active) {
    const fb = String(live.player.assignment.state?.attempt?.assignment?.feedbackMode || '');
    if (fb !== 'instant') return;
  }
  // Short beat so the final row's colouring registers before the verdict lands.
  setTimeout(() => {
    if (!joinSubmitBtn || joinSubmitBtn.disabled || joinSubmitBtn.classList.contains('hidden')) return;
    const mode = joinSubmitBtn.dataset.mode;
    if (mode === 'continue' || mode === 'finish') return; // already saved meanwhile
    submitLiveAnswer();
  }, 650);
}

async function speakText(text, lang = 'en-US-Wave') {
  const value = String(text || '').trim();
  if (!value) return;

  // Use Edge TTS via backend API (same as teacher UI)
  try {
    const base = 'https://api.pinplay.win';
    // Map lang to Edge TTS voice format (e.g., 'en-US' -> 'en-US-JennyNeural')
    const voice = lang?.includes('Neural') ? lang : (lang?.replace('-Wave', '') || 'en-US') + '-JennyNeural';
    const key = `${voice}::${value}`;

    let audioUrl = studentEdgeTtsCache.get(key);
    if (!audioUrl) {
      const res = await fetch(`${base}/api/tts/edge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: value, voice }),
      });
      if (!res.ok) {
        console.warn('Edge TTS failed, falling back to browser TTS');
        speakTextBrowser(value, lang);
        return;
      }
      const blob = await res.blob();
      audioUrl = URL.createObjectURL(blob);
      studentEdgeTtsCache.set(key, audioUrl);
    }

    const audio = new Audio(audioUrl);
    audio.play().catch(() => {
      // Fallback to browser TTS if Edge fails
      speakTextBrowser(value, lang);
    });
  } catch (e) {
    console.warn('Edge TTS error:', e);
    speakTextBrowser(value, lang);
  }
}

// Browser TTS fallback
function speakTextBrowser(text, lang = 'en-US-Wave') {
  const value = String(text || '').trim();
  if (!value || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(value);
    utterance.lang = lang || 'en-US-Wave';
    window.speechSynthesis.speak(utterance);
  } catch {
    // ignore speech errors silently
  }
}

function tokenizeWords(text) {
  return String(text || '').trim().split(/\s+/).filter(Boolean);
}

// Case and punctuation don't count, including Spanish and typographic marks
// (¿ ¡ « » curly quotes and apostrophes, dashes, ellipsis). Ordinals match
// however they're written: 2.ª, 2ª and 2a all read as "2a" (º reads as o).
// Mirrored in app.js, play.js and cloudflare/worker.js.
function normalizeTextAnswer(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/(\d)\s*\.?\s*([ªº])/g, '$1$2')
    .replace(/ª/g, 'a')
    .replace(/º/g, 'o')
    .replace(/[~`!@#$%^&*(){}\[\];:"'<,>.?\/\\|\-_+=¿¡«»“”‘’‚„…–—·]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Error hunt needs to detect punctuation-only edits (e.g. removing a comma),
// so unlike normalizeTextAnswer this keeps punctuation intact and only
// case-folds and trims surrounding whitespace.
function normalizeErrorHuntToken(text) {
  return String(text || '').toLowerCase().trim();
}

// Splits each whitespace word into [leadingPunct?, core, trailingPunct?] tokens
// so the diff aligns words and punctuation independently. Without this, a word
// that moves drags the sentence-final period with it (e.g. "room." -> "room")
// and the diff flags the untouched word as an edit. Internal punctuation
// (don't, e-mail) stays attached to the core. Uses Unicode letter/number
// classes so accented characters (á, ñ, ü) count as part of the word.
//
// A hyphen joining two words (sis-mil) is its own token, marked with a word
// joiner so it can be told from a spaced dash. "sis-mil" -> "sis mil" is then
// ONE edit (the hyphen goes) rather than a substitution plus an insertion.
const ERROR_HUNT_JOIN = '⁠';
function tokenizeErrorHunt(text) {
  const out = [];
  for (const w of tokenizeWords(text)) {
    const m = w.match(/^([^\p{L}\p{N}]*)([\s\S]*?)([^\p{L}\p{N}]*)$/u);
    if (!m) { out.push(w); continue; }
    const [, lead, core, trail] = m;
    if (lead) out.push(lead);
    if (core) {
      const parts = core.split(/(?<=[\p{L}\p{N}])-(?=[\p{L}\p{N}])/u);
      parts.forEach((part, i) => {
        if (i > 0) out.push(ERROR_HUNT_JOIN + '-');
        out.push(part);
      });
    }
    if (trail) out.push(trail);
  }
  return out;
}

function formatPartialScore(n) {
  const x = Number(n) || 0;
  return Number.isInteger(x) ? String(x) : x.toFixed(1);
}

function partialCreditLabel(qType, partialScore, partialTotal) {
  if (qType === 'context_gap') return t('Partial · {score}/{total} gaps', { score: formatPartialScore(partialScore), total: partialTotal });
  return t('Partial · half credit (diacritic)');
}

function isPartialCreditType(qType) {
  return qType === 'context_gap' || qType === 'text' || qType === 'voice_text';
}

// Removed mergeJoinTokens as it caused inconsistent error counting and behavior.


function countErrorHuntRequiredTokens(prompt, corrected) {
  // 1. Support both single strings and arrays of multiple acceptable variants
  const variants = Array.isArray(corrected) ? corrected : [corrected];
  const validVariants = variants.map(v => String(v || '').trim()).filter(Boolean);
  if (!validVariants.length) return 1;

  let minErrors = Infinity;

  // 2. Calculate the required errors for each variant and take the minimum
  // (the closest-fit correction — the fewest edits the player must make).
  for (const correctedStr of validVariants) {
    const source = tokenizeErrorHunt(prompt).map(normalizeErrorHuntToken);
    const target = tokenizeErrorHunt(correctedStr).map(normalizeErrorHuntToken);

    if (!source.length || !target.length) continue;
    if (source.join(' ') === target.join(' ')) continue;

    const rows = source.length + 1;
    const cols = target.length + 1;
    const dp = Array.from({ length: rows }, () => Array(cols).fill(0));

    // Initialize DP table
    for (let i = 0; i < rows; i++) dp[i][0] = i;
    for (let j = 0; j < cols; j++) dp[0][j] = j;

    // Fill DP table
    for (let i = 1; i < rows; i++) {
      for (let j = 1; j < cols; j++) {
        if (source[i - 1] === target[j - 1]) {
          dp[i][j] = dp[i - 1][j - 1];
        } else {
          dp[i][j] = 1 + Math.min(
            dp[i - 1][j],       // Deletion
            dp[i][j - 1],       // Insertion
            dp[i - 1][j - 1]    // Substitution
          );
        }
      }
    }

    // Backtrack to count contiguous blocks of edits
    let i = source.length;
    let j = target.length;
    const errorIndexes = new Set();

    while (i > 0 || j > 0) {
      if (i > 0 && j > 0 && source[i - 1] === target[j - 1] && dp[i][j] === dp[i - 1][j - 1]) {
        i--; j--;
      } else {
        if (i > 0 && j > 0 && dp[i][j] === dp[i - 1][j - 1] + 1) {
          errorIndexes.add(i - 1);
          i--; j--;
        } else if (i > 0 && dp[i][j] === dp[i - 1][j] + 1) {
          errorIndexes.add(i - 1);
          i--;
        } else if (j > 0 && dp[i][j] === dp[i][j - 1] + 1) {
          errorIndexes.add(Math.max(0, i - 1));
          j--;
        } else {
          if (i > 0) i--;
          else j--;
        }
      }
    }

    // Track the smallest number of mistakes across all valid sentence variations
    if (errorIndexes.size > 0 && errorIndexes.size < minErrors) {
      minErrors = errorIndexes.size;
    }
  }

  return Math.max(1, minErrors === Infinity ? 1 : minErrors);
}

// Live diff for the student-facing error hunt textarea: returns the number of
// word-level edits (matching countErrorHuntRequiredTokens semantics) and an
// HTML string showing the current rewrite with changed/added/removed words
// highlighted relative to the original prompt.
function renderErrorHuntDiff(original, current) {
  const srcRaw = tokenizeErrorHunt(original);
  const tgtRaw = tokenizeErrorHunt(current);
  const src = srcRaw.map(normalizeErrorHuntToken);
  const tgt = tgtRaw.map(normalizeErrorHuntToken);
  const m = src.length;
  const n = tgt.length;
  if (m === 0 && n === 0) return { editedCount: 0, html: '' };

  const dp = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (src[i - 1] === tgt[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1];
      } else {
        dp[i][j] = 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
      }
    }
  }

  const opsRev = [];
  const errorPositions = new Set();
  let i = m;
  let j = n;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && src[i - 1] === tgt[j - 1] && dp[i][j] === dp[i - 1][j - 1]) {
      opsRev.push({ kind: 'same', text: tgtRaw[j - 1] });
      i--; j--;
    } else if (i > 0 && j > 0 && dp[i][j] === dp[i - 1][j - 1] + 1) {
      opsRev.push({ kind: 'changed', text: tgtRaw[j - 1] });
      errorPositions.add(i - 1);
      i--; j--;
    } else if (j > 0 && (i === 0 || dp[i][j] === dp[i][j - 1] + 1)) {
      opsRev.push({ kind: 'added', text: tgtRaw[j - 1] });
      errorPositions.add(Math.max(0, i - 1));
      j--;
    } else if (i > 0) {
      opsRev.push({ kind: 'removed', text: srcRaw[i - 1] });
      errorPositions.add(i - 1);
      i--;
    } else {
      break;
    }
  }
  const ops = opsRev.reverse();

  const clsFor = (kind) =>
    kind === 'same' ? 'ehd-same' :
    kind === 'changed' ? 'ehd-changed' :
    kind === 'added' ? 'ehd-added' : 'ehd-removed';
  // A token that is pure punctuation glues to the preceding word with no space
  // (e.g. "room" + "." -> "room."). Covers trailing marks (. , ! ? ; :) which is
  // the common case here; leading marks like "¿" are rare in this English app.
  const isPunctTok = (s) => /^[^\p{L}\p{N}]+$/u.test(String(s || ''));
  let html = '';
  let glueNext = false;
  ops.forEach((o, idx) => {
    const isJoin = String(o.text).startsWith(ERROR_HUNT_JOIN);
    const span = `<span class="${clsFor(o.kind)}">${escapeHtml(isJoin ? '-' : o.text)}</span>`;
    html += (idx === 0 || isJoin || glueNext || isPunctTok(o.text)) ? span : ' ' + span;
    glueNext = isJoin;
  });

  // Every piece of one hyphenated word (quatre-mil) counts as a single place to
  // edit, so rewriting the whole compound is one edit, not three.
  const groupOf = [];
  src.forEach((tok, k) => {
    const joined = tok.startsWith(ERROR_HUNT_JOIN) || (k > 0 && src[k - 1].startsWith(ERROR_HUNT_JOIN));
    groupOf.push(joined && k > 0 ? groupOf[k - 1] : k);
    if (tok.startsWith(ERROR_HUNT_JOIN) && k > 0) groupOf[k] = groupOf[k - 1];
  });
  const editedPlaces = new Set([...errorPositions].map((pos) => (pos in groupOf ? groupOf[pos] : pos)));

  return { editedCount: editedPlaces.size, html };
}

// ===== Voice Record =====
let _voiceRecordUpload = null; // { url, durationMs, mimeType, uploading, error, transcript }
let _voiceRecordStream = null;
let _voiceRecordRecorder = null;
let _voiceRecordTimerId = null;

// Silent background speech recognition that runs in parallel with MediaRecorder.
// Transcript is collected without showing it to the student; teacher sees it
// alongside the audio in the grading view.
let _voiceRecordSR = null;
let _voiceRecordSRActive = false;
let _voiceRecordSRFinal = '';

function _startVoiceRecordSilentSR(lang) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return;
  _voiceRecordSRFinal = '';
  _voiceRecordSRActive = true;

  const start = () => {
    if (!_voiceRecordSRActive) return;
    let rec;
    try {
      rec = new SR();
    } catch (_) { return; }
    rec.lang = lang || 'en-US';
    rec.continuous = true;
    rec.interimResults = false;
    rec.maxAlternatives = 1;

    rec.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) {
          const t = String(e.results[i][0]?.transcript || '').trim();
          if (t) _voiceRecordSRFinal = (_voiceRecordSRFinal + ' ' + t).trim();
        }
      }
    };
    rec.onerror = () => { /* silent: collection is best-effort */ };
    rec.onend = () => {
      // Do NOT auto-restart while a recording is in progress. Starting a fresh
      // SpeechRecognition re-acquires the microphone, and on Windows/Chrome that
      // re-acquisition makes the concurrent MediaRecorder drop samples — clipping
      // the student's audio (e.g. "Hello my n… [gap] …eni"). This bit in LIVE mode
      // because the 2s state poll's main-thread jank trips Chrome into ending
      // recognition mid-utterance, firing this restart at the worst moment;
      // assignment mode has no poll, so its single session never restarts.
      // The recording is the graded artifact and must stay intact; the transcript
      // is best-effort, so we keep whatever this session captured and stop here.
      _voiceRecordSR = null;
    };

    try {
      rec.start();
      _voiceRecordSR = rec;
    } catch (_) {
      _voiceRecordSR = null;
      if (_voiceRecordSRActive) setTimeout(start, 300);
    }
  };

  start();
}

function _stopVoiceRecordSilentSR() {
  _voiceRecordSRActive = false;
  if (_voiceRecordSR) {
    try { _voiceRecordSR.onend = null; _voiceRecordSR.onresult = null; _voiceRecordSR.onerror = null; _voiceRecordSR.stop(); } catch (_) { }
    _voiceRecordSR = null;
  }
}

function _cleanupVoiceRecordStream() {
  if (_voiceRecordTimerId) { clearInterval(_voiceRecordTimerId); _voiceRecordTimerId = null; }
  if (_voiceRecordRecorder && _voiceRecordRecorder.state !== 'inactive') {
    try { _voiceRecordRecorder.stop(); } catch (_) { }
  }
  _voiceRecordRecorder = null;
  if (_voiceRecordStream) {
    _voiceRecordStream.getTracks().forEach((t) => t.stop());
    _voiceRecordStream = null;
  }
  _stopVoiceRecordSilentSR();
}

// Playing back your own take pauses the ambient (and any question audio) so
// the student can actually hear it; ambient resumes when playback pauses/ends.
function _wireOwnRecordingPlayback(audio) {
  if (live.player.mode !== 'assignment') return;
  audio.addEventListener('play', () => {
    pauseAssignmentAnsweringAmbient();
    stopAssignmentQuestionAudioPlayback();
  });
  audio.addEventListener('pause', () => {
    if (!audio.isConnected) return; // left the question; the new one owns ambient
    resumeAssignmentAnsweringAmbient();
  });
}

function renderVoiceRecorder(container, question) {
  _cleanupVoiceRecordStream();
  _voiceRecordUpload = null;

  const wrap = document.createElement('div');
  wrap.className = 'voice-recorder';

  const recordBtn = document.createElement('button');
  recordBtn.type = 'button';
  recordBtn.className = 'btn voice-record-btn';
  recordBtn.innerHTML = t('🎙️ Record') + ' <kbd>R</kbd>';

  const stopBtn = document.createElement('button');
  stopBtn.type = 'button';
  stopBtn.className = 'btn voice-record-stop-btn hidden';
  stopBtn.innerHTML = t('⏹ Stop') + ' <kbd>R</kbd>';

  const timerEl = document.createElement('div');
  timerEl.className = 'voice-record-status hidden';
  timerEl.textContent = '0:00';

  const previewWrap = document.createElement('div');
  previewWrap.className = 'voice-record-preview hidden';

  const statusEl = document.createElement('div');
  statusEl.className = 'voice-record-upload-status';

  wrap.append(recordBtn, stopBtn, timerEl, previewWrap, statusEl);
  container.appendChild(wrap);

  // --- NEW: Pre-fill student recording ---
  const state = live.player.assignment.state;
  const rawAnswers = state?.attempt?.answersByQ || {};
  const answerObj = rawAnswers[String(live.player.assignment.currentIndex)];
  const savedAudio = answerObj?.answer; // { audioUrl, durationMs, ... }

  if (savedAudio?.audioUrl) {
    const audio = document.createElement('audio');
    audio.controls = true;
    let src = savedAudio.audioUrl;
    if (!src.startsWith('http') && !src.startsWith('data:')) {
      const base = loadBackendUrl() || 'https://api.pinplay.win';
      src = `${base}/api/media/${src}`;
    }
    audio.src = src;
    _wireOwnRecordingPlayback(audio);
    previewWrap.innerHTML = '';
    previewWrap.appendChild(audio);
    previewWrap.classList.remove('hidden');

    if (!live.player.assignment.reviewMode) {
      // Allow re-recording if not in review mode
      const rerecordBtn = document.createElement('button');
      rerecordBtn.type = 'button';
      rerecordBtn.className = 'btn';
      rerecordBtn.textContent = t('🔄 Re-record');
      rerecordBtn.onclick = () => {
        previewWrap.classList.add('hidden');
        recordBtn.classList.remove('hidden');
        _voiceRecordUpload = null;
      };
      previewWrap.appendChild(rerecordBtn);
      recordBtn.classList.add('hidden');
    } else {
      recordBtn.classList.add('hidden');
    }
  } else if (live.player.assignment.reviewMode) {
    recordBtn.classList.add('hidden');
    statusEl.textContent = t('(No recording provided)');
  }

  const MAX_DURATION_SEC = 120;
  const MAX_SIZE_BYTES = 10 * 1024 * 1024;

  function showPreview(blob, durationMs) {
    previewWrap.innerHTML = '';
    previewWrap.classList.remove('hidden');
    const audio = document.createElement('audio');
    audio.controls = true;
    audio.src = URL.createObjectURL(blob);
    _wireOwnRecordingPlayback(audio);

    const rerecordBtn = document.createElement('button');
    rerecordBtn.type = 'button';
    rerecordBtn.className = 'btn';
    rerecordBtn.textContent = t('🔄 Re-record');
    rerecordBtn.addEventListener('click', () => {
      _cleanupVoiceRecordStream();
      _voiceRecordUpload = null;
      previewWrap.classList.add('hidden');
      previewWrap.innerHTML = '';
      statusEl.textContent = '';
      statusEl.className = 'voice-record-upload-status';
      recordBtn.classList.remove('hidden');
      stopBtn.classList.add('hidden');
      timerEl.classList.add('hidden');
    });

    const durLabel = document.createElement('span');
    durLabel.className = 'small muted';
    durLabel.textContent = ` ${Math.round(durationMs / 1000)}s`;

    previewWrap.append(audio, durLabel, rerecordBtn);
  }

  async function uploadBlob(blob, durationMs, transcript) {
    const mimeType = blob.type || 'audio/webm';
    // Anonymous game: nothing is stored, so the recording stays in this browser.
    if (live.player.game?.anonymous) {
      _voiceRecordUpload = { url: 'anonymous', durationMs, mimeType, uploading: false, error: null, transcript: transcript || '' };
      statusEl.textContent = t('✓ Recorded (not sent: anonymous play)');
      statusEl.className = 'voice-record-upload-status uploaded';
      return;
    }
    _voiceRecordUpload = { url: null, durationMs, mimeType, uploading: true, error: null, transcript: transcript || '' };
    statusEl.textContent = t('Uploading…');
    statusEl.className = 'voice-record-upload-status uploading';

    try {
      const ext = mimeType.includes('mp4') ? '.mp4' : mimeType.includes('ogg') ? '.ogg' : '.webm';
      const fileName = `voice_${Date.now()}_${Math.random().toString(36).slice(2, 8)}${ext}`;
      const formData = new FormData();
      formData.append('file', blob, fileName);
      if (live.player.mode === 'assignment') {
        const code = live.player.assignment.code || '';
        // Co-locate under the assignment's own R2 prefix so it's swept by the
        // existing orphan-purge / assignment-delete cleanup (not a permanent leak).
        formData.append('path', `assign-${code}/answers/${fileName}`);
        formData.append('code', code);
        formData.append('attemptId', live.player.assignment.attemptId || '');
      } else {
        const pin = live.player.pin || '';
        // All live games put answer media in a per-game folder. No-login games
        // are purged when the host ends them; login-required games are adopted
        // by the assignment created on finish (stored as liveMediaPin).
        formData.append('path', pin ? `live-${pin}/answers/${fileName}` : `voice_records/${fileName}`);
        formData.append('pin', pin);
        formData.append('playerId', live.player.id || '');
      }

      const base = loadBackendUrl() || DEFAULT_BACKEND_URL;
      const uploadHeaders = {};
      if (live.player.mode !== 'assignment' && live.player.token) {
        uploadHeaders['X-Player-Token'] = live.player.token;
      }
      const resp = await fetch(`${base}/api/player/voice-upload`, {
        method: 'POST',
        headers: uploadHeaders,
        body: formData,
      });
      if (!resp.ok) throw new Error(`Upload failed (${resp.status})`);
      const data = await resp.json();
      const mediaKey = data?.path || data?.key || data?.url || '';
      if (!mediaKey) throw new Error('No media key returned');

      _voiceRecordUpload = { url: mediaKey, durationMs, mimeType, uploading: false, error: null, transcript: transcript || '' };
      statusEl.textContent = t('✓ Uploaded');
      statusEl.className = 'voice-record-upload-status uploaded';
    } catch (err) {
      _voiceRecordUpload = { url: null, durationMs, mimeType, uploading: false, error: err.message, transcript: transcript || '' };
      statusEl.textContent = t('⚠ {msg}. Tap to retry.', { msg: err.message });
      statusEl.className = 'voice-record-upload-status error';
      statusEl.style.cursor = 'pointer';
      statusEl.onclick = () => { statusEl.onclick = null; uploadBlob(blob, durationMs, transcript); };
    }
  }

  recordBtn.addEventListener('click', async () => {
    // Record cuts off the question audio and ambient so neither bleeds into
    // the take (playback starting mid-take can also cut the mic off).
    silenceAssignmentAudioForMic();
    try {
      _voiceRecordStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      statusEl.innerHTML = '';
      const n = err?.name || '';
      if (n === 'NotAllowedError' || n === 'PermissionDeniedError') {
        statusEl.textContent = t('Mic access denied. Allow the microphone in browser settings, then ');
        const reloadLink = document.createElement('a');
        reloadLink.href = '#';
        reloadLink.textContent = t('reload the page');
        reloadLink.addEventListener('click', (e) => { e.preventDefault(); location.reload(); });
        statusEl.appendChild(reloadLink);
        statusEl.appendChild(document.createTextNode('.'));
      } else if (n === 'NotFoundError' || n === 'DevicesNotFoundError') {
        statusEl.textContent = t('No microphone found. Connect a mic and try again.');
      } else if (n === 'NotReadableError' || n === 'TrackStartError') {
        statusEl.textContent = t('Microphone is in use by another app. Close it and try again.');
      } else {
        statusEl.textContent = t('Mic error: {msg}', { msg: err?.message || err });
      }
      statusEl.className = 'voice-record-upload-status error';
      // Mic failed to open — bring ambient back so the student isn't left in silence.
      if (live.player.mode === 'assignment') resumeAssignmentAnsweringAmbient();
      return;
    }

    const chunks = [];
    const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : MediaRecorder.isTypeSupported('audio/mp4') ? 'audio/mp4' : '';
    // Local handles so this take's onstop only ever touches its own recorder and
    // stream. onstop fires async; reading the globals there let a late onstop
    // from an earlier take stop the mic of the take that replaced it.
    const stream = _voiceRecordStream;
    const recorder = mimeType
      ? new MediaRecorder(stream, { mimeType })
      : new MediaRecorder(stream);
    _voiceRecordRecorder = recorder;
    const releaseStream = () => {
      stream.getTracks().forEach((t) => t.stop());
      if (_voiceRecordStream === stream) _voiceRecordStream = null;
    };

    const startTime = Date.now();

    recorder.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };

    recorder.onstop = () => {
      // Superseded (student left the question / re-rendered): this take's UI is gone.
      if (_voiceRecordRecorder !== recorder) { releaseStream(); return; }
      const durationMs = Date.now() - startTime;
      const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });

      _stopVoiceRecordSilentSR();
      const transcript = String(_voiceRecordSRFinal || '').trim().slice(0, 4000);

      if (_voiceRecordTimerId) { clearInterval(_voiceRecordTimerId); _voiceRecordTimerId = null; }
      timerEl.classList.add('hidden');
      recordBtn.classList.remove('hidden');
      recordBtn.classList.add('hidden'); // keep hidden — show re-record in preview
      stopBtn.classList.add('hidden');

      if (blob.size > MAX_SIZE_BYTES) {
        statusEl.textContent = t('Recording too large ({size} MB, max {max} MB). Try again.', { size: (blob.size / 1024 / 1024).toFixed(1), max: MAX_SIZE_BYTES / 1024 / 1024 });
        statusEl.className = 'voice-record-upload-status error';
        recordBtn.classList.remove('hidden');
        releaseStream();
        if (live.player.mode === 'assignment') resumeAssignmentAnsweringAmbient();
        return;
      }

      showPreview(blob, durationMs);
      uploadBlob(blob, durationMs, transcript);
      releaseStream();
      if (live.player.mode === 'assignment') resumeAssignmentAnsweringAmbient();
    };

    // Kick off silent background recognition in parallel with MediaRecorder.
    const explicitLang = String(question?.answerLanguage || '').trim();
    const recogLang = /^[a-z]{2,3}-[A-Z]{2,4}$/.test(explicitLang)
      ? explicitLang
      : _bcp47FromQuestionLanguage(question?.language);
    _startVoiceRecordSilentSR(recogLang);

    recorder.start(1000); // collect chunks every 1s

    recordBtn.classList.add('hidden');
    stopBtn.classList.remove('hidden');
    timerEl.classList.remove('hidden');
    timerEl.textContent = '0:00';
    statusEl.textContent = '';
    statusEl.className = 'voice-record-upload-status';

    let elapsed = 0;
    _voiceRecordTimerId = setInterval(() => {
      elapsed++;
      const m = Math.floor(elapsed / 60);
      const s = elapsed % 60;
      timerEl.textContent = `${m}:${String(s).padStart(2, '0')} / ${Math.floor(MAX_DURATION_SEC / 60)}:${String(MAX_DURATION_SEC % 60).padStart(2, '0')}`;
      if (elapsed >= MAX_DURATION_SEC) {
        if (_voiceRecordRecorder && _voiceRecordRecorder.state === 'recording') {
          _voiceRecordRecorder.stop();
        }
      }
    }, 1000);
  });

  stopBtn.addEventListener('click', () => {
    if (_voiceRecordRecorder && _voiceRecordRecorder.state === 'recording') {
      _voiceRecordRecorder.stop();
    }
  });
}

// ===== Image Answer (student uploads / photographs an image as their answer) =====
let _imageAnswerUpload = null; // { url, mimeType, uploading, error }
const IMAGE_ANSWER_MAX_BYTES = 12 * 1024 * 1024;

function renderImageAnswerInput(container, question) {
  _imageAnswerUpload = null;

  const reviewMode = !!live.player.assignment?.reviewMode;

  const wrap = document.createElement('div');
  wrap.className = 'image-answer';

  // Two pick actions share one preview/upload path:
  //  • "Take a photo" → input with capture="environment" opens the camera directly
  //    on phones/tablets (falls back to a file picker on cameraless desktops).
  //  • "Upload image" → plain image/* input for the gallery / file system.
  // They're separate inputs because adding `capture` to a single input would force
  // camera-only and remove the upload-from-gallery option.
  const pickBtns = document.createElement('div');
  pickBtns.className = 'image-answer-pick-btns';

  const cameraBtn = document.createElement('button');
  cameraBtn.type = 'button';
  cameraBtn.className = 'btn image-answer-pick-btn';
  cameraBtn.innerHTML = t('📷 Take a photo');

  const uploadBtn = document.createElement('button');
  uploadBtn.type = 'button';
  uploadBtn.className = 'btn image-answer-pick-btn';
  uploadBtn.innerHTML = t('🖼️ Upload image');

  pickBtns.append(cameraBtn, uploadBtn);

  const cameraInput = document.createElement('input');
  cameraInput.type = 'file';
  cameraInput.accept = 'image/*';
  cameraInput.setAttribute('capture', 'environment');
  cameraInput.className = 'image-answer-file';
  cameraInput.hidden = true;

  // Plain image/* input — lets phones offer gallery/files (no forced capture).
  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = 'image/*';
  fileInput.className = 'image-answer-file';
  fileInput.hidden = true;

  const previewWrap = document.createElement('div');
  previewWrap.className = 'image-answer-preview hidden';

  const statusEl = document.createElement('div');
  statusEl.className = 'image-answer-upload-status';

  wrap.append(pickBtns, cameraInput, fileInput, previewWrap, statusEl);
  container.appendChild(wrap);

  const showPreview = (src) => {
    previewWrap.innerHTML = '';
    const img = document.createElement('img');
    img.src = src;
    img.alt = 'Your image answer';
    img.dataset.zoomable = '1';
    previewWrap.appendChild(img);
    if (!reviewMode) {
      const replaceBtn = document.createElement('button');
      replaceBtn.type = 'button';
      replaceBtn.className = 'btn';
      replaceBtn.textContent = t('🔄 Replace');
      replaceBtn.addEventListener('click', () => fileInput.click());
      previewWrap.appendChild(replaceBtn);
    }
    previewWrap.classList.remove('hidden');
  };

  // Pre-fill from a previously-saved answer (assignment re-entry / review).
  const rawAnswers = live.player.assignment?.state?.attempt?.answersByQ || {};
  const answerObj = rawAnswers[String(live.player.assignment?.currentIndex)];
  const savedUrl = answerObj?.answer && typeof answerObj.answer === 'object'
    ? String(answerObj.answer.imageUrl || '')
    : '';

  if (savedUrl) {
    let src = savedUrl;
    if (!src.startsWith('http') && !src.startsWith('data:')) {
      const base = loadBackendUrl() || 'https://api.pinplay.win';
      src = `${base}/api/media/${src}`;
    }
    // Treat the saved upload as already complete so submit/edit works without re-uploading.
    _imageAnswerUpload = { url: savedUrl, mimeType: '', uploading: false, error: null };
    pickBtns.classList.add('hidden');
    showPreview(src);
  } else if (reviewMode) {
    pickBtns.classList.add('hidden');
    statusEl.textContent = t('(No image submitted)');
  }

  if (reviewMode) {
    cameraInput.disabled = true;
    fileInput.disabled = true;
    return;
  }

  // Validate + preview + upload a chosen image (File from a picker, or Blob from
  // the live camera). Shared by both file inputs and the camera modal.
  const acceptFile = (file) => {
    if (!file) return;
    if (!String(file.type || '').startsWith('image/')) {
      statusEl.textContent = t('Please choose an image file.');
      statusEl.className = 'image-answer-upload-status error';
      return;
    }
    if (file.size > IMAGE_ANSWER_MAX_BYTES) {
      statusEl.textContent = t('Image too large ({size} MB, max {max} MB).', { size: (file.size / 1024 / 1024).toFixed(1), max: IMAGE_ANSWER_MAX_BYTES / 1024 / 1024 });
      statusEl.className = 'image-answer-upload-status error';
      return;
    }
    pickBtns.classList.add('hidden');
    showPreview(URL.createObjectURL(file));
    uploadImageBlob(file, statusEl);
  };

  // "Take a photo": open a live getUserMedia camera (works on laptops/Chromebooks/
  // desktops-with-webcam AND phones). Falls back to the `capture` file input when
  // getUserMedia is unavailable (older browsers, insecure context).
  cameraBtn.addEventListener('click', () => {
    if (navigator.mediaDevices?.getUserMedia) {
      openCameraModal(acceptFile, statusEl);
    } else {
      cameraInput.click();
    }
  });
  uploadBtn.addEventListener('click', () => fileInput.click());

  cameraInput.addEventListener('change', () => acceptFile(cameraInput.files && cameraInput.files[0]));
  fileInput.addEventListener('change', () => acceptFile(fileInput.files && fileInput.files[0]));
}

// Live camera capture modal backed by getUserMedia. Shows a video preview with a
// shutter button; on capture it grabs the current frame as a JPEG and hands it to
// onCapture(blob). Cleans up the media stream on every exit path.
function openCameraModal(onCapture, statusEl) {
  let stream = null;
  let facingMode = 'environment'; // prefer rear camera on phones; ignored on laptops

  const overlay = document.createElement('div');
  overlay.className = 'camera-modal-overlay';

  const panel = document.createElement('div');
  panel.className = 'camera-modal';

  const video = document.createElement('video');
  video.className = 'camera-modal-video';
  video.autoplay = true;
  video.playsInline = true;
  video.muted = true;

  const msg = document.createElement('div');
  msg.className = 'camera-modal-msg';
  msg.textContent = t('Starting camera…');

  const controls = document.createElement('div');
  controls.className = 'camera-modal-controls';

  const shutterBtn = document.createElement('button');
  shutterBtn.type = 'button';
  shutterBtn.className = 'btn camera-modal-shutter';
  shutterBtn.innerHTML = t('📸 Capture');
  shutterBtn.disabled = true;

  const flipBtn = document.createElement('button');
  flipBtn.type = 'button';
  flipBtn.className = 'btn camera-modal-flip';
  flipBtn.innerHTML = t('🔄 Flip');
  flipBtn.hidden = true; // shown only when more than one camera exists

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'btn camera-modal-cancel';
  cancelBtn.innerHTML = t('Cancel');

  controls.append(shutterBtn, flipBtn, cancelBtn);
  panel.append(video, msg, controls);
  overlay.appendChild(panel);
  document.body.appendChild(overlay);

  const stopStream = () => {
    if (stream) { stream.getTracks().forEach((tr) => tr.stop()); stream = null; }
  };
  const close = () => {
    stopStream();
    overlay.remove();
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);

  const start = async () => {
    stopStream();
    shutterBtn.disabled = true;
    msg.textContent = t('Starting camera…');
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode }, audio: false,
      });
    } catch (err) {
      // Some laptops have no 'environment' camera — retry without the constraint.
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      } catch (err2) {
        const n = err2?.name || err?.name || '';
        msg.textContent = (n === 'NotAllowedError' || n === 'PermissionDeniedError')
          ? t('Camera access denied. Allow the camera in browser settings, then try again.')
          : t('No camera available on this device.');
        return;
      }
    }
    video.srcObject = stream;
    try { await video.play(); } catch (_) { /* autoplay should cover it */ }
    msg.textContent = '';
    shutterBtn.disabled = false;
    // Offer a flip button only when the device actually has multiple cameras.
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      if (devices.filter((d) => d.kind === 'videoinput').length > 1) flipBtn.hidden = false;
    } catch (_) { /* enumerateDevices may be blocked; just hide flip */ }
  };

  shutterBtn.addEventListener('click', () => {
    const w = video.videoWidth, h = video.videoHeight;
    if (!w || !h) return;
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    canvas.getContext('2d').drawImage(video, 0, 0, w, h);
    canvas.toBlob((blob) => {
      if (!blob) {
        if (statusEl) {
          statusEl.textContent = t('Could not capture the photo. Try again.');
          statusEl.className = 'image-answer-upload-status error';
        }
        close();
        return;
      }
      onCapture(blob);
      close();
    }, 'image/jpeg', 0.92);
  });

  flipBtn.addEventListener('click', () => {
    facingMode = facingMode === 'environment' ? 'user' : 'environment';
    start();
  });
  cancelBtn.addEventListener('click', close);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });

  start();
}

// Downscale large photos before upload to cap R2 storage growth. EXIF-safe
// (createImageBitmap applies the orientation); falls back to the original file
// if the browser can't decode it (e.g. HEIC outside Safari) or it's a GIF.
async function downscaleImageForUpload(file, maxEdge = 1600, quality = 0.82) {
  try {
    if (!String(file.type || '').startsWith('image/') || file.type === 'image/gif') return file;
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    // Already small in both dimensions and bytes → no point re-encoding.
    if (scale === 1 && file.size <= 1200000) { bitmap.close?.(); return file; }
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', quality));
    // Never upload something larger than the original.
    return (blob && blob.size < file.size) ? blob : file;
  } catch (_) {
    return file;
  }
}

async function uploadImageBlob(file, statusEl) {
  // Anonymous game: nothing is stored, so the photo stays in this browser.
  if (live.player.game?.anonymous) {
    _imageAnswerUpload = { url: 'anonymous', mimeType: file?.type || 'image/jpeg', uploading: false, error: null };
    statusEl.textContent = t('✓ Added (not sent: anonymous play)');
    statusEl.className = 'image-answer-upload-status uploaded';
    return;
  }
  statusEl.textContent = t('Processing…');
  statusEl.className = 'image-answer-upload-status uploading';
  const blob = await downscaleImageForUpload(file);
  const mimeType = blob.type || 'image/jpeg';
  _imageAnswerUpload = { url: null, mimeType, uploading: true, error: null };
  statusEl.textContent = t('Uploading…');

  try {
    const ext = mimeType.includes('png') ? '.png'
      : mimeType.includes('webp') ? '.webp'
      : mimeType.includes('gif') ? '.gif'
      : mimeType.includes('heic') ? '.heic'
      : '.jpg';
    const fileName = `img_${Date.now()}_${Math.random().toString(36).slice(2, 8)}${ext}`;
    const formData = new FormData();
    formData.append('file', blob, fileName);
    if (live.player.mode === 'assignment') {
      const code = live.player.assignment.code || '';
      // Co-locate under the assignment's own R2 prefix so it's swept by the
      // existing orphan-purge / assignment-delete cleanup (not a permanent leak).
      formData.append('path', `assign-${code}/answers/${fileName}`);
      formData.append('code', code);
      formData.append('attemptId', live.player.assignment.attemptId || '');
    } else {
      const pin = live.player.pin || '';
      // All live games put answer media in a per-game folder. No-login games are
      // purged when the host ends them; login-required games are adopted by the
      // assignment created on finish (stored as liveMediaPin).
      formData.append('path', pin ? `live-${pin}/answers/${fileName}` : `image_answers/${fileName}`);
      formData.append('pin', pin);
      formData.append('playerId', live.player.id || '');
    }

    const base = loadBackendUrl() || DEFAULT_BACKEND_URL;
    const uploadHeaders = {};
    if (live.player.mode !== 'assignment' && live.player.token) {
      uploadHeaders['X-Player-Token'] = live.player.token;
    }
    const resp = await fetch(`${base}/api/player/voice-upload`, {
      method: 'POST',
      headers: uploadHeaders,
      body: formData,
    });
    if (!resp.ok) throw new Error(`Upload failed (${resp.status})`);
    const data = await resp.json();
    const mediaKey = data?.path || data?.key || data?.url || '';
    if (!mediaKey) throw new Error('No media key returned');

    _imageAnswerUpload = { url: mediaKey, mimeType, uploading: false, error: null };
    statusEl.textContent = t('✓ Uploaded');
    statusEl.className = 'image-answer-upload-status uploaded';
  } catch (err) {
    _imageAnswerUpload = { url: null, mimeType, uploading: false, error: err.message };
    statusEl.textContent = t('⚠ {msg}. Tap to retry.', { msg: err.message });
    statusEl.className = 'image-answer-upload-status error';
    statusEl.style.cursor = 'pointer';
    statusEl.onclick = () => { statusEl.onclick = null; uploadImageBlob(file, statusEl); };
  }
}

let _voiceTextRecognition = null;

function _stopVoiceTextRecognition() {
  if (_voiceTextRecognition) {
    try { _voiceTextRecognition.onresult = null; _voiceTextRecognition.onend = null; _voiceTextRecognition.onerror = null; _voiceTextRecognition.stop(); } catch (_) { }
    _voiceTextRecognition = null;
  }
}

function _bcp47FromQuestionLanguage(lang) {
  const raw = String(lang || '').trim();
  if (!raw) return 'en-US';
  const m = raw.match(/^([a-z]{2,3})[-_]([A-Za-z]{2,4})/);
  if (m) return `${m[1].toLowerCase()}-${m[2].toUpperCase()}`;
  if (/^[a-z]{2,3}$/i.test(raw)) return raw.toLowerCase();
  return 'en-US';
}

function renderVoiceTextRecognizer(container, question) {
  _stopVoiceTextRecognition();

  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const explicit = String(question?.answerLanguage || '').trim();
  const lang = /^[a-z]{2,3}-[A-Z]{2,4}$/.test(explicit)
    ? explicit
    : _bcp47FromQuestionLanguage(question?.language);

  const wrap = document.createElement('div');
  wrap.className = 'voice-text-recognizer';

  // Hidden field that the existing submit pipeline reads via #joinTextAnswer
  const hidden = document.createElement('input');
  hidden.type = 'hidden';
  hidden.id = 'joinTextAnswer';
  wrap.appendChild(hidden);

  const transcriptEl = document.createElement('div');
  transcriptEl.className = 'voice-text-transcript';
  transcriptEl.setAttribute('aria-live', 'polite');
  transcriptEl.textContent = '';

  const statusEl = document.createElement('div');
  statusEl.className = 'voice-text-status small muted';

  // Pre-fill from saved answer (assignment re-entry)
  const stateA = live.player.assignment?.state;
  const rawAnswers = stateA?.attempt?.answersByQ || {};
  const savedAns = rawAnswers[String(live.player.assignment?.currentIndex)]?.answer;
  if (typeof savedAns === 'string' && savedAns.trim()) {
    hidden.value = savedAns;
    transcriptEl.textContent = `“${savedAns}”`;
  }

  const isLocked = !!live.player.assignment?.reviewMode;

  if (!SR) {
    // Fallback for Firefox / unsupported browsers: typed input
    const typed = document.createElement('input');
    typed.type = 'text';
    typed.className = 'join-answer-input';
    typed.maxLength = 120;
    typed.placeholder = t('Speech recognition not supported — type your answer');
    typed.value = hidden.value || '';
    typed.addEventListener('input', () => { hidden.value = typed.value; });
    if (isLocked) typed.disabled = true;
    statusEl.textContent = t('Speech recognition not available in this browser. Use Chrome, Edge or Safari.');
    wrap.append(typed, statusEl);
    container.appendChild(wrap);
    return;
  }

  const micBtn = document.createElement('button');
  micBtn.type = 'button';
  micBtn.className = 'btn voice-text-mic-btn';
  micBtn.textContent = t('🎤 Tap to speak');
  micBtn.disabled = isLocked;

  const stopBtn = document.createElement('button');
  stopBtn.type = 'button';
  stopBtn.className = 'btn voice-text-stop-btn hidden';
  stopBtn.textContent = t('■ Stop');

  wrap.append(micBtn, stopBtn, transcriptEl, statusEl);
  container.appendChild(wrap);

  let finalTranscript = hidden.value || '';
  let interimTranscript = '';
  // True while the student has the mic open. Only flips to false when they
  // tap Stop — silence-induced onend events trigger an auto-restart instead
  // of ending the session.
  let _userListening = false;
  let _fatalError = false;

  const renderTranscript = () => {
    const final = finalTranscript.trim();
    const interim = interimTranscript.trim();
    if (!final && !interim) { transcriptEl.textContent = ''; return; }
    transcriptEl.innerHTML = `“<strong>${escapeHtml(final)}</strong>${interim ? ` <span class="muted">${escapeHtml(interim)}</span>` : ''}”`; // i18n-ignore
  };

  const finalizeUI = () => {
    micBtn.classList.remove('hidden');
    stopBtn.classList.add('hidden');
    micBtn.textContent = finalTranscript ? '🎤 Re-record' : '🎤 Tap to speak';
    if (finalTranscript) statusEl.textContent = t('Saved. Tap Submit to grade.');
    if (live.player.mode === 'assignment') resumeAssignmentAnsweringAmbient();
  };

  const startRecognition = () => {
    if (!_userListening) return;
    const rec = new SR();
    rec.lang = lang;
    rec.interimResults = true;
    rec.continuous = true;
    rec.maxAlternatives = 1;

    rec.onresult = (e) => {
      interimTranscript = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const text = e.results[i][0]?.transcript || '';
        if (e.results[i].isFinal) {
          finalTranscript = (finalTranscript + ' ' + text).trim();
        } else {
          interimTranscript += text;
        }
      }
      hidden.value = finalTranscript;
      renderTranscript();
    };

    rec.onerror = (e) => {
      const err = String(e?.error || 'unknown');
      // Permission / hardware errors are fatal — surface them and stop.
      if (err === 'not-allowed' || err === 'service-not-allowed' || err === 'audio-capture') {
        _fatalError = true;
        _userListening = false;
        statusEl.textContent = err === 'audio-capture'
          ? 'No microphone detected. Check your device.'
          : 'Microphone access denied. Check browser permissions.';
        return;
      }
      // 'no-speech' / 'aborted' / network blips are transient — let onend
      // auto-restart silently.
    };

    rec.onend = () => {
      _voiceTextRecognition = null;
      if (_userListening && !_fatalError) {
        // Browser ended on silence; keep listening as long as the student
        // hasn't tapped Stop.
        setTimeout(() => {
          if (_userListening && !_fatalError) {
            try { startRecognition(); } catch (_) { _userListening = false; finalizeUI(); }
          } else {
            finalizeUI();
          }
        }, 150);
      } else {
        finalizeUI();
      }
    };

    try {
      rec.start();
      _voiceTextRecognition = rec;
    } catch (err) {
      // Most often an InvalidStateError from a too-fast restart — retry once.
      _voiceTextRecognition = null;
      setTimeout(() => {
        if (_userListening && !_fatalError) {
          try {
            const r2 = new SR();
            r2.lang = lang; r2.interimResults = true; r2.continuous = true; r2.maxAlternatives = 1;
            r2.onresult = rec.onresult; r2.onerror = rec.onerror; r2.onend = rec.onend;
            r2.start();
            _voiceTextRecognition = r2;
          } catch (err2) {
            _userListening = false;
            statusEl.textContent = t('Could not start mic: {msg}', { msg: err2?.message || err2 });
            finalizeUI();
          }
        }
      }, 300);
    }
  };

  micBtn.addEventListener('click', () => {
    if (_voiceTextRecognition || _userListening) return;
    finalTranscript = '';
    interimTranscript = '';
    hidden.value = '';
    renderTranscript();
    _userListening = true;
    _fatalError = false;

    // Cut off question audio + ambient so they don't bleed into recognition.
    silenceAssignmentAudioForMic();

    micBtn.classList.add('hidden');
    stopBtn.classList.remove('hidden');
    statusEl.textContent = t('Listening…');
    startRecognition();
  });

  stopBtn.addEventListener('click', () => {
    _userListening = false;
    if (_voiceTextRecognition) {
      try { _voiceTextRecognition.stop(); } catch (_) { }
    } else {
      finalizeUI();
    }
  });
}

// Reading text formatting: **bold**, *italic*, __underline__, stored as plain
// text marks (safe for AI quizzes and the server). Everything else is escaped
// first, so nothing typed becomes HTML. Mirrored in app.js and play.js.
function formatReadingTextHtml(text) {
  return escapeHtml(String(text || ''))
    .replace(/\*\*(?=\S)([^\n]*?\S)\*\*/g, '<strong>$1</strong>')
    .replace(/__(?=\S)([^\n]*?\S)__/g, '<u>$1</u>')
    .replace(/(^|[^*])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?!\*)/g, '$1<em>$2</em>');
}

// Only strip paired formatting marks; literal punctuation and question gaps stay intact.
function stripTeachingTextMarks(text) {
  return String(text || '')
    .replace(/\*\*(?=\S)([^\n]*?\S)\*\*/g, '$1')
    .replace(/__(?=\S)([^\n]*?\S)__/g, '$1')
    .replace(/(^|[^*])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?!\*)/g, '$1$2');
}

function questionSpeechText(question) {
  const override = String(question.audioText || '').trim();
  const prompt = String(question.prompt || '');
  return override || (question.type === 'slide' ? stripTeachingTextMarks(prompt) : prompt).trim();
}

function renderInlineContextGapInputs(container, prompt, count, datasetKey) {
  const text = String(prompt || '').trim();
  const markerRe = /^(_{2,}|\[\s*\])$/;
  const parts = text ? text.split(/(\_{2,}|\[\s*\])/g).filter((x) => x !== '') : [];
  const hasMarkers = parts.some((part) => markerRe.test(String(part).trim()));

  const wrap = document.createElement('div');
  wrap.className = 'context-gap-inline';
  let blankIndex = 0;

  const addBlank = () => {
    if (blankIndex >= count) return;
    const input = document.createElement('input');
    input.type = 'text';
    input.maxLength = 20;
    input.placeholder = '____';
    input.className = 'context-gap-inline-input join-answer-input';
    input.dataset[datasetKey] = String(blankIndex);
    input.readOnly = true;
    const resize = () => {
      const len = String(input.value || '').length;
      input.style.width = len > 5 ? `${len + 2}ch` : '';
    };
    input.addEventListener('click', () => {
      input.readOnly = false;
      input.focus();
    });
    input.addEventListener('focus', () => {
      input.readOnly = false;
    });
    input.addEventListener('input', resize);
    input.addEventListener('blur', () => {
      if (!String(input.value || '').trim()) input.readOnly = true;
    });
    wrap.appendChild(input);
    blankIndex += 1;
  };

  if (hasMarkers) {
    parts.forEach((part) => {
      if (markerRe.test(String(part).trim()) && blankIndex < count) {
        addBlank();
      } else if (String(part).trim()) {
        const span = document.createElement('span');
        span.className = 'context-gap-word';
        span.textContent = part;
        wrap.appendChild(span);
      }
    });
  }

  while (blankIndex < count) addBlank();
  container.appendChild(wrap);
}

function enableInlineErrorTokenEditing(tokenWrap, tokenSelector, rewriteInput) {
  if (!tokenWrap) return;

  const syncRewriteFromTokens = () => {
    if (!rewriteInput) return;
    if (String(rewriteInput.dataset.fromTokens || '0') !== '1' && String(rewriteInput.value || '').trim()) return;
    const sentence = [...tokenWrap.querySelectorAll(tokenSelector)]
      .map((el) => String(el.dataset.tokenText || el.textContent || '').trim())
      .filter(Boolean)
      .join(' ')
      .trim();
    rewriteInput.value = sentence;
    rewriteInput.dataset.fromTokens = '1';
  };

  tokenWrap.querySelectorAll(tokenSelector).forEach((chip) => {
    const startEdit = (event) => {
      event?.preventDefault?.();
      event?.stopPropagation?.();
      if (chip.dataset.editing === '1') return;

      // Ensure chip is marked active when editing begins
      chip.classList.add('active');

      const original = String(chip.dataset.tokenText || chip.textContent || '').trim();
      chip.dataset.editing = '1';
      chip.classList.add('editing');
      chip.innerHTML = '';

      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'error-token-editor';
      input.maxLength = 30;
      input.value = original;
      chip.appendChild(input);
      input.focus();
      input.select();

      const finish = (save) => {
        const next = save ? String(input.value || '').trim() : original;
        const text = next || original;
        chip.dataset.tokenText = text;
        chip.textContent = text;
        chip.dataset.editing = '0';
        chip.classList.remove('editing');
        // Auto-set active state: active if text differs from original prompt token
        const origToken = String(chip.dataset.originalText || '').trim();
        if (origToken && text !== origToken) {
          chip.classList.add('active');
        } else if (origToken && text === origToken) {
          chip.classList.remove('active');
        }
        if (save) syncRewriteFromTokens();
      };

      input.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') {
          e.preventDefault();
          finish(true);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          finish(false);
        }
      });
      input.addEventListener('blur', () => finish(true), { once: true });
    };

    chip.addEventListener('dblclick', startEdit);
    chip.addEventListener('click', (event) => {
      if (!chip.classList.contains('active')) return;
      startEdit(event);
    });
  });
}

function escapeHtml(str) {
  return String(str || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function syncPicksLayerBounds(container, picksLayer, img) {
  const update = () => {
    const rect = container.getBoundingClientRect();
    if (!rect.width || !img.naturalWidth) return;

    const imgRatio = img.naturalWidth / img.naturalHeight;
    const rectRatio = rect.width / rect.height;

    let actualW = rect.width;
    let actualH = rect.height;
    let offsetX = 0;
    let offsetY = 0;

    if (Math.abs(imgRatio - rectRatio) > 0.01) {
      if (imgRatio > rectRatio) {
        actualW = rect.width;
        actualH = rect.width / imgRatio;
        offsetY = (rect.height - actualH) / 2;
      } else {
        actualH = rect.height;
        actualW = rect.height * imgRatio;
        offsetX = (rect.width - actualW) / 2;
      }
    }

    picksLayer.style.width = `${actualW}px`;
    picksLayer.style.height = `${actualH}px`;
    picksLayer.style.left = `${offsetX}px`;
    picksLayer.style.top = `${offsetY}px`;
    picksLayer.style.right = 'auto';
    picksLayer.style.bottom = 'auto';
  };

  update();
  img.addEventListener('load', update);
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(update);
    ro.observe(container);
  }
}

function attachPinPicker(container, onPick) {
  container.addEventListener('click', (e) => {
    const rect = container.getBoundingClientRect();
    let clickX = e.clientX - rect.left;
    let clickY = e.clientY - rect.top;
    let renderW = rect.width;
    let renderH = rect.height;

    const img = container.querySelector('img');
    if (img && img.naturalWidth && img.naturalHeight) {
      const imgRatio = img.naturalWidth / img.naturalHeight;
      const rectRatio = rect.width / rect.height;

      let actualW = rect.width;
      let actualH = rect.height;
      let offsetX = 0;
      let offsetY = 0;

      if (Math.abs(imgRatio - rectRatio) > 0.01) {
        if (imgRatio > rectRatio) {
          actualW = rect.width;
          actualH = rect.width / imgRatio;
          offsetY = (rect.height - actualH) / 2;
        } else {
          actualH = rect.height;
          actualW = rect.height * imgRatio;
          offsetX = (rect.width - actualW) / 2;
        }
      }

      clickX -= offsetX;
      clickY -= offsetY;
      renderW = actualW;
      renderH = actualH;
    }

    const x = (clickX / renderW) * 100;
    const y = (clickY / renderH) * 100;

    // Ignore clicks outside the actual image
    if (x < 0 || x > 100 || y < 0 || y > 100) return;

    onPick({
      x: round(clamp(x, 0, 100), 1),
      y: round(clamp(y, 0, 100), 1),
    });
  });
}

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, Number.isFinite(n) ? n : min));
}

// Computes Euclidean distance between two 2D points (x/y are percent coordinates)
function distance2D(x1, y1, x2, y2) {
  const dx = Number(x1) - Number(x2);
  const dy = Number(y1) - Number(y2);
  return Math.sqrt(dx * dx + dy * dy);
}

function setupImageLightbox() {
  if (document.getElementById('imageLightbox')) return;

  const modal = document.createElement('div');
  modal.id = 'imageLightbox';
  modal.className = 'image-lightbox hidden';
  modal.innerHTML = '<img alt="Zoomed question image" />';
  document.body.appendChild(modal);

  const modalImg = modal.querySelector('img');

  const close = () => {
    modal.classList.add('hidden');
    if (modalImg) modalImg.src = '';
  };

  modal.addEventListener('click', close);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !modal.classList.contains('hidden')) close();
  });

  document.addEventListener('click', (e) => {
    const zoomableEl = e.target?.closest?.('[data-zoomable="1"]');
    if (!zoomableEl) return;
    const src = zoomableEl.dataset.bgImageSrc || (zoomableEl instanceof HTMLImageElement ? zoomableEl.src : null);
    if (!src) return;
    modalImg.src = src;
    modal.classList.remove('hidden');
  });
}

function round(n, d = 0) {
  const p = 10 ** d;
  return Math.round(n * p) / p;
}

// ── Listening sections (homework) ──────────────────────────────────────────
// A run of questions sharing one recording shows as one scrolling sheet, like
// an exam paper: the player and "N of M answered" in a sticky strip, every
// question stacked below. Each change autosaves; "Submit section" locks it
// (the server refuses later answers), and only then do instant marks appear.
// Live games use the same sheet: answers save as drafts on the room, the
// recording plays on the projector, and the teacher's reveal starts the class
// correction: each question's mark comes as the projector shows its answer.
const listeningSheet = { el: null, sectionId: '', mode: 'assignment', audio: null, playing: false, saveTimers: new Map(), pendingSaves: new Set(), busy: false, confirmDialog: null, live: null, liveAnswers: {}, liveKey: '', reviewCurrent: null };

function liveListeningLocked(L) {
  return !!(L?.submitted || L?.closed);
}

// Everything that changes what a live sheet shows: the sheet is redrawn when it does.
function liveListeningStage(L) {
  return JSON.stringify([liveListeningLocked(L), !!L?.closed, L?.review || null, L?.marks || null, L?.heard || null]);
}

function maybeRenderLiveListeningSheet(state) {
  const L = state?.phase === 'question' ? state.listening : null;
  if (!L?.section) return false;
  // A new visit to the section (new start time) starts from the room's drafts.
  const key = `${L.section.id}|${state.questionStartedAt || ''}`;
  if (listeningSheet.liveKey !== key) {
    listeningSheet.liveKey = key;
    listeningSheet.reviewCurrent = null;
    listeningSheet.liveAnswers = { ...(L.answers || {}) };
    listeningSheet.saveTimers.forEach((e) => clearTimeout(e.timer));
    listeningSheet.saveTimers.clear();
  }
  listeningSheet.live = L;
  listeningSheet.mode = 'live';
  stopJoinTimer();
  const info = { section: L.section, first: L.first, last: L.last };
  const stage = liveListeningStage(L);
  if (listeningSheet.el && listeningSheet.sectionId === L.section.id && listeningSheet.el.dataset.locked === stage) {
    updateListeningProgress(info);
    return true;
  }
  renderListeningSheet(info);
  return true;
}

function assignmentListeningInfo(attempt, qIndex) {
  const quiz = attempt?.assignment?.quiz || {};
  const questions = Array.isArray(quiz.questions) ? quiz.questions : [];
  const id = questions[qIndex]?.listeningSection;
  if (!id) return null;
  const section = (Array.isArray(quiz.listeningSections) ? quiz.listeningSections : []).find((s) => s.id === id);
  if (!section) return null;
  let first = qIndex;
  let last = qIndex;
  while (first > 0 && questions[first - 1]?.listeningSection === id) first -= 1;
  while (last < questions.length - 1 && questions[last + 1]?.listeningSection === id) last += 1;
  return { section, first, last };
}

function listeningSectionLocked(attempt, sectionId) {
  return !!(attempt?.submitted || live.player.assignment?.reviewMode || attempt?.sectionsSubmitted?.[sectionId]);
}

// Questions of a submitted section count as done for navigation: they can't be
// answered any more, so the "unanswered" prompts must not send students back.
function assignmentLockedIndexes(attempt) {
  const quiz = attempt?.assignment?.quiz || {};
  const done = attempt?.sectionsSubmitted || {};
  const out = [];
  (Array.isArray(quiz.questions) ? quiz.questions : []).forEach((q, i) => {
    if (q?.listeningSection && done[q.listeningSection]) out.push(i);
  });
  return out;
}

// A submitted attempt has nothing after its last listening part: Continue
// there opened the same sheet again, for ever. It opens the finished screen
// instead, and the refresh keeps it. Review keeps the sheet (no Continue).
function assignmentListeningDone() {
  const as = live.player.assignment;
  return !!(as?.attemptId && as.listeningDoneAttempt === as.attemptId
    && as.state?.attempt?.submitted && !as.reviewMode && !as.retake?.active);
}

// The finished screen of a submitted listening attempt, as Submit assignment
// shows it: the message, the score and the results drawer (which the sheet
// covers). True when it took over from renderPlayerState.
function maybeRenderListeningFinished(state) {
  if (!assignmentListeningDone()) return false;
  cancelPendingAssignmentQuestionAutoplay();
  stopAssignmentQuestionAudioPlayback();
  stopJoinTimer();
  const total = Number(state.totalQuestions || 0);
  const done = new Set((state.answeredQIndexes || []).map(Number)).size;
  if (joinTimerEl) joinTimerEl.textContent = t('Time: —');
  if (joinProgressEl) joinProgressEl.textContent = t('Completed {done} / {total}', { done, total });
  if (joinPromptEl) joinPromptEl.textContent = t('End of quiz 🎉');
  if (joinAnswersEl) joinAnswersEl.innerHTML = '';
  [assignmentPrevBtn, assignmentNextBtn, assignmentNextPendingBtn].forEach((btn) => btn?.classList.add('hidden'));
  const isGame = !!live.player.game;
  if (assignmentBannerEl) {
    assignmentBannerEl.classList.remove('hidden');
    assignmentBannerEl.textContent = isGame ? t('That was the last question.') : 'Assignment submitted. Waiting for teacher review.';
  }
  if (isGame) {
    setJoinStatusHud(t('Well played! 🎉'), 'ok');
    showAssignmentCompleteMessage(t('See your score and your answers.'), { title: t('Well played! 🎉'), submitted: true });
  } else {
    setJoinStatusHud('Assignment submitted ✅', 'ok');
    showAssignmentCompleteMessage('Assignment submitted ✅', { title: 'Assignment submitted 🎉', submitted: true });
  }
  return true;
}

function closeListeningSheet() {
  listeningSheet.confirmDialog?.close();
  if (!listeningSheet.el) return;
  flushListeningSaves();
  if (listeningSheet.audio) {
    try { listeningSheet.audio.pause(); } catch {}
  }
  listeningSheet.audio = null;
  listeningSheet.playing = false;
  listeningSheet.el.remove();
  listeningSheet.el = null;
  listeningSheet.sectionId = '';
  document.body.classList.remove('listening-sheet-open');
}

// Called first thing by renderPlayerState; true when the sheet took over.
function maybeRenderListeningSheet(state) {
  if (live.player.mode !== 'assignment') {
    if (maybeRenderLiveListeningSheet(state)) return true;
    closeListeningSheet();
    return false;
  }
  listeningSheet.mode = 'assignment';
  const as = live.player.assignment;
  const attempt = as?.state?.attempt;
  // Adaptive attempts serve a section whole, as a level block (LISTENING_MODE_PLAN.md section 10).
  const info = (live.player.mode === 'assignment' && state?.phase === 'question' && !as?.retake?.active && !assignmentListeningDone())
    ? assignmentListeningInfo(attempt, Number(state.currentIndex || 0)) : null;
  if (!info) {
    closeListeningSheet();
    return false;
  }
  // Autosaved drafts can fill every answer while the student is still typing.
  // Only a submitted section may give way to the end-of-quiz screen.
  const locked = listeningSectionLocked(attempt, info.section.id);
  const total = Number(state.totalQuestions || 0);
  const done = new Set((state.answeredQIndexes || []).map(Number));
  if (locked && total > 0 && done.size >= total && !attempt.submitted && !as.pendingComplete && !as.bypassAllAnsweredScreen) {
    closeListeningSheet();
    return false;
  }
  cancelPendingAssignmentQuestionAutoplay();
  stopAssignmentQuestionAudioPlayback();
  // No answering music under a recording. The next question shown after the
  // sheet (forward or back) counts as new, so its music starts again.
  stopAllAssignmentAmbient();
  lastRenderedQuestionIndex = -1;
  stopJoinTimer();
  // The 5-second state refresh must not rebuild the sheet under the student's
  // fingers: keep it, re-apply edits not saved yet, refresh the count.
  if (listeningSheet.el && listeningSheet.sectionId === info.section.id && listeningSheet.el.dataset.locked === String(locked)) {
    attempt.answersByQ = attempt.answersByQ || {};
    listeningSheet.saveTimers.forEach((entry, i) => {
      attempt.answersByQ[String(i)] = { ...(attempt.answersByQ[String(i)] || {}), answer: entry.answer };
    });
    updateListeningProgress(info);
    return true;
  }
  renderListeningSheet(info);
  return true;
}

function listeningSavedAnswer(qIndex) {
  if (listeningSheet.mode === 'live') return listeningSheet.liveAnswers[String(qIndex)];
  const raw = live.player.assignment.state?.attempt?.answersByQ || {};
  return raw[String(qIndex)]?.answer;
}

function renderListeningSheet(info) {
  // A teacher closing the section or navigation invalidates an open confirmation.
  listeningSheet.confirmDialog?.close();
  const isLive = listeningSheet.mode === 'live';
  const L = listeningSheet.live;
  const attempt = isLive ? null : live.player.assignment.state.attempt;
  const { section, first, last } = info;
  const locked = isLive ? liveListeningLocked(L) : listeningSectionLocked(attempt, section.id);
  const sameSection = listeningSheet.el && listeningSheet.sectionId === section.id;
  const keepAudio = sameSection ? listeningSheet.audio : null;
  const scrollTop = sameSection ? listeningSheet.el.scrollTop : 0;
  if (listeningSheet.el) {
    listeningSheet.el.remove();
    listeningSheet.el = null;
  }
  if (!sameSection && listeningSheet.audio) {
    try { listeningSheet.audio.pause(); } catch {}
    listeningSheet.audio = null;
    listeningSheet.playing = false;
  }
  listeningSheet.audio = keepAudio || listeningSheet.audio;
  listeningSheet.sectionId = section.id;

  const el = document.createElement('div');
  el.id = 'listeningSheet';
  el.className = 'listening-sheet' + (locked ? ' is-locked' : '');
  el.dataset.locked = isLive ? liveListeningStage(L) : String(locked);
  el.setAttribute('role', 'region');
  el.setAttribute('aria-label', section.title || t('Listening'));

  const strip = document.createElement('div');
  strip.className = 'ls-strip';
  const head = document.createElement('div');
  head.className = 'ls-strip-head';
  const title = document.createElement('div');
  title.className = 'ls-title';
  title.textContent = `🎧 ${section.title || t('Listening')}`;
  const range = document.createElement('div');
  range.className = 'ls-range';
  range.textContent = first === last
    ? t('Question {n}', { n: first + 1 })
    : t('Questions {from}–{to}', { from: first + 1, to: last + 1 });
  head.append(title, range);
  const playerWrap = document.createElement('div');
  playerWrap.className = 'ls-player';
  const progress = document.createElement('div');
  progress.className = 'ls-answered';
  strip.append(head, playerWrap, progress);
  el.appendChild(strip);

  const pageEl = document.createElement('div');
  pageEl.className = 'ls-page';
  if (section.text) {
    const instr = document.createElement('p');
    instr.className = 'ls-instruction';
    instr.textContent = section.text;
    pageEl.appendChild(instr);
  }
  if (locked) {
    const note = document.createElement('p');
    note.className = 'ls-locked-note';
    if (isLive && !L.closed) note.textContent = t('Submitted ✅ Wait for your teacher to move on.');
    else if (isLive && L.review) note.textContent = t('Correction: your teacher shows the answers one by one.');
    else if (isLive) note.textContent = t('Your teacher has closed this section.');
    else note.textContent = t('This section is submitted. You can look at it but not change it.');
    pageEl.appendChild(note);
  }

  let questions;
  let marks;
  if (isLive) {
    questions = [];
    (L.questions || []).forEach((q, k) => { questions[first + k] = q; });
    marks = new Map(Object.entries(L.marks || {}).map(([i, m]) => [Number(i), m.teacher
      ? { liveTeacher: { graded: !!m.graded, pointsAwarded: m.pointsAwarded, correction: m.correction } }
      : m]));
  } else {
    questions = attempt.assignment.quiz.questions;
    marks = new Map((attempt.answersWithCorrectness || []).map((a) => [Number(a.qIndex), a]));
  }
  // During the class correction a question's mark waits for its reveal, and
  // the question being corrected stands out.
  const review = isLive && L.closed ? L.review : null;
  const revealed = review ? new Set(review.revealed || []) : null;
  for (let i = first; i <= last; i += 1) {
    pageEl.appendChild(renderListeningQuestion(questions[i], i, locked, marks.get(i), {
      pending: !!(revealed && !revealed.has(i)),
      current: review?.current === i,
    }));
  }

  const status = document.createElement('div');
  status.className = 'ls-status';
  status.setAttribute('aria-live', 'polite');
  const actions = document.createElement('div');
  actions.className = 'ls-actions';
  // An adaptive attempt only goes forward.
  if (first > 0 && !isLive && !isAdaptiveAssignmentOpen()) {
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'ls-btn ls-btn-quiet';
    back.textContent = t('← Previous question');
    back.addEventListener('click', () => leaveListeningSheet(first - 1));
    actions.appendChild(back);
  }
  const main = document.createElement('button');
  main.type = 'button';
  main.className = 'ls-btn ls-btn-main';
  if (isLive && locked) {
    main.classList.add('hidden');
  } else if (!isLive && live.player.assignment.reviewMode && last >= questions.length - 1) {
    // Review's last part has nothing after it, like its disabled Next.
    main.classList.add('hidden');
  } else if (locked) {
    main.textContent = t('Continue →');
    main.addEventListener('click', () => leaveListeningSheet(last + 1, last));
  } else {
    main.textContent = t('Submit section');
    main.addEventListener('click', () => submitListeningSection(info));
  }
  actions.appendChild(main);
  pageEl.append(status, actions);
  el.appendChild(pageEl);

  document.body.appendChild(el);
  document.body.classList.add('listening-sheet-open');
  listeningSheet.el = el;
  if (isLive) playerWrap.textContent = t('🔊 Listen to the recording in class.');
  else renderListeningPlayer(playerWrap, section, attempt, locked);
  updateListeningProgress(info);
  el.scrollTop = scrollTop;
  if (review && listeningSheet.reviewCurrent !== review.current) {
    listeningSheet.reviewCurrent = review.current;
    el.querySelector(`.ls-q[data-q-index="${review.current}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
}

function listeningStatus(text, mode = '') {
  const s = listeningSheet.el?.querySelector('.ls-status');
  if (!s) return;
  s.textContent = text || '';
  s.dataset.mode = mode;
}

function listeningAnswered(answer) {
  if (answer == null) return false;
  if (Array.isArray(answer)) return answer.some((x) => String(x ?? '').trim() !== '');
  if (typeof answer === 'object') return !!String(answer.rewrite || '').trim();
  return String(answer).trim() !== '';
}

function updateListeningProgress(info) {
  const el = listeningSheet.el?.querySelector('.ls-answered');
  if (!el) return;
  const count = info.last - info.first + 1;
  let answered = 0;
  for (let i = info.first; i <= info.last; i += 1) if (listeningAnswered(listeningSavedAnswer(i))) answered += 1;
  el.textContent = t('{done} of {total} answered', { done: answered, total: count });
}

function renderListeningQuestion(q, qIndex, locked, mark, { pending = false, current = false } = {}) {
  const card = document.createElement('div');
  card.className = 'ls-q' + (current ? ' is-current' : '');
  card.dataset.qIndex = String(qIndex);
  const prompt = document.createElement('div');
  prompt.className = 'ls-q-prompt';
  const num = document.createElement('span');
  num.className = 'ls-q-num';
  num.textContent = `${qIndex + 1}.`;
  prompt.appendChild(num);
  if (q.type !== 'context_gap') {
    const p = document.createElement('span');
    p.textContent = ` ${q.prompt || ''}`;
    prompt.appendChild(p);
  }
  card.appendChild(prompt);

  const saved = listeningSavedAnswer(qIndex);
  const body = document.createElement('div');
  body.className = 'ls-q-body';
  const save = (answer, delay = 0) => queueListeningSave(qIndex, answer, delay);

  if (q.type === 'mcq' || q.type === 'tf' || q.type === 'multi') {
    const multi = q.type === 'multi';
    const picked = multi ? new Set(Array.isArray(saved) ? saved.map(Number) : []) : (saved == null ? null : Number(saved));
    // Shown shuffled; the saved answer is still the option's own index.
    listeningOptionOrder(q).forEach((i, pos) => {
      const a = q.answers[i] || {};
      const row = document.createElement('label');
      row.className = 'ls-option';
      const input = document.createElement('input');
      input.type = multi ? 'checkbox' : 'radio';
      input.name = `ls-q-${qIndex}`;
      input.value = String(i);
      input.checked = multi ? picked.has(i) : picked === i;
      input.disabled = locked;
      const letter = document.createElement('span');
      letter.className = 'ls-option-letter';
      letter.textContent = q.type === 'tf' ? '' : String.fromCharCode(65 + pos);
      const text = document.createElement('span');
      text.textContent = q.type === 'tf' ? t(String(a.text || '')) : String(a.text || '');
      row.append(input, letter, text);
      input.addEventListener('change', () => {
        if (multi) {
          const vals = [...body.querySelectorAll('input:checked')].map((x) => Number(x.value)).sort((x, y) => x - y);
          save(vals.length ? vals : null);
        } else {
          save(i);
        }
      });
      body.appendChild(row);
    });
  } else if (q.type === 'text' || q.type === 'error_hunt') {
    const isErrorHunt = q.type === 'error_hunt';
    const required = isErrorHunt
      ? Number(q.requiredErrors) || countErrorHuntRequiredTokens(q.prompt, [q.corrected, ...(q.correctedVariants || [])].filter(Boolean))
      : 0;
    const input = document.createElement(isErrorHunt ? 'textarea' : 'input');
    if (!isErrorHunt) input.type = 'text';
    input.className = isErrorHunt ? 'ls-input ls-textarea' : 'ls-input';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.value = isErrorHunt ? String(saved?.rewrite ?? (locked ? '' : q.prompt || '')) : String(saved ?? '');
    if (isErrorHunt) {
      input.id = `ls-error-hunt-${qIndex}`;
      input.rows = 2;
      input.placeholder = t('Write the sentence correctly');
      const label = document.createElement('label');
      label.htmlFor = input.id;
      label.textContent = required === 1
        ? t('Make {n} edit to fix the sentence:', { n: required })
        : t('Make {n} edits to fix the sentence:', { n: required });
      body.appendChild(label);
    }
    input.disabled = locked;
    input.addEventListener('input', () => {
      const v = input.value;
      save(isErrorHunt ? listeningErrorHuntAnswer(q, v) : v, 700);
    });
    input.addEventListener('blur', () => flushListeningSaves());
    if (isErrorHunt) {
      // One sentence, one line: Enter saves it now and does not break the line.
      input.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || e.isComposing) return;
        e.preventDefault();
        flushListeningSaves();
      });
    }
    body.appendChild(input);
    if (isErrorHunt && !locked) {
      const status = document.createElement('div');
      status.className = 'error-hunt-status';
      const counter = document.createElement('span');
      counter.id = `ls-error-hunt-count-${qIndex}`;
      counter.className = 'error-hunt-counter';
      counter.setAttribute('aria-live', 'polite');
      input.setAttribute('aria-describedby', counter.id);
      const updateEdits = () => {
        const { editedCount } = renderErrorHuntDiff(q.prompt || '', input.value);
        counter.innerHTML = t('<strong>{count}</strong> / {required} {label} made', {
          count: editedCount, required, label: required === 1 ? t('edit') : t('edits'),
        });
        counter.classList.toggle('error-hunt-counter-match', editedCount === required);
        counter.classList.toggle('error-hunt-counter-over', editedCount > required);
      };
      input.addEventListener('input', updateEdits);
      updateEdits();
      status.appendChild(counter);
      body.appendChild(status);
    }
  } else if (q.type === 'open') {
    const ta = document.createElement('textarea');
    ta.className = 'ls-input ls-textarea';
    ta.rows = 3;
    ta.value = String(saved ?? '');
    ta.disabled = locked;
    ta.addEventListener('input', () => save(ta.value, 900));
    ta.addEventListener('blur', () => flushListeningSaves());
    body.appendChild(ta);
  } else if (q.type === 'context_gap') {
    const count = Math.max(1, Math.min(10, Number(q.gapCount || 1)));
    const holder = document.createElement('div');
    holder.className = 'ls-gap-text';
    renderInlineContextGapInputs(holder, q.prompt, count, 'lsGap');
    const inputs = [...holder.querySelectorAll('[data-ls-gap]')];
    inputs.forEach((input) => {
      const i = Number(input.dataset.lsGap);
      if (Array.isArray(saved) && saved[i] != null) input.value = String(saved[i]);
      input.readOnly = false;
      input.disabled = locked;
      input.addEventListener('input', () => {
        const vals = inputs.map((x) => String(x.value || '').trim());
        save(vals.some(Boolean) ? vals : null, 700);
      });
      input.addEventListener('blur', () => flushListeningSaves());
    });
    prompt.appendChild(holder);
  } else if (q.type === 'match_pairs') {
    const lefts = Array.isArray(q.leftItems) ? q.leftItems : [];
    const rights = Array.isArray(q.rightOptions) ? q.rightOptions : [];
    const selects = [];
    lefts.forEach((left, i) => {
      const row = document.createElement('label');
      row.className = 'ls-pair';
      const l = document.createElement('span');
      l.className = 'ls-pair-left';
      l.textContent = left;
      const sel = document.createElement('select');
      sel.className = 'ls-select';
      sel.disabled = locked;
      const blank = document.createElement('option');
      blank.value = '';
      blank.textContent = '—';
      sel.appendChild(blank);
      rights.forEach((r) => {
        const o = document.createElement('option');
        o.value = r;
        o.textContent = r;
        sel.appendChild(o);
      });
      if (Array.isArray(saved) && saved[i]) sel.value = String(saved[i]);
      sel.addEventListener('change', () => {
        const vals = selects.map((s) => s.value);
        save(vals.some(Boolean) ? vals : null);
      });
      selects.push(sel);
      row.append(l, sel);
      body.appendChild(row);
    });
  }
  card.appendChild(body);

  if (locked && !pending) {
    const fb = document.createElement('div');
    fb.className = 'ls-q-mark';
    const answered = listeningAnswered(saved);
    const isLive = listeningSheet.mode === 'live';
    const teacherOnly = !!mark?.liveTeacher || q.type === 'open';
    const stored = isLive ? null : live.player.assignment.state?.attempt?.answersByQ?.[String(qIndex)];
    const grade = isLive ? mark?.liveTeacher : stored?.teacherGrade;
    // 🤖 As on the one-question screen, a teacher's own feedback replaces the note.
    const aiNote = stored?.ai && !String(grade?.correction || '').trim() && !grade?.correctionAudioKey
      ? aiNoteBox(stored.ai, grade, Number(q.points || 0)) : null;
    if (mark && !teacherOnly) markListeningAnswer(card, q, mark);
    // As on the one-question screen: an open answer always shows its grade,
    // an auto-marked one only when the teacher wrote or recorded something.
    // An AI score shows in its note instead.
    if (grade?.graded && grade.by !== 'ai' && (teacherOnly || grade.correction || grade.correctionAudioKey)) {
      const studentText = typeof saved === 'object' && saved ? String(saved.rewrite || '') : String(saved ?? '');
      const box = teacherFeedbackBox(grade, Number(q.points || 0), studentText);
      box.classList.add('ls-reveal');
      card.appendChild(box);
    } else if (teacherOnly && answered && !aiNote) {
      fb.textContent = t('Your teacher will mark this one.');
    } else if (!mark && !answered && !(isLive && !listeningSheet.live?.closed)) {
      fb.textContent = t('Not answered');
    }
    if (fb.textContent) card.appendChild(fb);
    if (aiNote) {
      aiNote.classList.add('ls-reveal');
      card.appendChild(aiNote);
    }
    // Live correction: the words of the moment, once the teacher shows them.
    const heard = listeningSheet.mode === 'live' ? listeningSheet.live?.heard?.[qIndex] : null;
    if (Array.isArray(heard) && heard.length) card.appendChild(listeningHeardBox(heard));
  }
  return card;
}

// A submitted section's marks, drawn like the one-question screen's: the
// answer itself turns green or red, a missed choice gets a dashed green
// outline, a wrong gap gets its answers beside it, and a wrong typed answer
// gets a "Correct Answer" box. mark.correctAnswer is the server's summary
// ("2. Paris", "left→right | …", "dreamed, dreamt | apples").
function markListeningAnswer(card, q, mark) {
  const right = mark.correct === true;
  const correctText = String(mark.correctAnswer || '').trim();
  const paint = (el, ok) => el?.classList.add(ok ? 'correct-highlight' : 'incorrect-highlight');

  if (['mcq', 'tf', 'multi'].includes(q.type)) {
    const correctIndexes = new Set();
    (q.type === 'multi' ? correctText.split(' | ') : [correctText]).forEach((part) => {
      const m = part.trim().match(/^(\d+)\./);
      if (m) correctIndexes.add(Number(m[1]) - 1);
    });
    if (!correctIndexes.size) (q.answers || []).forEach((a, i) => { if (a?.correct) correctIndexes.add(i); });
    card.querySelectorAll('.ls-option').forEach((row) => {
      const input = row.querySelector('input');
      const isCorrect = correctIndexes.has(Number(input?.value));
      if (!correctIndexes.size) {
        if (input?.checked) paint(row, right);
        return;
      }
      if (input?.checked) paint(row, isCorrect);
      else row.classList.add(isCorrect ? 'correct-missed' : 'ignored-option');
    });
    return;
  }

  if (q.type === 'context_gap') {
    const accepted = right ? [] : contextGapAcceptedFromReveal(correctText, q);
    card.querySelectorAll('[data-ls-gap]').forEach((field) => {
      if (right) { paint(field, true); return; }
      const options = accepted[Number(field.dataset.lsGap)] || [];
      const guess = normalizeTextAnswer(field.value);
      const ok = !!guess && options.some((o) => normalizeTextAnswer(o) === guess);
      paint(field, ok);
      if (ok || !options.length) return;
      const hint = document.createElement('span');
      hint.className = 'context-gap-accepted';
      hint.textContent = `✓ ${options.join(' / ')}`;
      field.insertAdjacentElement('afterend', hint);
    });
  } else if (q.type === 'match_pairs') {
    const rightFor = new Map();
    (Array.isArray(q.pairs) ? q.pairs : []).forEach((p) => rightFor.set(String(p?.left || '').trim(), String(p?.right || '').trim()));
    correctText.split(' | ').forEach((part) => {
      const at = part.indexOf('→');
      if (at > 0) rightFor.set(part.slice(0, at).trim(), part.slice(at + 1).trim());
    });
    const lefts = Array.isArray(q.leftItems) ? q.leftItems : [];
    card.querySelectorAll('.ls-select').forEach((sel, i) => {
      const correct = rightFor.get(String(lefts[i] || '').trim());
      if (!sel.value) return;
      if (right || !correct) paint(sel, right);
      else paint(sel, normalizeTextAnswer(sel.value) === normalizeTextAnswer(correct));
    });
  } else {
    paint(card.querySelector('.ls-input'), right);
  }

  if (right || !correctText) return;
  const box = document.createElement('div');
  box.className = 'student-answer-reveal student-answer-reveal--bad ls-reveal';
  const title = document.createElement('div');
  title.className = 'student-answer-reveal-title';
  title.textContent = t('Correct Answer');
  const content = document.createElement('div');
  content.className = 'student-answer-reveal-content';
  content.textContent = correctText;
  box.append(title, content);
  card.appendChild(box);
}

function listeningHeardBox(lines) {
  const box = document.createElement('div');
  box.className = 'ls-heard';
  const label = document.createElement('span');
  label.className = 'ls-heard-label';
  label.textContent = t('You heard:');
  box.appendChild(label);
  lines.forEach((line) => {
    const p = document.createElement('p');
    if (line?.who) {
      const who = document.createElement('strong');
      who.textContent = `${line.who}: `;
      p.appendChild(who);
    }
    p.appendChild(document.createTextNode(String(line?.text || '')));
    box.appendChild(p);
  });
  return box;
}

// Same rule as the one-question screen: the changed words are the "found" errors.
function listeningErrorHuntAnswer(q, rewriteRaw) {
  const rewrite = String(rewriteRaw || '').trim();
  if (!rewrite) return null;
  const origTokens = tokenizeWords(String(q.prompt || '').trim());
  const rewriteTokens = tokenizeWords(rewrite);
  const selected = [];
  const maxLen = Math.max(origTokens.length, rewriteTokens.length);
  for (let i = 0; i < maxLen; i += 1) {
    if ((origTokens[i] || '') !== (rewriteTokens[i] || '')) selected.push(i < origTokens.length ? i : origTokens.length - 1);
  }
  return { rewrite, selectedTokens: selected };
}

function queueListeningSave(qIndex, answer, delay) {
  const timers = listeningSheet.saveTimers;
  if (timers.has(qIndex)) clearTimeout(timers.get(qIndex).timer);
  const entry = { answer, timer: null };
  entry.timer = setTimeout(() => {
    timers.delete(qIndex);
    sendListeningSave(qIndex, answer);
  }, delay);
  timers.set(qIndex, entry);
  // Count it as answered straight away; the server copy follows.
  if (listeningSheet.mode === 'live') {
    listeningSheet.liveAnswers[String(qIndex)] = answer;
    const L = listeningSheet.live;
    if (L) updateListeningProgress({ section: L.section, first: L.first, last: L.last });
    return;
  }
  const attempt = live.player.assignment.state?.attempt;
  if (attempt) {
    attempt.answersByQ = attempt.answersByQ || {};
    attempt.answersByQ[String(qIndex)] = { ...(attempt.answersByQ[String(qIndex)] || {}), answer };
    const info = assignmentListeningInfo(attempt, qIndex);
    if (info) updateListeningProgress(info);
  }
}

function flushListeningSaves() {
  const timers = listeningSheet.saveTimers;
  [...timers.entries()].forEach(([qIndex, entry]) => {
    clearTimeout(entry.timer);
    timers.delete(qIndex);
    sendListeningSave(qIndex, entry.answer);
  });
  return Promise.all([...listeningSheet.pendingSaves]);
}

function sendListeningSave(qIndex, answer) {
  if (listeningSheet.mode === 'live') {
    const L = listeningSheet.live;
    if (!L || !live.player.pin || !live.player.token) return;
    // In live a cleared answer is saved too: the room keeps one draft per question.
    const p = api('/api/section/answer', {
      method: 'POST',
      headers: { 'X-Player-Token': live.player.token },
      body: { pin: live.player.pin, playerId: live.player.id, sectionId: L.section.id, qIndex, answer },
    })
      .then(() => listeningStatus(t('Saved ✓'), 'ok'))
      .catch((err) => listeningStatus(String(err?.message || t('Could not save. Check your connection.')), 'bad'))
      .finally(() => listeningSheet.pendingSaves.delete(p));
    listeningSheet.pendingSaves.add(p);
    return;
  }
  const code = String(live.player.assignment.code || '').trim();
  const attemptId = String(live.player.assignment.attemptId || '').trim();
  if (!code || !attemptId) return;
  // A cleared answer is just left unsaved: the server has no "unanswer".
  if (!listeningAnswered(answer)) return;
  const p = api('/api/assignment/answer', { method: 'POST', body: { code, attemptId, qIndex, answer } })
    .then((data) => {
      if (data?.attempt && live.player.assignment.state) {
        const local = live.player.assignment.state.attempt?.answersByQ || {};
        // Keep newer local edits typed while this save was in flight.
        const merged = { ...(data.attempt.answersByQ || {}) };
        listeningSheet.saveTimers.forEach((entry, i) => { merged[String(i)] = { ...(merged[String(i)] || {}), answer: local[String(i)]?.answer ?? entry.answer }; });
        data.attempt.answersByQ = merged;
        live.player.assignment.state.attempt = data.attempt;
      }
      listeningStatus(t('Saved ✓'), 'ok');
    })
    .catch((err) => {
      listeningStatus(String(err?.message || t('Could not save. Check your connection.')), 'bad');
    })
    .finally(() => listeningSheet.pendingSaves.delete(p));
  listeningSheet.pendingSaves.add(p);
}

function leaveListeningSheet(target, fromIndex = null) {
  flushListeningSaves();
  const as = live.player.assignment;
  as.pendingComplete = false;
  if (fromIndex != null) {
    // Moving on from the section: the normal "next" logic decides (end of quiz,
    // the unanswered reminder…), as if leaving its last question.
    const attempt = as.state?.attempt;
    const total = Number(attempt?.assignment?.totalQuestions || attempt?.assignment?.quiz?.questions?.length || 0);
    if (attempt?.submitted && !as.reviewMode && fromIndex >= total - 1) as.listeningDoneAttempt = as.attemptId;
    as.currentIndex = fromIndex;
    closeListeningSheet();
    moveAssignmentIndex(1);
    return;
  }
  as.currentIndex = Math.max(0, target);
  closeListeningSheet();
  const mapped = mapAssignmentStateToPlayerState();
  if (mapped) renderPlayerState(mapped);
}

function confirmListeningSubmission(message) {
  return new Promise((resolve) => {
    const previousFocus = document.activeElement;
    const dialog = document.createElement('dialog');
    dialog.className = 'ls-submit-dialog';
    dialog.setAttribute('aria-labelledby', 'ls-submit-title');
    dialog.setAttribute('aria-describedby', 'ls-submit-warning');
    const title = document.createElement('h2');
    title.id = 'ls-submit-title';
    title.textContent = t('Submit section');
    const warning = document.createElement('p');
    warning.id = 'ls-submit-warning';
    warning.textContent = message;
    const actions = document.createElement('div');
    actions.className = 'ls-actions';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'ls-btn ls-btn-quiet';
    cancel.textContent = t('Keep working');
    cancel.autofocus = true;
    cancel.addEventListener('click', () => dialog.close());
    const submit = document.createElement('button');
    submit.type = 'button';
    submit.className = 'ls-btn ls-btn-main';
    submit.textContent = t('Submit section');
    submit.addEventListener('click', () => dialog.close('submit'));
    actions.append(cancel, submit);
    dialog.append(title, warning, actions);
    dialog.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault();
      if (e.key === 'Tab') {
        if (e.shiftKey && document.activeElement === cancel) {
          e.preventDefault();
          submit.focus();
        } else if (!e.shiftKey && document.activeElement === submit) {
          e.preventDefault();
          cancel.focus();
        }
      }
    });
    dialog.addEventListener('close', () => {
      if (listeningSheet.confirmDialog === dialog) listeningSheet.confirmDialog = null;
      dialog.remove();
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
      resolve(dialog.returnValue === 'submit');
    }, { once: true });
    listeningSheet.confirmDialog = dialog;
    document.body.appendChild(dialog);
    dialog.showModal(); // The rest of the quiz is inert while confirming.
    cancel.focus({ preventScroll: true });
  });
}

async function submitListeningSection(info) {
  if (listeningSheet.busy || !listeningSheet.el || listeningSheet.sectionId !== info.section.id) return;
  const locked = listeningSheet.mode === 'live'
    ? liveListeningLocked(listeningSheet.live)
    : listeningSectionLocked(live.player.assignment.state?.attempt, info.section.id);
  if (locked) return;
  const sheet = listeningSheet.el;
  const count = info.last - info.first + 1;
  let blank = 0;
  for (let i = info.first; i <= info.last; i += 1) if (!listeningAnswered(listeningSavedAnswer(i))) blank += 1;
  const ask = blank > 0
    ? (blank === 1 ? t('1 question unanswered. Submit the section anyway? You can\'t change it afterwards.') : t('{n} questions unanswered. Submit the section anyway? You can\'t change it afterwards.', { n: blank }))
    : t('Submit this section? You can\'t change it afterwards.');
  listeningSheet.busy = true;
  try {
    if (!await confirmListeningSubmission(ask) || listeningSheet.el !== sheet) return;
    listeningStatus(t('Submitting…'));
    await flushListeningSaves();
    // The teacher may have moved on while the last drafts were saving.
    if (listeningSheet.el !== sheet) return;
    if (listeningSheet.mode === 'live') {
      const data = await api('/api/section/submit', {
        method: 'POST',
        headers: { 'X-Player-Token': live.player.token },
        body: { pin: live.player.pin, playerId: live.player.id, sectionId: info.section.id },
      });
      if (data?.state) applyLivePlayerState(data.state);
      return;
    }
    const code = String(live.player.assignment.code || '').trim();
    const attemptId = String(live.player.assignment.attemptId || '').trim();
    const st = live.player.assignment.state;
    // 🤖 The AI reads the section before it locks: a few seconds, nothing more to type.
    const aiCheck = !!st.attempt?.assignment?.aiCheck;
    const held = aiCheck ? [...sheet.querySelectorAll('.ls-q, .ls-actions')] : [];
    held.forEach((el) => { el.inert = true; });
    const aiTimer = aiCheck ? setTimeout(() => listeningStatus(t('Checking your answers…')), 700) : null;
    const data = await api('/api/assignment/submit-section', { method: 'POST', body: { code, attemptId, sectionId: info.section.id } })
      .finally(() => {
        clearTimeout(aiTimer);
        held.forEach((el) => { el.inert = false; });
      });
    if (data?.attempt) st.attempt = data.attempt;
    // Instant feedback on the quiz's last part: show the marks on the sheet
    // first; Continue then opens the end-of-quiz screen.
    if (st.attempt?.assignment?.feedbackMode === 'instant') live.player.assignment.pendingComplete = true;
    else {
      // /play games keep nothing on the server: lock it here.
      st.attempt.sectionsSubmitted = { ...(st.attempt.sectionsSubmitted || {}), [info.section.id]: Date.now() };
    }
    if (listeningSheet.audio) {
      try { listeningSheet.audio.pause(); } catch {}
    }
    listeningSheet.playing = false;
    renderListeningSheet(assignmentListeningInfo(st.attempt, info.first) || info);
    listeningStatus(count > 1 ? t('Section submitted ✅') : t('Answer submitted ✅'), 'ok');
    listeningSheet.el?.scrollTo({ top: 0, behavior: 'smooth' });
  } catch (err) {
    listeningStatus(String(err?.message || t('Could not submit the section.')), 'bad');
  } finally {
    listeningSheet.busy = false;
  }
}

function formatListeningTime(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// Unlimited plays: the browser's own player (pause, seek). Limited: our own
// player with a bar you can't drag, "Play 1 of 2", and pause only if allowed.
// A play counts on the server when it starts, so reloading never resets it.
// Playback speed, 85%–100% in 1% steps, when the teacher allows it.
// Remembered per section while the sheet is open.
function addListeningSpeed(wrap, section, audio) {
  const rates = (listeningSheet.rates ||= {});
  const rate = section.speedAllowed === false ? 100 : (rates[section.id] || 100);
  let current = rate;
  const apply = () => {
    const speed = current / 100;
    if (audio.defaultPlaybackRate !== speed) audio.defaultPlaybackRate = speed;
    if (audio.playbackRate !== speed) audio.playbackRate = speed;
    audio.preservesPitch = true;
  };
  // Media loading and native controls can reset the actual rate while the
  // dial still shows a slowdown. Keep the selected rate in charge, including
  // when playback starts. Replacing these handlers also handles sheet redraws.
  audio.controlsList?.add('noplaybackrate');
  audio.onratechange = apply;
  audio.onplaying = apply;
  const set = (v) => {
    current = Math.max(85, Math.min(100, Math.round(v)));
    rates[section.id] = current;
    apply();
    slider.value = String(current);
    label.textContent = `${current}%`;
  };
  apply();
  if (section.speedAllowed === false) return;
  const box = document.createElement('div');
  box.className = 'ls-speed';
  const name = document.createElement('span');
  name.textContent = `🐢 ${t('Speed')}`;
  const minus = document.createElement('button');
  minus.type = 'button';
  minus.className = 'ls-speed-step';
  minus.textContent = '−';
  minus.setAttribute('aria-label', t('Slower'));
  const slider = document.createElement('input');
  slider.type = 'range';
  slider.min = '85';
  slider.max = '100';
  slider.step = '1';
  slider.setAttribute('aria-label', t('Playback speed'));
  const plus = document.createElement('button');
  plus.type = 'button';
  plus.className = 'ls-speed-step';
  plus.textContent = '+';
  plus.setAttribute('aria-label', t('Faster'));
  const label = document.createElement('span');
  label.className = 'ls-speed-value';
  const reset = document.createElement('button');
  reset.type = 'button';
  reset.className = 'ls-speed-reset';
  reset.textContent = t('Normal');
  slider.addEventListener('input', () => set(Number(slider.value)));
  slider.addEventListener('change', () => set(Number(slider.value)));
  minus.addEventListener('click', () => set(current - 1));
  plus.addEventListener('click', () => set(current + 1));
  reset.addEventListener('click', () => set(100));
  box.append(name, minus, slider, plus, label, reset);
  wrap.appendChild(box);
  set(rate);
}

function renderListeningPlayer(wrap, section, attempt, locked) {
  wrap.innerHTML = '';
  if (!section.audioUrl) {
    wrap.textContent = t('No recording in this section yet.');
    return;
  }
  const allowed = Number(section.playsAllowed || 0);
  // Once the section is submitted the recording is free to replay for review.
  if (!allowed || locked) {
    let audio = listeningSheet.audio;
    if (!audio || !audio.controls) {
      if (audio) { try { audio.pause(); } catch {} }
      audio = document.createElement('audio');
      audio.controls = true;
      audio.preload = 'metadata';
      audio.src = section.audioUrl;
      listeningSheet.audio = audio;
    }
    audio.className = 'ls-native-audio';
    wrap.appendChild(audio);
    addListeningSpeed(wrap, section, audio);
    return;
  }

  let audio = listeningSheet.audio;
  if (!audio || audio.controls) {
    if (audio) { try { audio.pause(); } catch {} }
    audio = new Audio(section.audioUrl);
    audio.preload = 'auto';
    listeningSheet.audio = audio;
    listeningSheet.playing = false;
  }
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'ls-play-btn';
  const bar = document.createElement('div');
  bar.className = 'ls-bar';
  const fill = document.createElement('div');
  fill.className = 'ls-bar-fill';
  bar.appendChild(fill);
  const time = document.createElement('span');
  time.className = 'ls-time';
  const note = document.createElement('span');
  note.className = 'ls-plays';
  wrap.append(btn, bar, time, note);
  addListeningSpeed(wrap, section, audio);

  const plays = () => Number(live.player.assignment.state?.attempt?.listeningPlays?.[section.id] || 0);
  const midPlay = () => listeningSheet.playing || (audio.currentTime > 0 && !audio.ended);
  const refresh = () => {
    const used = plays();
    const left = Math.max(0, allowed - used);
    const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
    fill.style.width = dur ? `${Math.min(100, (audio.currentTime / dur) * 100)}%` : '0%';
    time.textContent = dur ? `${formatListeningTime(audio.currentTime)} / ${formatListeningTime(dur)}` : '';
    if (listeningSheet.playing) {
      btn.textContent = section.pauseAllowed ? `⏸ ${t('Pause')}` : `🔊 ${t('Playing…')}`;
      btn.disabled = !section.pauseAllowed;
    } else if (midPlay()) {
      btn.textContent = `▶ ${t('Resume')}`;
      btn.disabled = false;
    } else if (left > 0 && !locked) {
      btn.textContent = '▶ ' + t('Play {n} of {total}', { n: used + 1, total: allowed });
      btn.disabled = false;
    } else {
      btn.textContent = t('No plays left');
      btn.disabled = true;
    }
    note.textContent = midPlay()
      ? t('Play {n} of {total}', { n: Math.max(1, used), total: allowed })
      : (left > 0 ? (left === 1 ? t('1 play left') : t('{n} plays left', { n: left })) : '');
  };
  audio.ontimeupdate = refresh;
  audio.onloadedmetadata = refresh;
  audio.onplay = () => { listeningSheet.playing = true; refresh(); };
  audio.onpause = () => { listeningSheet.playing = false; refresh(); };
  audio.onended = () => {
    listeningSheet.playing = false;
    audio.currentTime = 0;
    refresh();
  };
  // No skipping: snap back if anything tries to seek.
  let lastTime = 0;
  audio.addEventListener('timeupdate', () => { if (!audio.seeking) lastTime = audio.currentTime; });
  audio.onseeking = () => { if (Math.abs(audio.currentTime - lastTime) > 1 && audio.currentTime !== 0) audio.currentTime = lastTime; };

  btn.addEventListener('click', async () => {
    if (listeningSheet.playing) {
      if (section.pauseAllowed) audio.pause();
      return;
    }
    if (midPlay()) {
      audio.play().catch(() => {});
      return;
    }
    if (plays() >= allowed) return;
    // Start at once (phones want play() inside the tap), count it on the server.
    audio.currentTime = 0;
    audio.play().catch(() => listeningStatus(t('The recording could not play.'), 'bad'));
    const st = live.player.assignment.state.attempt;
    st.listeningPlays = { ...(st.listeningPlays || {}), [section.id]: plays() + 1 };
    refresh();
    try {
      const data = await api('/api/assignment/listen', {
        method: 'POST',
        body: { code: live.player.assignment.code, attemptId: live.player.assignment.attemptId, sectionId: section.id },
      });
      if (Number.isFinite(Number(data?.plays))) st.listeningPlays[section.id] = Number(data.plays);
    } catch (err) {
      if (err?.data?.code === 'NO_PLAYS_LEFT') {
        audio.pause();
        audio.currentTime = 0;
        st.listeningPlays[section.id] = Number(err.data.plays || allowed);
        listeningStatus(t('No plays left'), 'bad');
      }
    }
    refresh();
  });
  refresh();
}


// Preview-only controls float above the real assignment; they never resize it.
let editorPreviewNavigation = null;
// Student payloads omit authoring IDs. Keep the preview's ID list separately,
// applying the attempt's display order without changing student question data.
function editorPreviewQuestions() {
  const attempt = live.player.assignment.state?.attempt;
  return (attempt?.assignment?.quiz?.questions || []).map((q, index) => ({
    ...q, id: editorPreviewNavigation?.questionIds?.[attempt.questionOrder?.[index] ?? index],
  }));
}
async function initEditorPreviewNavigation() {
  if (editorPreviewNavigation) return;
  const questionIds = await new Promise((resolve, reject) => {
    const receive = (e) => {
      if (e.origin !== location.origin || e.source !== window.opener
        || e.data?.type !== 'editor-preview-questions' || e.data.code !== live.player.assignment.code
        || !Array.isArray(e.data.questionIds)) return;
      clearTimeout(timer);
      window.removeEventListener('message', receive);
      resolve(e.data.questionIds);
    };
    const timer = setTimeout(() => {
      window.removeEventListener('message', receive);
      reject(new Error(t('Reopen the preview from the editor.')));
    }, 10000);
    window.addEventListener('message', receive);
    window.opener.postMessage({ type: 'editor-preview-ready', code: live.player.assignment.code }, location.origin);
  });
  // One slim row in the bottom-left corner, which the student page leaves
  // free (its header, question and centred Save button stay uncovered).
  // 👁 folds it to one button; it starts folded on a phone.
  const panel = document.createElement('div');
  panel.id = 'editorPreviewNavigation';
  panel.className = 'editor-preview-navigation';
  panel.setAttribute('role', 'toolbar');
  panel.setAttribute('aria-label', t('Preview controls'));
  const controls = document.createElement('div');
  controls.className = 'editor-preview-controls';
  const select = document.createElement('select');
  select.setAttribute('aria-label', t('Jump to question'));
  select.addEventListener('change', () => navigateEditorPreview(select.value));
  const makeButton = (label, action, name) => {
    const button = document.createElement('button');
    button.className = 'btn';
    button.type = 'button';
    button.textContent = label;
    if (name) {
      button.title = name;
      button.setAttribute('aria-label', name);
    }
    button.addEventListener('click', action);
    return button;
  };
  const toggle = makeButton('👁', () => setOpen(panel.classList.contains('is-folded')), t('Preview controls'));
  const setOpen = (open) => {
    panel.classList.toggle('is-folded', !open);
    toggle.setAttribute('aria-expanded', String(open));
  };
  setOpen(!window.matchMedia?.('(max-width: 600px)').matches);
  const move = (delta) => {
    const questions = editorPreviewQuestions();
    const index = Number(live.player.assignment.currentIndex || 0) + delta;
    if (questions[index]) navigateEditorPreview(questions[index].id);
  };
  const prev = makeButton('◀', () => move(-1), t('Previous'));
  const next = makeButton('▶', () => move(1), t('Next'));
  const edit = makeButton('✏️', () => {
    const q = editorPreviewQuestions()[live.player.assignment.currentIndex];
    if (!q || !window.opener || window.opener.closed) return;
    window.opener.postMessage({ type: 'editor-preview-edit', code: live.player.assignment.code, questionId: q.id }, location.origin);
  }, t('Edit this question'));
  controls.append(prev, select, next, edit, makeButton('✕', () => window.close(), t('Close preview')));
  panel.append(toggle, controls);
  document.body.appendChild(panel);
  editorPreviewNavigation = {
    panel, select, prev, next, edit, questionIds,
    initialQuestionId: new URLSearchParams(location.search).get('editorQuestion'),
  };
}
function refreshEditorPreviewNavigation() {
  if (!editorPreviewNavigation) return;
  const { select, prev, next, edit } = editorPreviewNavigation;
  const questions = editorPreviewQuestions();
  const index = Number(live.player.assignment.currentIndex || 0);
  if (select.options.length !== questions.length) {
    select.replaceChildren(...questions.map((q, i) => {
      const option = document.createElement('option');
      option.value = q.id;
      option.textContent = `${t('Question {n}', { n: i + 1 })}: ${String(q.prompt || '').slice(0, 65)}`;
      return option;
    }));
  }
  select.value = questions[index]?.id || '';
  prev.disabled = index <= 0;
  next.disabled = index >= questions.length - 1;
  edit.disabled = !questions[index] || !window.opener || window.opener.closed;
}
function scrollEditorPreviewQuestion(index) {
  requestAnimationFrame(() => {
    document.querySelector(`.ls-q[data-q-index="${index}"]`)?.scrollIntoView({ block: 'center' });
  });
}
function navigateEditorPreview(questionId) {
  const assignment = live.player.assignment;
  const questions = editorPreviewQuestions();
  const index = questions.findIndex(q => q.id === questionId);
  if (!editorPreviewNavigation || index < 0) return;
  assignment.currentIndex = index;
  assignment.bypassAllAnsweredScreen = true;
  assignment.forceAutoAdvance = false;
  const mapped = mapAssignmentStateToPlayerState();
  if (mapped) renderPlayerState(mapped);
  scrollEditorPreviewQuestion(index);
}
