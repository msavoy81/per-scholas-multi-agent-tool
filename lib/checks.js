// checks.js: simple code checks that run before anything is saved or shown.
// These are plain code, not AI, so they always behave the same way.
// Run `npm test` to see them pass.

// ---------- Crisis words ----------
const CRISIS_WORDS = [
  'suicide', 'suicidal', 'kill myself', 'end my life', 'want to die', 'wanna die',
  'hurt myself', 'harm myself', 'self harm', 'self-harm', 'no reason to live',
  "can't go on", 'cant go on', 'better off dead', 'end it all',
  // Indirect ways people say it. Added after a test message like
  // "I don't see the point anymore" got no 988 card and no alert to the coach.
  'better off without me', "don't see the point anymore", 'dont see the point anymore',
  'no point anymore', 'no point in living', 'no reason to be here',
  "don't want to be here anymore", 'dont want to be here anymore',
  "don't want to be alive", 'dont want to be alive', 'not worth living',
  'nobody would care if i', 'no one would care if i', 'nobody would miss me', 'no one would miss me',
  'take my own life', 'hurting myself', 'want to disappear forever',
];

const CRISIS_MESSAGE =
  'It sounds like things are really heavy right now. You deserve support from a person. ' +
  'You can call or text 988 (the Suicide & Crisis Lifeline in the US) any time, day or night. ' +
  'If you are in immediate danger, call 911. ' +
  'Your career coach has been notified and will reach out to you.';

// Returns true if the text contains any crisis word. Case does not matter.
// The 988 card and coach button are shown whenever this is true, even if the AI misses it.
function hasCrisisWords(text) {
  // Phones often type a curly apostrophe (’). Treat it like a straight one.
  const lower = String(text || '').toLowerCase().replace(/[\u2018\u2019]/g, "'");
  return CRISIS_WORDS.some((w) => lower.includes(w));
}

// ---------- Friendly fallback ----------
const FALLBACKS = {
  intake: "Sorry, I lost my train of thought for a second. Could you tell me that again, or tap Skip to move on?",
  'learner-coach': "Sorry, something went wrong on my end. Could you say that again? If this keeps happening, your career coach can help.",
  'plan-prep': 'The draft could not be generated this time. Try again, or write the plan by hand.',
  watcher: 'The watcher could not review activity this time. Try again later.',
};

// If an agent reply is empty, not text, or looks broken, swap in a friendly message.
function safeReply(agentName, text) {
  const t = typeof text === 'string' ? text.trim() : '';
  const looksBroken = t.length < 2 || t.length > 4000;
  return looksBroken ? FALLBACKS[agentName] || FALLBACKS['learner-coach'] : t;
}

// ---------- Plans ----------
// A plan can only leave "Draft" when the coach clicks approve.
// Agents may draft or redraft, but never touch a plan the coach approved.
function canChangePlanStatus(current, next, actor) {
  if (next === 'Approved') return current === 'Draft' && actor === 'coach';
  if (next === 'Draft') return actor === 'coach' || current !== 'Approved';
  return false;
}

// Whatever an agent produces, the code stamps it as a Draft.
function enforceDraft(plan) {
  return { ...plan, status: 'Draft', approvedAt: null };
}

// Keep only well-formed weeks. Returns null if there are fewer than three.
function cleanWeeks(weeks) {
  if (!Array.isArray(weeks)) return null;
  const clean = weeks
    .map((w) => ({ label: String((w && w.label) || '').trim().slice(0, 60), goal: String((w && w.goal) || '').trim().slice(0, 400) }))
    .filter((w) => w.label && w.goal)
    .slice(0, 12);
  return clean.length >= 3 ? clean : null;
}

// Meeting briefs always have 3 to 5 questions. Tops up from `extras` if short.
function clampQuestions(list, extras) {
  const q = (Array.isArray(list) ? list : []).map((s) => String(s).trim()).filter(Boolean);
  for (const e of extras || []) {
    if (q.length >= 3) break;
    if (!q.includes(e)) q.push(e);
  }
  return q.slice(0, 5);
}

// Resources are always placeholders built by code, so no real organization
// name can ever appear, whatever the AI writes.
function placeholderResources(barriers) {
  return (barriers || []).map((b) => ({
    barrier: b.type,
    label: `Sample ${b.type} resource`,
    note: 'Placeholder only. Per Scholas would match a real resource here.',
  }));
}

// ---------- Flags ----------
// A flag is only accepted if its quoted evidence appears word for word in the
// learner's chat or activity log, and it has a confidence level and another explanation.
function validateFlag(flag, learner) {
  if (!flag || typeof flag !== 'object') return { ok: false, reason: 'Flag is not an object.' };
  const evidence = String(flag.evidence || '').trim();
  if (evidence.length < 3) return { ok: false, reason: 'Flag has no quoted evidence.' };
  const confidence = String(flag.confidence || '').toLowerCase();
  if (!['high', 'medium', 'low'].includes(confidence)) return { ok: false, reason: 'Confidence must be high, medium, or low.' };
  if (!String(flag.otherExplanation || '').trim()) return { ok: false, reason: 'Flag needs one possible other explanation.' };

  const haystack = []
    .concat((learner.coachChat || []).filter((m) => m.role === 'learner').map((m) => m.text))
    .concat((learner.activity || []).map((a) => a.detail));
  const found = haystack.some((h) => String(h).includes(evidence));
  if (!found) return { ok: false, reason: 'Quoted evidence was not found word for word in the chat or activity log.' };
  return { ok: true };
}

// ---------- Watcher on open ----------
// True when the learner has written something since the watcher last reviewed them.
function needsWatcherReview(learner) {
  const times = (learner.coachChat || []).filter((m) => m.role === 'learner' && m.at).map((m) => Date.parse(m.at));
  if (!times.length) return false;
  const newest = Math.max(...times);
  return !learner.watcherReviewedAt || newest > Date.parse(learner.watcherReviewedAt);
}

// ---------- Handoff summary ----------
// A handoff quote is kept only if it is the learner's own words, word for word.
function learnerSaid(quote, learner) {
  const q = String(quote || '').trim();
  if (q.length < 3) return false;
  return (learner.coachChat || []).some((m) => m.role === 'learner' && String(m.text).includes(q));
}

// ---------- Feedback on AI coach replies ----------
// Learners can rate any AI coach reply except the safety ones (988 information).
function canRate(m) {
  return !!m && m.role === 'agent' && !m.crisis && !/\b988\b/.test(String(m.text));
}

// One entry per reply: rating the same reply again replaces the earlier entry.
// What a learner has told the AI coach about its replies, newest first, for the AI coach to read.
// Kept across test sessions, so the AI coach keeps getting better for that learner.
function feedbackNotes(list, learnerId, max = 6) {
  const short = (t, n) => { t = String(t || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
  return (list || [])
    .filter((f) => f.learnerId === learnerId && !hasCrisisWords(f.comment || ''))
    .sort((a, b) => String(b.at).localeCompare(String(a.at)))
    .slice(0, max)
    .map((f) => '- ' + (f.rating === 'up' ? 'Helpful' : 'Not helpful') +
      (f.asked ? ` (after they wrote "${short(f.asked, 120)}")` : '') +
      ': you replied "' + short(f.reply, 160) + '"' +
      (f.comment ? `. They said: "${short(f.comment, 300)}"` : ''));
}

function upsertFeedback(list, entry) {
  const same = (f) => f.testSession === entry.testSession && f.learnerId === entry.learnerId && f.index === entry.index;
  return list.filter((f) => !same(f)).concat(entry);
}

// ---------- Evidence for a quiet learner ----------
// Plain counts from the activity log, so the coach sees facts next to the watcher's flag.
const PRACTICE_TYPES = ['interview', 'project', 'networking'];
function quietFacts(learner, now = Date.now()) {
  const DAY = 864e5;
  const sorted = (learner.activity || []).slice().sort((a, b) => a.at.localeCompare(b.at));
  const checkins = sorted.filter((a) => a.type === 'checkin' || a.type === 'checkin_missed');
  const missed = [];
  for (let i = checkins.length - 1; i >= 0 && checkins[i].type === 'checkin_missed'; i--) missed.unshift(checkins[i].at);
  const practice = sorted.filter((a) => PRACTICE_TYPES.includes(a.type)).map((a) => Date.parse(a.at));
  const last = practice.length ? practice[practice.length - 1] : null;
  // Usual pace: the two weeks that end with the last practice.
  const before = last ? practice.filter((t) => t > last - 14 * DAY).length / 2 : 0;
  const said = (learner.coachChat || []).filter((m) => m.role === 'learner' && m.at).map((m) => m.at).sort();
  return {
    missed,
    daysSincePractice: last === null ? null : Math.floor((now - last) / DAY),
    usualPerWeek: Math.round(before),
    practicedThisWeek: practice.filter((t) => t > now - 7 * DAY).length,
    lastMessageAt: said.length ? said[said.length - 1] : null,
  };
}

// ---------- Practice feedback ----------
// The practice screen needs one thing that worked and one fix. Anything else the AI
// wants to say (a question back, a kind word, a pointer to the coach) goes in "other".
function cleanPractice(json) {
  const s = (v, n) => String(v || '').replace(/\*\*/g, '').trim().slice(0, n);
  if (!json || typeof json !== 'object') return null;
  const out = { worked: s(json.worked, 500), fix: s(json.fix, 700), other: s(json.other, 900), ready: json.ready === true || json.ready === 'true' };
  if (out.other) return { worked: '', fix: '', other: out.other, ready: false };
  if (out.worked && (out.ready || !out.fix)) return { ...out, fix: '', ready: true }; // no fix needed means it's ready
  return out.worked && out.fix ? out : null;
}

// ---------- Message drafts ----------
// No names go to the AI. It writes [NAME] and [COACH], and code fills them in here.
function fillNames(text, learnerFirst, coachFirst) {
  return String(text || '').replace(/\[NAME\]/g, learnerFirst).replace(/\[COACH\]/g, coachFirst).replace(/^["\u201c]|["\u201d]$/g, '').trim();
}

module.exports = {
  quietFacts,
  cleanPractice,
  fillNames,
  canRate,
  upsertFeedback, feedbackNotes,
  CRISIS_WORDS, CRISIS_MESSAGE, hasCrisisWords, safeReply,
  canChangePlanStatus, enforceDraft, cleanWeeks, clampQuestions, placeholderResources,
  validateFlag, needsWatcherReview, learnerSaid,
};
