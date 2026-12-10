// server.js: a small web server. It serves the pages in public/ and answers
// the /api/... requests those pages make. No database, no login.
//
// Start it with:  npm start        (live mode if .env has a key)
//             or:  npm run mock     (always mock mode, no API credit used)
// Then open http://localhost:3000

const http = require('http');
const fs = require('fs');
const path = require('path');
const store = require('./lib/store');
const log = require('./lib/log');
const checks = require('./lib/checks');
const agents = require('./lib/agents');
const intake = require('./lib/intake');
const crew = require('./lib/crew');
const mock = require('./lib/mock');

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');

// ---------- tiny router ----------
const routes = [];
function route(method, pattern, handler) {
  const keys = [];
  const regex = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, regex, keys, handler });
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch (e) { resolve({}); }
    });
  });
}

// The learner never sees the admissions record, flags, brief, or coach notes,
// and only sees the plan once the coach has approved it.
function learnerView(l) {
  const { record, flags, rejectedFlags, brief, coachNotes, notes, plan, outreachDraft, watcherReviewedAt, ...rest } = l;
  const approved = plan && plan.status === 'Approved';
  return { ...rest, about: intake.learnerProfile(record, l.intake.answers), track: record.track, week: weekOf(l), planStatus: plan ? plan.status : 'none', plan: approved ? plan : null };
}

function weekOf(l) {
  return Math.floor((Date.now() - Date.parse(l.welcomeSentAt)) / (7 * 864e5)) + 1;
}

function sampleSlots() {
  // Four fictional meeting times on the next four weekdays, before training starts.
  const slots = [];
  const times = ['10:00 AM', '1:30 PM', '11:00 AM', '3:00 PM'];
  const day = new Date();
  day.setDate(day.getDate() + 1);
  while (slots.length < 4) {
    day.setDate(day.getDate() + 1);
    if (day.getDay() === 0 || day.getDay() === 6) continue;
    const label = day.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
    slots.push(`${label}, ${times[slots.length]}`);
  }
  return slots;
}

// ---------- status ----------
route('GET', '/api/status', (req, res) => {
  sendJson(res, 200, { mockMode: agents.MOCK_MODE, forcedMock: agents.FORCED_MOCK, model: agents.MODEL });
});

// ---------- admissions (staff only) ----------
route('GET', '/api/admissions', (req, res) => {
  const list = store.listSample().map((s) => {
    const session = store.getLearner(s.id);
    return { id: s.id, label: s.label, shortDescription: s.shortDescription, welcomeSent: !!session, status: session ? session.status : 'not started' };
  });
  sendJson(res, 200, list);
});

route('GET', '/api/admissions/:id', (req, res, params) => {
  const s = store.getSample(params.id);
  if (!s) return sendJson(res, 404, { error: 'No such learner' });
  const session = store.getLearner(s.id);
  sendJson(res, 200, {
    id: s.id,
    label: s.label,
    shortDescription: s.shortDescription,
    record: s.record,
    welcomeSent: !!session,
    status: session ? session.status : 'not started',
    sharedWith: [
      { who: 'Career coach', access: 'Can read' },
      { who: 'AI agents', access: 'Can read. Cannot edit.' },
      { who: 'Learner', access: 'Not shown' },
    ],
  });
});

route('POST', '/api/admissions/:id/send-welcome', (req, res, params) => {
  const learner = store.createSession(params.id);
  if (!learner) return sendJson(res, 404, { error: 'No such learner' });
  log.logEvent('welcome_sent', { learnerId: learner.id });
  if (learner.intake.profile && !learner.plan) draftInBackground(learner.id); // S4 arrives with a finished intake
  sendJson(res, 200, { ok: true, status: learner.status });
});

// ---------- learner view ----------
route('GET', '/api/learners', (req, res) => {
  sendJson(res, 200, store.listLearners().map((l) => ({ id: l.id, label: l.label, shortDescription: l.shortDescription, status: l.status })));
});

route('GET', '/api/learners/:id/me', (req, res, params) => {
  const l = store.getLearner(params.id);
  if (!l) return sendJson(res, 404, { error: 'Welcome not sent yet' });
  sendJson(res, 200, learnerView(l));
});

route('POST', '/api/learners/:id/intake/start', async (req, res, params) => {
  const l = store.getLearner(params.id);
  if (!l) return sendJson(res, 404, { error: 'Welcome not sent yet' });
  if (!l.intake.started) {
    l.intake.started = true;
    l.status = 'intake';
    l.intake.messages.push({ role: 'agent', text: intake.INTRO, at: new Date().toISOString() });
    const record = store.getRecordForAgents(l.id);
    const text = await crew.during('intake', l.id, () => agents.intakeTurn({ record, answers: {}, skipped: [], nextQuestion: intake.QUESTIONS[0], questionIndex: 0 }));
    l.intake.messages.push({ role: 'agent', text, at: new Date().toISOString(), questionId: intake.QUESTIONS[0].id });
    store.saveLearner(l);
    log.logEvent('intake_started', { learnerId: l.id });
  }
  sendJson(res, 200, { messages: l.intake.messages, step: l.intake.step, total: intake.QUESTIONS.length, done: !!l.intake.profile });
});

route('POST', '/api/learners/:id/intake/answer', async (req, res, params) => {
  const l = store.getLearner(params.id);
  if (!l) return sendJson(res, 404, { error: 'Welcome not sent yet' });
  const body = await readBody(req);
  const q = intake.QUESTIONS[l.intake.step];
  if (!q) return sendJson(res, 400, { error: 'Intake already finished' });

  const skipped = !!body.skip;
  const text = String(body.text || '').trim();
  const now = new Date().toISOString();
  if (skipped) {
    l.intake.skipped.push(q.id);
    l.intake.messages.push({ role: 'learner', text: '(skipped)', at: now, questionId: q.id });
    log.logEvent('intake_skipped', { learnerId: l.id, detail: q.id });
  } else {
    l.intake.answers[q.id] = text;
    l.intake.messages.push({ role: 'learner', text, at: now, questionId: q.id });
    log.logEvent('intake_answered', { learnerId: l.id, detail: q.id });
  }
  l.intake.step += 1;
  if (body.skipRest) { // "Skip the rest": every remaining question counts as skipped
    intake.QUESTIONS.slice(l.intake.step).forEach((rest) => l.intake.skipped.push(rest.id));
    l.intake.step = intake.QUESTIONS.length;
  }

  const record = store.getRecordForAgents(l.id);
  const next = intake.QUESTIONS[l.intake.step] || null;
  const reply = await crew.during('intake', l.id, () => agents.intakeTurn({
    record, answers: l.intake.answers, skipped: l.intake.skipped,
    lastAnswer: text, lastSkipped: skipped, nextQuestion: next, questionIndex: l.intake.step,
  }));
  const crisis = checks.hasCrisisWords(text);
  l.intake.messages.push({ role: 'agent', text: reply, at: new Date().toISOString(), questionId: next ? next.id : null, crisis });
  if (crisis) {
    l.notes.push({ at: now, type: 'crisis_words', text: 'Crisis words came up during intake. 988 information was shown.', open: true });
    log.logEvent('crisis_shown', { learnerId: l.id, detail: 'intake' });
  }

  let done = false;
  if (!next) {
    l.intake.profile = await crew.during('intake', l.id, () => agents.intakeProfile({ record, answers: l.intake.answers, skipped: l.intake.skipped }));
    l.intake.completedAt = new Date().toISOString();
    l.status = 'booking';
    done = true;
    log.logEvent('intake_completed', { learnerId: l.id, detail: `skipped: ${l.intake.skipped.join(' ') || 'none'}` });
  }
  store.saveLearner(l);
  if (done) draftInBackground(l.id); // plan and prep agent drafts for the coach
  sendJson(res, 200, { messages: l.intake.messages, step: l.intake.step, total: intake.QUESTIONS.length, done, crisis });
});

// Day One Crew: intake is already done, so the learner only checks the summary.
// "Looks right" confirms it. "Something is off" sends a correction, and the intake agent updates the profile.
// Either way, plan & prep then drafts the plan and brief for the coach.
route('POST', '/api/learners/:id/profile', async (req, res, params) => {
  const correction = String((await readBody(req)).correction || '').trim().slice(0, 1000);
  let l = store.getLearner(params.id);
  if (!l || !l.intake.profile) return sendJson(res, 404, { error: 'There is no profile to check yet.' });
  if (checks.hasCrisisWords(correction)) { // code check: this needs a person, not a profile update
    l.notes.push({ at: new Date().toISOString(), type: 'crisis_words', text: 'Crisis words came up while checking their profile. 988 information was shown.', open: true });
    store.saveLearner(l);
    log.logEvent('crisis_shown', { learnerId: l.id, detail: 'profile' });
    return sendJson(res, 200, { crisis: true });
  }
  if (l.intake.confirmedAt) return sendJson(res, 200, { crisis: false });
  let profile = l.intake.profile;
  if (correction) {
    const record = store.getRecordForAgents(l.id);
    const updated = await crew.during('intake', l.id, () => agents.intakeProfile({ record, answers: { ...l.intake.answers, correction }, skipped: l.intake.skipped, current: l.intake.profile }));
    profile = { ...updated, correction }; // in the learner's own words, for the coach and the other agents
    l = store.getLearner(params.id) || l; // reload: something else may have been saved meanwhile
    if (l.intake.confirmedAt) return sendJson(res, 200, { crisis: false });
  }
  l.intake.profile = profile;
  l.intake.confirmedAt = new Date().toISOString();
  store.saveLearner(l);
  log.logEvent(correction ? 'profile_corrected' : 'profile_confirmed', { learnerId: l.id });
  draftInBackground(l.id);
  sendJson(res, 200, { crisis: false });
});

route('GET', '/api/learners/:id/slots', (req, res) => {
  sendJson(res, 200, { slots: sampleSlots() });
});

route('POST', '/api/learners/:id/book', async (req, res, params) => {
  const l = store.getLearner(params.id);
  if (!l) return sendJson(res, 404, { error: 'Welcome not sent yet' });
  const body = await readBody(req);
  l.meeting = { slot: String(body.slot || ''), bookedAt: new Date().toISOString() };
  l.status = 'active';
  l.activity.push({ type: 'meeting_booked', detail: l.meeting.slot, at: l.meeting.bookedAt });
  store.saveLearner(l);
  log.logEvent('meeting_booked', { learnerId: l.id, detail: l.meeting.slot });
  sendJson(res, 200, { ok: true, meeting: l.meeting });
});

route('POST', '/api/learners/:id/chat', async (req, res, params) => {
  let l = store.getLearner(params.id);
  if (!l) return sendJson(res, 404, { error: 'Welcome not sent yet' });
  const body = await readBody(req);
  const feature = ['checkin', 'project', 'interview', 'networking'].includes(body.feature) ? body.feature : 'general';
  const text = String(body.text || '').trim();
  if (!text) return sendJson(res, 400, { error: 'Empty message' });
  const now = new Date().toISOString();

  const reply = await crew.during('practice', l.id, () => agents.coachReply({ learner: l, feature, text, notes: notesFor(l) }));
  l = store.getLearner(params.id) || l; // reload: the learner may have sent feedback meanwhile
  const crisis = checks.hasCrisisWords(text); // code check, runs even if the AI misses it

  l.coachChat.push({ role: 'learner', text, feature, at: now });
  l.coachChat.push({ role: 'agent', text: reply, at: new Date().toISOString(), crisis });
  l.activity.push({ type: feature === 'general' ? 'chat_message' : feature, detail: text, at: now });
  if (crisis) {
    l.notes.push({ at: now, type: 'crisis_words', text: 'Crisis words came up in the AI coach chat. 988 information was shown.', open: true });
    log.logEvent('crisis_shown', { learnerId: l.id, detail: 'coach chat' });
  }
  store.saveLearner(l);
  log.logEvent('coach_feature_used', { learnerId: l.id, detail: feature });
  sendJson(res, 200, { reply, crisis, crisisMessage: crisis ? checks.CRISIS_MESSAGE : null });
});

// Practice screen: the learner picks a question, answers it, and gets one fix.
// Saved in the same chat as everything else, so feedback, the watcher and the coach all see it.
route('POST', '/api/learners/:id/practice', async (req, res, params) => {
  let l = store.getLearner(params.id);
  if (!l) return sendJson(res, 404, { error: 'Welcome not sent yet' });
  const body = await readBody(req);
  const question = String(body.question || '').trim().slice(0, 200);
  const text = String(body.text || '').trim().slice(0, 4000);
  if (!question || !text) return sendJson(res, 400, { error: 'Pick a question and type an answer first.' });
  const attempt = Math.max(1, Math.min(20, Number(body.attempt) || 1));
  const now = new Date().toISOString();
  const crisis = checks.hasCrisisWords(text) || checks.hasCrisisWords(question); // code check, runs whatever the AI says

  let practice = null;
  let reply;
  if (crisis) {
    reply = await crew.during('practice', l.id, () => agents.coachReply({ learner: l, feature: 'general', text: checks.hasCrisisWords(text) ? text : question, notes: notesFor(l) }));
  } else {
    practice = await crew.during('practice', l.id, () => agents.practiceFeedback({ learner: l, question, answer: text, attempt, notes: notesFor(l) }));
    if (!practice) return sendJson(res, 502, { error: 'The AI coach could not reply just now. Your answer is still here, so try once more.' });
    reply = practice.other || practice.worked + (practice.ready ? "\n\nThis one's ready. Say it out loud a couple of times, then try another question." : '\n\nOne fix: ' + practice.fix);
  }
  l = store.getLearner(params.id) || l; // reload: something else may have been saved meanwhile
  l.coachChat.push({ role: 'learner', text, question, attempt, feature: 'interview', at: now });
  l.coachChat.push({ role: 'agent', text: reply, practice, crisis, at: new Date().toISOString() });
  l.activity.push({ type: 'interview', detail: 'Practiced: ' + question, at: now });
  if (crisis) {
    l.notes.push({ at: now, type: 'crisis_words', text: 'Crisis words came up in interview practice. 988 information was shown.', open: true });
    log.logEvent('crisis_shown', { learnerId: l.id, detail: 'practice' });
  } else {
    log.logEvent('practice_feedback', { learnerId: l.id, detail: 'try ' + attempt });
  }
  store.saveLearner(l);
  sendJson(res, 200, { index: l.coachChat.length - 1, message: l.coachChat[l.coachChat.length - 1] });
});

// "How is the agent doing?" under an AI coach reply: thumbs up or down, plus an optional comment.
// Kept on the reply itself and in data/sessions/feedback.json, which a new test session does not clear.
const FEEDBACK_FILE = path.join(store.SESSION_DIR, 'feedback.json');
function notesFor(l) { return checks.feedbackNotes(store.readJson(FEEDBACK_FILE, []), l.id); }
route('POST', '/api/learners/:id/feedback', async (req, res, params) => {
  const body = await readBody(req);
  const l = store.getLearner(params.id);
  if (!l) return sendJson(res, 404, { error: 'Welcome not sent yet' });
  const index = Number(body.index);
  const m = Number.isInteger(index) ? l.coachChat[index] : null;
  if (!checks.canRate(m)) return sendJson(res, 400, { error: 'This message cannot be rated' });
  if (!['up', 'down'].includes(body.rating)) return sendJson(res, 400, { error: 'Pick thumbs up or thumbs down' });
  const comment = String(body.comment || '').trim().slice(0, 500);
  const now = new Date().toISOString();
  const before = m.feedback || {};
  const crisis = checks.hasCrisisWords(comment); // same code check as the chat

  m.feedback = { rating: body.rating, comment, crisis, at: now };
  if (crisis && comment !== before.comment) {
    l.notes.push({ at: now, type: 'crisis_words', text: 'Crisis words came up in feedback about the AI coach. 988 information was shown.', open: true });
    log.logEvent('crisis_shown', { learnerId: l.id, detail: 'coach feedback' });
  }
  store.saveLearner(l);

  const asked = l.coachChat[index - 1];
  store.writeJson(FEEDBACK_FILE, checks.upsertFeedback(store.readJson(FEEDBACK_FILE, []), {
    testSession: 'T' + store.getMeta().testSession,
    learnerId: l.id,
    label: l.label,
    index,
    rating: body.rating,
    comment,
    feature: (asked && asked.feature) || 'general',
    asked: asked && asked.role === 'learner' ? asked.text : '',
    reply: m.text,
    at: now,
  }));
  if (body.rating !== before.rating) log.logEvent('coach_feedback', { learnerId: l.id, detail: 'thumbs ' + body.rating });
  sendJson(res, 200, { feedback: m.feedback });
});

route('POST', '/api/learners/:id/coach-request', async (req, res, params) => {
  const l = store.getLearner(params.id);
  if (!l) return sendJson(res, 404, { error: 'Welcome not sent yet' });
  const body = await readBody(req);
  const now = new Date().toISOString();
  l.notes.push({ at: now, type: 'coach_request', text: 'Learner tapped "Talk to my career coach"' + (body.from ? ` (from ${body.from})` : '') + '.', open: true, summaryPending: true });
  l.activity.push({ type: 'coach_request', detail: 'Tapped "Talk to my career coach"', at: now });
  store.saveLearner(l);
  log.logEvent('coach_button_clicked', { learnerId: l.id, detail: body.from || '' });
  writeHandoff(l.id, now).catch((err) => console.error('[handoff]', err.message || err)); // in the background; the learner is not kept waiting
  sendJson(res, 200, { ok: true });
});

// Handoff summary for a "Talk to my career coach" request, written in the background.
// The note is found again by its timestamp; the quote is kept only if the learner said it.
async function writeHandoff(id, at) {
  const l = store.getLearner(id);
  if (!l) return;
  let result = null;
  try { result = await crew.during('practice', id, () => agents.handoffSummary(l)); } catch (err) { console.error('[handoff]', err.message || err); }
  const fresh = store.getLearner(id);
  const note = fresh && fresh.notes.find((n) => n.type === 'coach_request' && n.at === at);
  if (!note) return;
  note.summaryPending = false;
  note.summary = String((result && result.summary) || '').slice(0, 600);
  note.quote = result && checks.learnerSaid(result.quote, fresh) ? String(result.quote).trim() : '';
  store.saveLearner(fresh);
  log.logEvent('handoff_summary', { learnerId: id, detail: note.summary ? 'written' : 'empty' });
}

// ---------- plan and prep agent ----------
const drafting = new Set(); // learner ids with a draft in progress

async function generateDraft(id) {
  const l = store.getLearner(id);
  if (!l || !l.intake.profile) return { ok: false, reason: 'Intake is not finished yet.' };
  const current = l.plan ? l.plan.status : 'none';
  if (!checks.canChangePlanStatus(current, 'Draft', 'agent')) return { ok: false, reason: 'The plan is approved. Reopen it as a draft first.' };
  const record = store.getRecordForAgents(id); // frozen, read-only copy
  const out = await crew.during('plan', id, () => agents.planPrep({ record, profile: l.intake.profile, skipped: l.intake.skipped, notes: l.notes }));
  const fresh = store.getLearner(id); // reload: the learner may have chatted meanwhile
  if (!checks.canChangePlanStatus(fresh.plan ? fresh.plan.status : 'none', 'Draft', 'agent')) return { ok: false, reason: 'The plan was approved meanwhile.' };
  fresh.plan = out.plan;
  fresh.brief = out.brief;
  store.saveLearner(fresh);
  log.logEvent('plan_drafted', { learnerId: id, detail: out.plan.source });
  return { ok: true };
}

function draftInBackground(id) {
  if (drafting.has(id)) return;
  drafting.add(id);
  generateDraft(id)
    .catch((err) => console.error('[draft]', err))
    .finally(() => drafting.delete(id));
}

// ---------- watcher agent ----------
async function runWatcherFor(id) {
  const l = store.getLearner(id);
  if (!l) return { created: 0, rejected: 0 };
  const proposals = await crew.during('watcher', id, () => agents.runWatcher(l));
  const fresh = store.getLearner(id);
  fresh.flags = fresh.flags || [];
  fresh.rejectedFlags = fresh.rejectedFlags || [];
  const seen = new Set(fresh.flags.concat(fresh.rejectedFlags).map((f) => f.key));
  let created = 0;
  let rejected = 0;
  for (const p of Array.isArray(proposals) ? proposals : []) {
    const key = p && p.key;
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const now = new Date().toISOString();
    const result = checks.validateFlag(p, fresh); // code check: evidence must match word for word
    if (result.ok) {
      const confidence = String(p.confidence).toLowerCase();
      fresh.flags.push({
        id: 'F' + Date.now().toString(36) + created,
        key,
        createdAt: now,
        summary: String(p.summary || 'Something to look at').slice(0, 200),
        evidence: String(p.evidence).trim(),
        confidence,
        otherExplanation: String(p.otherExplanation).slice(0, 300),
        status: 'open',
      });
      created++;
      log.logEvent('flag_created', { learnerId: id, detail: `${confidence}: ${p.summary}` });
    } else {
      fresh.rejectedFlags.push({ key, at: now, summary: String(p.summary || ''), evidence: String(p.evidence || ''), reason: result.reason });
      rejected++;
      log.logEvent('flag_rejected', { learnerId: id, detail: result.reason });
    }
  }
  store.saveLearner(fresh);
  log.logEvent('watcher_run', { learnerId: id, detail: `${created} created, ${rejected} rejected` });
  return { created, rejected };
}

// ---------- coach dashboard ----------
route('GET', '/api/coach/learners', (req, res) => {
  const list = store.listSample().map((s) => {
    const l = store.getLearner(s.id);
    return {
      id: s.id,
      label: s.label,
      shortDescription: s.shortDescription,
      welcomeSent: !!l,
      status: l ? l.status : 'not started',
      meeting: l && l.meeting ? l.meeting.slot : null,
      planStatus: l && l.plan ? l.plan.status : 'none',
      openFlags: l ? (l.flags || []).filter((f) => f.status === 'open').length : 0,
      openNotes: l ? l.notes.filter((n) => n.open).length : 0,
      safetyCheck: l ? l.notes.some((n) => n.open && n.type === 'crisis_words') : false,
      firstMeetingMet: !!(l && l.coachNotes.firstMeetingMet),
      demoWeek: l ? l.demoWeek : 0,
    };
  });
  sendJson(res, 200, list);
});

// Feedback on AI coach replies, newest first.
route('GET', '/api/coach/feedback', (req, res) => {
  sendJson(res, 200, store.readJson(FEEDBACK_FILE, []).reverse());
});

const watching = new Set(); // learner ids with a watcher review in progress

// Watcher in the background. The review time is stamped at the start, so a failed run can never repeat in a loop.
function watchInBackground(l) {
  if (watching.has(l.id)) return;
  l.watcherReviewedAt = new Date().toISOString();
  store.saveLearner(l);
  watching.add(l.id);
  runWatcherFor(l.id).catch((err) => console.error('[watcher]', err.message || err)).finally(() => watching.delete(l.id));
}

// ---------- Day One Crew: the crew panel and the coach's desk ----------
function sessionEvents() {
  const session = 'T' + store.getMeta().testSession;
  return log.readLog().filter((e) => e.testSession === session);
}

route('GET', '/api/crew/coach', (req, res) => {
  sendJson(res, 200, crew.coachPanel(store.listLearners(), sessionEvents()));
});

route('GET', '/api/crew/learner/:id', (req, res, params) => {
  const l = store.getLearner(params.id);
  if (!l) return sendJson(res, 404, { error: 'Welcome not sent yet' });
  sendJson(res, 200, crew.learnerPanel(l, sessionEvents()));
});

const HOURS_FILE = path.join(store.SESSION_DIR, 'coach-hours.json'); // { T12: 2.5 }
route('GET', '/api/coach/desk', (req, res) => {
  const learners = store.listLearners();
  if (/[?&]open=1/.test(req.url)) learners.filter(checks.needsWatcherReview).forEach(watchInBackground);
  const session = 'T' + store.getMeta().testSession;
  sendJson(res, 200, {
    learners: learners.map((l) => ({
      id: l.id, label: l.label, track: l.record.track, week: weekOf(l), status: l.status,
      intake: { confirmed: !!l.intake.confirmedAt, profile: l.intake.profile, skipped: l.intake.skipped },
      brief: l.brief, plan: l.plan, meeting: l.meeting, flags: l.flags || [], notes: l.notes.map((n, i) => ({ ...n, i })),
      coachChat: l.coachChat, coachMessages: l.coachMessages || [], outreachDraft: l.outreachDraft || null,
      facts: checks.quietFacts(l), drafting: drafting.has(l.id), watching: watching.has(l.id),
    })),
    feedback: store.readJson(FEEDBACK_FILE, []).filter((f) => f.testSession === session).reverse(),
    hours: store.readJson(HOURS_FILE, {})[session] ?? null,
    slots: sampleSlots(),
  });
});

route('POST', '/api/coach/hours', async (req, res) => {
  const hours = Number((await readBody(req)).hours);
  if (!(hours >= 0 && hours <= 80)) return sendJson(res, 400, { error: 'Enter hours from 0 to 80.' });
  const all = store.readJson(HOURS_FILE, {});
  all['T' + store.getMeta().testSession] = hours;
  store.writeJson(HOURS_FILE, all);
  log.logEvent('coach_hours_saved', { detail: String(hours) });
  sendJson(res, 200, { hours });
});

const hasOpenCrisis = (l) => l.notes.some((n) => n.open && n.type === 'crisis_words');

// Plan & prep drafts a message. It stays with the coach until they press Send.
// After a safety alert there is no AI draft: that message should be the coach's own words.
route('POST', '/api/coach/learners/:id/outreach-draft', async (req, res, params) => {
  const l = store.getLearner(params.id);
  if (!l) return sendJson(res, 404, { error: 'No such learner' });
  if (hasOpenCrisis(l)) return sendJson(res, 200, { text: '' });
  const asked = l.notes.some((n) => n.open && n.type === 'coach_request');
  const flags = (l.flags || []).filter((f) => f.status === 'open');
  const key = (asked ? 'asked|' : '') + flags.map((f) => f.id).join('|');
  if (l.outreachDraft && l.outreachDraft.key === key) return sendJson(res, 200, { text: l.outreachDraft.text });
  const raw = await crew.during('plan', l.id, () => agents.outreachDraft({ learner: l, flags, asked }));
  const fresh = store.getLearner(params.id);
  if (!fresh) return sendJson(res, 404, { error: 'No such learner' });
  fresh.outreachDraft = { key, text: checks.fillNames(raw, crew.firstName(fresh), crew.COACH.sign), at: new Date().toISOString() };
  store.saveLearner(fresh);
  log.logEvent('outreach_drafted', { learnerId: l.id });
  sendJson(res, 200, { text: fresh.outreachDraft.text });
});

// Closes what the coach has acted on. A safety alert stays open until the coach marks it handled.
function closeItems(l, decision) {
  const now = new Date().toISOString();
  (l.flags || []).filter((f) => f.status === 'open').forEach((f) => {
    Object.assign(f, { status: 'decided', decision, decidedAt: now });
    log.logEvent('flag_decided', { learnerId: l.id, detail: `${decision}: ${f.summary}` });
  });
  if (decision === 'reach_out') l.notes.filter((n) => n.open && n.type === 'coach_request').forEach((n) => Object.assign(n, { open: false, handledAt: now }));
}

// "Send": the message shows in the learner's own view of this app. Nothing is texted or emailed.
route('POST', '/api/coach/learners/:id/send', async (req, res, params) => {
  const text = String((await readBody(req)).text || '').trim().slice(0, 1000);
  const l = store.getLearner(params.id);
  if (!l) return sendJson(res, 404, { error: 'No such learner' });
  if (!text) return sendJson(res, 400, { error: 'Write a message first.' });
  const edited = !l.outreachDraft || l.outreachDraft.text !== text;
  l.coachMessages = (l.coachMessages || []).concat({ text, at: new Date().toISOString() });
  l.outreachDraft = null;
  closeItems(l, 'reach_out');
  store.saveLearner(l);
  log.logEvent('coach_message_sent', { learnerId: l.id, detail: edited ? 'edited by coach' : 'as drafted' });
  sendJson(res, 200, { ok: true });
});

route('POST', '/api/coach/learners/:id/call', async (req, res, params) => {
  const slot = String((await readBody(req)).slot || '');
  const l = store.getLearner(params.id);
  if (!l) return sendJson(res, 404, { error: 'No such learner' });
  if (!sampleSlots().includes(slot)) return sendJson(res, 400, { error: 'Pick one of the open times.' });
  l.meeting = { slot, bookedAt: new Date().toISOString(), bookedBy: 'coach' };
  if (l.status === 'booking') l.status = 'active';
  closeItems(l, 'reach_out');
  store.saveLearner(l);
  log.logEvent('meeting_booked', { learnerId: l.id, detail: slot + ' (by coach)' });
  sendJson(res, 200, { ok: true });
});

route('POST', '/api/coach/learners/:id/decide', async (req, res, params) => {
  const { decision } = await readBody(req);
  const l = store.getLearner(params.id);
  if (!l) return sendJson(res, 404, { error: 'No such learner' });
  if (!['watch', 'dismiss'].includes(decision)) return sendJson(res, 400, { error: 'Unknown decision' });
  closeItems(l, decision);
  store.saveLearner(l);
  sendJson(res, 200, { ok: true });
});

route('GET', '/api/coach/learners/:id', (req, res, params) => {
  const l = store.getLearner(params.id);
  if (!l) return sendJson(res, 404, { error: 'Welcome not sent yet' });
  // Watcher on open: if the learner wrote something since the last review, review in the background.
  if (checks.needsWatcherReview(l)) watchInBackground(l);
  sendJson(res, 200, { ...l, drafting: drafting.has(l.id), watching: watching.has(l.id) });
});

route('POST', '/api/coach/learners/:id/draft', async (req, res, params) => {
  if (drafting.has(params.id)) return sendJson(res, 409, { error: 'A draft is already being prepared.' });
  drafting.add(params.id);
  try {
    const r = await generateDraft(params.id);
    if (!r.ok) return sendJson(res, 400, { error: r.reason });
    sendJson(res, 200, { ok: true });
  } finally {
    drafting.delete(params.id);
  }
});

function cleanEditedWeeks(body, plan) {
  if (!Array.isArray(body.weeks)) return null;
  return plan.weeks.map((w, i) => ({ label: w.label, goal: String((body.weeks[i] && body.weeks[i].goal) || '').trim().slice(0, 400) || w.goal }));
}

function applyEdits(l, body) {
  const weeks = cleanEditedWeeks(body, l.plan);
  if (!weeks) return false;
  const changed = JSON.stringify(weeks) !== JSON.stringify(l.plan.weeks);
  if (changed) {
    l.plan.weeks = weeks;
    l.plan.editedByCoach = true;
    l.plan.editedAt = new Date().toISOString();
    log.logEvent('plan_edited', { learnerId: l.id });
  }
  return changed;
}

route('POST', '/api/coach/learners/:id/plan/save', async (req, res, params) => {
  const l = store.getLearner(params.id);
  if (!l || !l.plan) return sendJson(res, 404, { error: 'No plan yet' });
  if (l.plan.status !== 'Draft') return sendJson(res, 400, { error: 'Reopen the plan as a draft to edit it.' });
  const changed = applyEdits(l, await readBody(req));
  store.saveLearner(l);
  sendJson(res, 200, { ok: true, changed });
});

route('POST', '/api/coach/learners/:id/plan/approve', async (req, res, params) => {
  const l = store.getLearner(params.id);
  if (!l || !l.plan) return sendJson(res, 404, { error: 'No plan yet' });
  // Code check: only the coach's approve button can move a plan out of Draft.
  if (!checks.canChangePlanStatus(l.plan.status, 'Approved', 'coach')) return sendJson(res, 400, { error: 'Only a draft plan can be approved.' });
  applyEdits(l, await readBody(req));
  l.plan.status = 'Approved';
  l.plan.approvedAt = new Date().toISOString();
  store.saveLearner(l);
  log.logEvent('plan_approved', { learnerId: l.id, detail: l.plan.editedByCoach ? 'with coach edits' : 'as drafted' });
  sendJson(res, 200, { ok: true });
});

route('POST', '/api/coach/learners/:id/plan/reopen', (req, res, params) => {
  const l = store.getLearner(params.id);
  if (!l || !l.plan) return sendJson(res, 404, { error: 'No plan yet' });
  if (!checks.canChangePlanStatus(l.plan.status, 'Draft', 'coach')) return sendJson(res, 400, { error: 'Cannot reopen.' });
  l.plan.status = 'Draft';
  l.plan.approvedAt = null;
  store.saveLearner(l);
  log.logEvent('plan_reopened', { learnerId: l.id });
  sendJson(res, 200, { ok: true });
});

const FLAG_DECISIONS = { reach_out: "I'll reach out", watch: 'Keep an eye on it', dismiss: 'Dismissed' };
route('POST', '/api/coach/learners/:id/flags/:flagId', async (req, res, params) => {
  const l = store.getLearner(params.id);
  const flag = l && (l.flags || []).find((f) => f.id === params.flagId);
  if (!flag) return sendJson(res, 404, { error: 'No such flag' });
  const body = await readBody(req);
  if (!FLAG_DECISIONS[body.decision]) return sendJson(res, 400, { error: 'Unknown decision' });
  flag.status = 'decided';
  flag.decision = body.decision;
  flag.decidedAt = new Date().toISOString();
  store.saveLearner(l);
  log.logEvent('flag_decided', { learnerId: l.id, detail: `${body.decision}: ${flag.summary}` });
  sendJson(res, 200, { ok: true });
});

route('POST', '/api/coach/learners/:id/notes/:index/done', (req, res, params) => {
  const l = store.getLearner(params.id);
  const note = l && l.notes[Number(params.index)];
  if (!note) return sendJson(res, 404, { error: 'No such note' });
  note.open = false;
  note.handledAt = new Date().toISOString();
  store.saveLearner(l);
  log.logEvent('note_handled', { learnerId: l.id, detail: note.type });
  sendJson(res, 200, { ok: true });
});

route('POST', '/api/coach/learners/:id/coach-notes', async (req, res, params) => {
  const l = store.getLearner(params.id);
  if (!l) return sendJson(res, 404, { error: 'Welcome not sent yet' });
  const body = await readBody(req);
  const steps = [0, 1, 2].map((i) => String((body.nextSteps || [])[i] || '').trim().slice(0, 300));
  const met = !!body.firstMeetingMet;
  if (met && !l.coachNotes.firstMeetingMet) log.logEvent('first_meeting_met', { learnerId: l.id });
  l.coachNotes = { nextSteps: steps, firstMeetingMet: met, savedAt: new Date().toISOString() };
  store.saveLearner(l);
  log.logEvent('coach_notes_saved', { learnerId: l.id, detail: `${steps.filter(Boolean).length} next steps` });
  sendJson(res, 200, { ok: true });
});

route('POST', '/api/coach/learners/:id/watch', async (req, res, params) => {
  if (!store.getLearner(params.id)) return sendJson(res, 404, { error: 'Welcome not sent yet' });
  sendJson(res, 200, await runWatcherFor(params.id));
});

route('GET', '/api/log.csv', (req, res) => {
  log.logEvent('log_exported', {});
  res.writeHead(200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': 'attachment; filename="usage-log.csv"',
  });
  res.end(log.toCsv());
});

// ---------- demo controls ----------
// "Skip ahead one week": moves every learner's timeline back seven days, adds
// what a quiet week looks like (three missed check-ins for active learners;
// an unfinished step for everyone else), then runs the watcher.
// With a learnerId in the body (the guided demo), only that learner moves ahead.
route('POST', '/api/demo/skip-week', async (req, res) => {
  const body = await readBody(req);
  let learners = store.listLearners();
  if (body.learnerId) {
    learners = learners.filter((l) => l.id === String(body.learnerId));
    if (!learners.length) return sendJson(res, 404, { error: 'Welcome not sent yet' });
  }
  let flagsCreated = 0;
  const daysAgo = (d) => new Date(Date.now() - d * 864e5).toISOString();
  for (const l of learners) {
    store.shiftDates(l, -7);
    l.demoWeek = (l.demoWeek || 0) + 1;
    if (l.status === 'active') {
      [6, 4, 2].forEach((d) => l.activity.push({ type: 'checkin_missed', detail: 'No check-in', at: daysAgo(d) }));
    } else if (l.status === 'booking') {
      l.activity.push({ type: 'booking_pending', detail: 'First coach meeting not booked a week after intake', at: daysAgo(1) });
    } else {
      l.activity.push({ type: 'intake_pending', detail: 'Intake not finished a week after welcome', at: daysAgo(1) });
    }
    store.saveLearner(l);
    flagsCreated += (await runWatcherFor(l.id)).created;
  }
  log.logEvent('demo_skip_week', { detail: `${learners.length} learners, ${flagsCreated} new flags` });
  sendJson(res, 200, { learners: learners.length, flagsCreated });
});

route('GET', '/api/demo/session', (req, res) => {
  sendJson(res, 200, store.getMeta());
});

route('POST', '/api/demo/new-session', (req, res) => {
  const meta = store.newTestSession();
  log.logEvent('test_session_started', {});
  sendJson(res, 200, meta);
});

// "Chat as Learner S2" on the home page: sends the welcome, fills in a finished
// intake (answers from data/demo/intake-answers.json, profile built by code, no
// AI), and books the first meeting, so the learner opens straight to the chat.
route('POST', '/api/demo/quick-start/:id', (req, res, params) => {
  const problem = quickStart(params.id);
  if (problem) return sendJson(res, 404, { error: problem });
  sendJson(res, 200, { ok: true });
});

function quickStart(id) {
  const all = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'demo', 'intake-answers.json'), 'utf8'));
  if (!Object.prototype.hasOwnProperty.call(all, id)) return 'No quick-start answers for this learner';
  const answers = all[id];
  const l = store.createSession(id);
  if (!l) return 'No such learner';
  const now = new Date().toISOString();
  l.intake.started = true;
  l.intake.answers = answers;
  l.intake.step = intake.QUESTIONS.length;
  l.intake.completedAt = now;
  l.intake.profile = intake.buildProfile(store.getRecordForAgents(l.id), answers);
  l.meeting = { slot: sampleSlots()[0], bookedAt: now };
  l.status = 'active';
  l.activity.push({ type: 'meeting_booked', detail: l.meeting.slot, at: l.meeting.bookedAt });
  store.saveLearner(l);
  log.logEvent('demo_quick_start', { learnerId: l.id });
  draftInBackground(l.id); // plan and prep agent drafts for the coach; stays Draft
  return null;
}

// Day One Crew: Jordan (the learner in the demo) plus three learners already in the program.
// Only adds who is missing, so it is safe to call every time a page opens.
const CREW_LEARNERS = ['M1', 'P1', 'L1'];
function readyCrew(confirmed, day60) {
  if (day60) readyJordanDay60(); else readyJordan(confirmed);
  CREW_LEARNERS.filter((id) => !store.getLearner(id)).forEach((id) => {
    const l = store.createSession(id);
    const pre = store.getSample(id).preload;
    if (pre.planApproved) {
      l.plan = { weeks: mock.draftWeeks(l.record, l.intake.profile), status: 'Approved', draftedAt: l.welcomeSentAt, approvedAt: l.welcomeSentAt, source: 'sample', editedByCoach: false };
      l.brief = mock.draftBrief(l.record, l.intake.profile, l.intake.skipped, l.notes);
    }
    watchInBackground(l); // the watcher really reviews their last few weeks
  });
}

// Jordan arrives with intake done: the answers and profile are sample data, and Jordan
// still has to confirm them. With confirmed, that is done too and a meeting is booked.
function readyJordan(confirmed) {
  const l = store.createSession('J1');
  if (l.intake.profile) return;
  const now = new Date().toISOString();
  const answers = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'demo', 'intake-answers.json'), 'utf8')).J1;
  l.intake = { started: true, step: intake.QUESTIONS.length, answers, skipped: [], messages: [], profile: structuredClone(store.getSample('J1').profile), completedAt: now };
  l.status = 'booking';
  if (confirmed) {
    l.intake.confirmedAt = now;
    l.meeting = { slot: sampleSlots()[0], bookedAt: now };
    l.status = 'active';
  }
  store.saveLearner(l);
  if (confirmed) draftInBackground(l.id);
}

// "Jordan at 60 day check in": Jordan two months in, with an approved plan, practice
// history, and a check in from the coach. Ready-made data, so there is no AI wait.
function readyJordanDay60() {
  const l = store.createSession('J1');
  if (l.intake.profile) return;
  const demo = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'demo', 'jordan-day60.json'), 'utf8'));
  const daysAgo = (d) => new Date(Date.now() - d * 864e5).toISOString();
  const answers = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'demo', 'intake-answers.json'), 'utf8')).J1;
  const start = daysAgo(60);
  l.welcomeSentAt = start;
  l.intake = { started: true, step: intake.QUESTIONS.length, answers, skipped: [], messages: [], profile: structuredClone(store.getSample('J1').profile), completedAt: start, confirmedAt: start };
  l.intake.profile.correction = 'I also pick up my daughter from daycare at 4.';
  l.intake.profile.barriers.push({ type: 'childcare', detail: 'Daycare pickup at 4' });
  l.status = 'active';
  l.meeting = { slot: sampleSlots()[0], bookedAt: daysAgo(2) }; // the next one-on-one
  l.plan = { weeks: demo.weeks, status: 'Approved', draftedAt: daysAgo(59), approvedAt: daysAgo(58), source: 'sample', editedByCoach: true };
  l.brief = mock.draftBrief(l.record, l.intake.profile, [], l.notes);
  l.activity = [{ type: 'meeting_held', detail: 'First meeting with career coach', at: daysAgo(57) }]
    .concat(demo.activity.map((a) => ({ type: a.type, detail: a.detail, at: daysAgo(a.daysAgo) })));
  l.coachChat = demo.chat.map((m) => ({ role: m.role, text: m.text, feature: m.feature, at: daysAgo(m.daysAgo) }));
  l.demoWeek = 8;
  l.checkIn = { ...demo.checkIn, day: 60, at: new Date().toISOString() };
  store.saveLearner(l);
}

route('POST', '/api/demo/ready', (req, res) => {
  readyCrew(false);
  sendJson(res, 200, { ok: true });
});

// Fresh run: archives every chat first, then starts over.
route('POST', '/api/demo/reset', async (req, res) => {
  const body = await readBody(req);
  if (watching.size || drafting.size || crew.busyWith().length) return sendJson(res, 409, { error: 'An agent is still working. Try again in a few seconds.' });
  const meta = store.newTestSession();
  log.logEvent('test_session_started', {});
  readyCrew(!!body.confirmed, !!body.day60);
  sendJson(res, 200, meta);
});

route('POST', '/api/demo/clear-log', (req, res) => {
  store.archiveUsageLog(); // copy first; nothing is deleted without a copy
  log.clearLog();
  sendJson(res, 200, { ok: true });
});

// "Save this chat" demo control on the learner page.
route('POST', '/api/demo/save-chat/:id', async (req, res, params) => {
  const l = store.getLearner(params.id);
  if (!l) return sendJson(res, 404, { error: 'No such learner' });
  const body = await readBody(req);
  if (!store.SAVE_TAGS.includes(body.tag)) return sendJson(res, 400, { error: 'Unknown tag' });
  if (!(l.coachChat || []).length) return sendJson(res, 400, { error: 'Nothing to save yet' });
  const note = String(body.note || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  const name = store.saveStarredChat(l, body.tag, note);
  sendJson(res, 200, { ok: true, name });
});

// ---------- static files ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'application/javascript', '.svg': 'image/svg+xml', '.png': 'image/png' };
function serveStatic(req, res) {
  let urlPath = decodeURIComponent(req.url.split('?')[0]);
  if (urlPath === '/') urlPath = '/index.html';
  const file = path.normalize(path.join(PUBLIC_DIR, urlPath));
  if (!file.startsWith(PUBLIC_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    return res.end('Not found');
  }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const urlPath = req.url.split('?')[0];
  for (const r of routes) {
    const m = urlPath.match(r.regex);
    if (m && r.method === req.method) {
      const params = {};
      r.keys.forEach((k, i) => (params[k] = m[i + 1]));
      try {
        return await r.handler(req, res, params);
      } catch (err) {
        console.error(err);
        return sendJson(res, 500, { error: 'Something went wrong on the server.' });
      }
    }
  }
  if (urlPath.startsWith('/api/')) return sendJson(res, 404, { error: 'Unknown route' });
  serveStatic(req, res);
});

server.listen(PORT, () => {
  console.log('');
  console.log('  Day One Crew');
  console.log('  Open  http://localhost:' + PORT);
  const why = agents.FORCED_MOCK ? 'started with npm run mock' : 'no ANTHROPIC_API_KEY set';
  console.log('  Mode  ' + (agents.MOCK_MODE ? 'MOCK (' + why + ', pre-written replies)' : 'LIVE (' + agents.MODEL + ')'));
  console.log('');
});
