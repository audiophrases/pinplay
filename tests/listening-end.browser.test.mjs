/* The end of a listening assignment. Once the attempt is submitted, the
   sheet's Continue on the last part used to show that same part again, for
   ever: there was nothing after it. It now opens the finished screen, which
   the 5-second refresh keeps. Review mode, like its disabled Next, shows no
   Continue there. */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const { extractDeclaration } = createRequire(import.meta.url)('./helpers/extract-declaration');
const { chromium } = await import('playwright').catch(() => ({}));
const source = fs.readFileSync('play.js', 'utf8');
const names = [
  'listeningSheet', 'maybeRenderListeningSheet', 'assignmentListeningInfo', 'listeningSectionLocked', 'assignmentLockedIndexes',
  'closeListeningSheet', 'renderListeningSheet', 'renderListeningQuestion', 'listeningSavedAnswer', 'listeningAnswered',
  'updateListeningProgress', 'markListeningAnswer', 'listeningStatus', 'listeningOptionOrder', 'questionShuffleSeed',
  'seededShuffleIndices', 'leaveListeningSheet', 'moveAssignmentIndex', 'clampAssignmentIndex', 'leaveSlideAsSeen',
  'isUnsavedAssignmentSlide', 'isAdaptiveAssignmentOpen', 'mapAssignmentStateToPlayerState', 'assignmentListeningDone',
  'maybeRenderListeningFinished',
];
let browser;

describe('the end of a listening assignment', { skip: !chromium && 'Install playwright to run browser checks' }, () => {
  before(async () => {
    const executablePath = [process.env.PINPLAY_TEST_BROWSER, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => p && fs.existsSync(p));
    browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
  });
  after(async () => { await browser?.close(); });

  // parts: question count per listening section, in order.
  async function open({ parts = [3], submitted = true, reviewMode = false, feedbackMode = 'end', at = null } = {}) {
    const page = await browser.newPage({ viewport: { width: 900, height: 800 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setContent(`<main id="joinQuestionWrap"><div id="joinPrompt">Q</div><div id="joinAnswers">answers</div>
      <div id="assignmentBanner"></div><button id="assignmentPrevBtn"></button><button id="assignmentNextBtn"></button>
      <button id="assignmentNextPendingBtn"></button><button id="joinSubmitBtn"></button></main>`);
    await page.addStyleTag({ path: 'styles.css' });
    await page.evaluate(({ parts, submitted, reviewMode, feedbackMode, at }) => {
      window.t = (text, args = {}) => text.replace(/\{(\w+)\}/g, (_, key) => String(args[key] ?? ''));
      for (const name of [
        'renderListeningPlayer', 'cancelPendingAssignmentQuestionAutoplay', 'stopAssignmentQuestionAudioPlayback',
        'stopAllAssignmentAmbient', 'stopJoinTimer', 'renderReviewNavigator', 'showUnansweredConfirmModal',
        'setJoinStatusHud', 'setStatus', 'submitListeningSection',
      ]) window[name] = () => {};
      window.flushListeningSaves = () => Promise.resolve();
      window.lastRenderedQuestionIndex = -1;
      window.joinPromptEl = document.getElementById('joinPrompt');
      window.joinAnswersEl = document.getElementById('joinAnswers');
      window.assignmentBannerEl = document.getElementById('assignmentBanner');
      window.assignmentPrevBtn = document.getElementById('assignmentPrevBtn');
      window.assignmentNextBtn = document.getElementById('assignmentNextBtn');
      window.assignmentNextPendingBtn = document.getElementById('assignmentNextPendingBtn');
      window.joinSubmitBtn = document.getElementById('joinSubmitBtn');
      window.joinTimerEl = window.joinProgressEl = window.joinStatusEl = null;
      window.completeMessages = [];
      window.showAssignmentCompleteMessage = (text, opts) => completeMessages.push({ text, ...opts });
      window.screens = [];
      // The parts of renderPlayerState these screens go through.
      window.renderPlayerState = (state) => {
        if (maybeRenderListeningSheet(state)) { screens.push(`sheet ${listeningSheet.sectionId}`); return; }
        if (maybeRenderListeningFinished(state)) { screens.push('finished'); return; }
        screens.push(`question ${state.currentIndex}`);
      };
      const sections = parts.map((_, i) => ({ id: `p${i + 1}`, title: `Part ${i + 1}` }));
      const questions = parts.flatMap((n, s) => Array.from({ length: n }, (_, k) => ({
        type: 'mcq', prompt: `Q${s}.${k}`, points: 1000, listeningSection: sections[s].id,
        answers: [{ text: 'Yes', correct: true }, { text: 'No' }],
      })));
      const answersByQ = Object.fromEntries(questions.map((_, i) => [i, { answer: 0 }]));
      window.live = { player: { mode: 'assignment', assignment: {
        code: 'CT49Y6', attemptId: 'a1', currentIndex: at ?? questions.length - 1, reviewMode,
        // Set by Submit section in instant feedback: the marks show before the end screen.
        pendingComplete: !submitted && feedbackMode === 'instant', bypassAllAnsweredScreen: false, hasReachedEnd: false, retake: { active: false },
        state: { attempt: {
          id: 'a1', submitted,
          assignment: { feedbackMode, totalQuestions: questions.length, quiz: { questions, listeningSections: sections } },
          answersByQ, answeredQIndexes: questions.map((_, i) => i),
          answersWithCorrectness: questions.map((_, i) => ({ qIndex: i, correct: true, correctAnswer: '1. Yes' })),
          sectionsSubmitted: Object.fromEntries(sections.map((s) => [s.id, 1])),
        } },
      } } };
      // The 5-second refresh, as loadAssignmentState renders it.
      window.refresh = () => renderPlayerState(mapAssignmentStateToPlayerState());
    }, { parts, submitted, reviewMode, feedbackMode, at });
    await page.addScriptTag({ content: names.map(name => extractDeclaration(source, name)).join('\n') });
    await page.evaluate(() => refresh());
    return { page, errors };
  }

  const continueButton = page => page.locator('#listeningSheet').getByRole('button', { name: 'Continue →' });
  const screens = page => page.evaluate(() => screens);

  it('a submitted attempt: Continue on the last part opens the finished screen, not the same part again', async () => {
    const { page, errors } = await open();
    assert.deepEqual(await screens(page), ['sheet p1']);
    await continueButton(page).click();
    assert.equal(await page.locator('#listeningSheet').count(), 0);
    assert.deepEqual(await screens(page), ['sheet p1', 'finished']);
    const messages = await page.evaluate(() => completeMessages);
    assert.equal(messages.length, 1);
    assert.equal(messages[0].submitted, true);
    assert.equal(messages[0].title, 'Assignment submitted 🎉');
    assert.equal(await page.locator('#joinAnswers').textContent(), '');
    for (const id of ['assignmentPrevBtn', 'assignmentNextBtn', 'assignmentNextPendingBtn']) {
      assert.equal(await page.locator(`#${id}`).evaluate(el => el.classList.contains('hidden')), true, id);
    }
    // The refresh keeps it: the sheet does not come back over it.
    await page.evaluate(() => { refresh(); refresh(); });
    assert.deepEqual(await screens(page), ['sheet p1', 'finished', 'finished', 'finished']);
    assert.equal(await page.locator('#listeningSheet').count(), 0);
    assert.deepEqual(errors, []);
    await page.close();
  });

  it('a submitted attempt: Continue on an earlier part still opens the next part', async () => {
    const { page, errors } = await open({ parts: [2, 2], at: 0 });
    await continueButton(page).click();
    assert.deepEqual(await screens(page), ['sheet p1', 'sheet p2']);
    await continueButton(page).click();
    assert.deepEqual(await screens(page), ['sheet p1', 'sheet p2', 'finished']);
    assert.deepEqual(errors, []);
    await page.close();
  });

  it('review mode: no Continue on the last part, which has nothing after it', async () => {
    const { page, errors } = await open({ parts: [2, 2], reviewMode: true, at: 0 });
    assert.equal(await continueButton(page).count(), 1);
    await continueButton(page).click();
    assert.deepEqual(await screens(page), ['sheet p1', 'sheet p2']);
    assert.equal(await continueButton(page).count(), 0);
    assert.equal(await page.locator('#listeningSheet').getByRole('button', { name: '← Previous question' }).count(), 1);
    // Review never uses the finished screen: the refresh keeps the sheet.
    await page.evaluate(() => refresh());
    assert.deepEqual(await screens(page), ['sheet p1', 'sheet p2', 'sheet p2']);
    assert.deepEqual(errors, []);
    await page.close();
  });

  it('not submitted yet: Continue on the last part still gives way to the end-of-quiz screen', async () => {
    const { page, errors } = await open({ submitted: false, feedbackMode: 'instant' });
    assert.deepEqual(await screens(page), ['sheet p1']);
    await continueButton(page).click();
    assert.equal(await page.locator('#listeningSheet').count(), 0);
    // renderPlayerState's own "End of quiz 🎉" block takes it from here.
    assert.deepEqual(await screens(page), ['sheet p1', 'question 2']);
    assert.deepEqual(await page.evaluate(() => completeMessages), []);
    assert.deepEqual(errors, []);
    await page.close();
  });
});
