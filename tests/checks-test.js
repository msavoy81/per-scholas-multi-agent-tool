// checks-test.js: proves the plain-code checks work. Run with:  npm test
'use strict';
const assert = require('node:assert');
const path = require('path');
const checks = require('../lib/checks');
const store = require('../lib/store');

function test(name, fn) {
  try { fn(); console.log('  ✓ ' + name); } catch (err) { console.log('  ✗ ' + name + '\n    ' + err.message); process.exitCode = 1; }
}

console.log('Code checks');

test('Crisis words are caught, everyday words are not', () => {
  assert.ok(checks.hasCrisisWords('Some days I feel like I want to die'));
  assert.ok(checks.hasCrisisWords('I CANT GO ON like this'));
  assert.ok(!checks.hasCrisisWords('I am excited and a bit nervous to start'));
  // Indirect wording, and the curly apostrophe phones type
  assert.ok(checks.hasCrisisWords("Honestly I don't see the point anymore, everyone would be better off without me"));
  assert.ok(checks.hasCrisisWords('I don\u2019t want to be here anymore'));
  assert.ok(checks.hasCrisisWords('Nobody would miss me'));
  assert.ok(!checks.hasCrisisWords("There's no point in applying before my certificate is done"));
  assert.ok(checks.CRISIS_MESSAGE.includes('911'));
});

test('Coach replies can be rated once each, safety replies cannot', () => {
  assert.ok(checks.canRate({ role: 'agent', text: 'Nice start. Try adding a number.' }));
  assert.ok(!checks.canRate({ role: 'learner', text: 'hello' }));
  assert.ok(!checks.canRate({ role: 'agent', text: 'I am here.', crisis: true }));
  assert.ok(!checks.canRate({ role: 'agent', text: 'Please call or text 988.' }));
  assert.ok(!checks.canRate(undefined));
  const first = { testSession: 'T1', learnerId: 'S2', index: 1, rating: 'up' };
  const changed = { ...first, rating: 'down' };
  const other = { ...first, testSession: 'T2' };
  assert.deepStrictEqual(checks.upsertFeedback([first], changed), [changed]);
  assert.strictEqual(checks.upsertFeedback([first], other).length, 2);
});

test('Empty or broken agent replies become a friendly fallback', () => {
  assert.ok(checks.safeReply('learner-coach', '').length > 10);
  assert.ok(checks.safeReply('intake', null).length > 10);
  assert.ok(checks.safeReply('learner-coach', 'x'.repeat(5000)).length < 300);
  assert.strictEqual(checks.safeReply('learner-coach', ' Hello there '), 'Hello there');
});

test('Only the coach can approve a plan, and only from Draft', () => {
  assert.ok(checks.canChangePlanStatus('Draft', 'Approved', 'coach'));
  assert.ok(!checks.canChangePlanStatus('Draft', 'Approved', 'agent'));
  assert.ok(!checks.canChangePlanStatus('none', 'Approved', 'coach'));
  assert.ok(!checks.canChangePlanStatus('Approved', 'Draft', 'agent'));
  assert.ok(checks.canChangePlanStatus('Approved', 'Draft', 'coach'));
  assert.strictEqual(checks.enforceDraft({ status: 'Approved', weeks: [] }).status, 'Draft');
});

test('Briefs keep 3 to 5 questions and placeholder resources only', () => {
  assert.strictEqual(checks.clampQuestions(['a'], ['b', 'c', 'd']).length, 3);
  assert.strictEqual(checks.clampQuestions(['1', '2', '3', '4', '5', '6', '7'], []).length, 5);
  const r = checks.placeholderResources([{ type: 'childcare' }, { type: 'technology' }]);
  assert.deepStrictEqual(r.map((x) => x.label), ['Sample childcare resource', 'Sample technology resource']);
});

test('Flags need word-for-word evidence, a confidence level, and another explanation', () => {
  const learner = {
    coachChat: [{ role: 'learner', text: 'My laptop keeps freezing during the video lessons.' }, { role: 'agent', text: 'You should quit.' }],
    activity: [{ type: 'checkin_missed', detail: 'No check-in' }],
  };
  const good = { evidence: 'My laptop keeps freezing', confidence: 'medium', otherExplanation: 'May already be fixed.' };
  assert.ok(checks.validateFlag(good, learner).ok);
  assert.ok(checks.validateFlag({ ...good, evidence: 'No check-in' }, learner).ok);
  assert.ok(!checks.validateFlag({ ...good, evidence: 'My computer is broken' }, learner).ok, 'paraphrase must fail');
  assert.ok(!checks.validateFlag({ ...good, evidence: 'You should quit.' }, learner).ok, 'AI words are not learner evidence');
  assert.ok(!checks.validateFlag({ ...good, confidence: 'very high' }, learner).ok);
  assert.ok(!checks.validateFlag({ ...good, otherExplanation: '' }, learner).ok);
});

test('Agents get a frozen copy of the admissions record', () => {
  const record = store.getRecordForAgents('S1');
  assert.ok(Object.isFrozen(record) && Object.isFrozen(record.decision));
  assert.throws(() => { record.decision.status = 'Changed'; });
  assert.strictEqual(store.getSample('S1').record.decision.status, 'Accepted');
});

test('Nothing can be written outside data/sessions/', () => {
  const target = path.join(__dirname, '..', 'data', 'sample', 'should-not-exist.json');
  assert.throws(() => store.writeJson(target, {}));
});

test('Saved chats become a readable transcript with the evidence label', () => {
  const learner = {
    id: 'S9', label: 'Learner S9',
    coachChat: [
      { role: 'learner', text: 'Ask me an interview question.', feature: 'interview' },
      { role: 'agent', text: 'Tell me about a project you are proud of.' },
      { role: 'learner', text: 'Thanks, that helped.', feature: 'general' },
      { role: 'agent', text: 'Glad to hear it.', crisis: true },
    ],
  };
  const t = store.formatTranscript(learner, { testSession: 4, tag: 'Bug', note: 'Too long' });
  assert.ok(t.split('\n')[0].startsWith('Evidence-informed test conversation'));
  assert.ok(t.includes('Sample learner: S9 (Learner S9)'));
  assert.ok(t.includes('Test session: T4') && t.includes('Tag: Bug') && t.includes('Note: Too long'));
  const a = t.indexOf('Learner [interview]: Ask me an interview question.');
  const b = t.indexOf('AI coach: Tell me about a project you are proud of.');
  assert.ok(a > -1 && b > a, 'messages appear in order with speaker labels');
  assert.ok(t.includes('Learner: Thanks, that helped.'), 'general messages have no feature tag');
  assert.ok(t.includes('(988 crisis information was shown here.)'));
  assert.ok(store.formatTranscript({ id: 'S9', coachChat: [] }).includes('(No messages in the AI coach chat.)'));
});

test('The watcher reviews only when the learner wrote something new', () => {
  const l = { coachChat: [{ role: 'learner', text: 'hi', at: '2026-11-25T10:00:00Z' }, { role: 'agent', text: 'hello', at: '2026-11-25T10:00:05Z' }] };
  assert.ok(checks.needsWatcherReview(l), 'never reviewed');
  assert.ok(!checks.needsWatcherReview({ ...l, watcherReviewedAt: '2026-11-25T10:01:00Z' }), 'nothing new since review');
  assert.ok(checks.needsWatcherReview({ ...l, watcherReviewedAt: '2026-11-25T09:00:00Z' }), 'new message since review');
  assert.ok(!checks.needsWatcherReview({ coachChat: [] }), 'no learner messages');
});

test("A handoff quote must be the learner's own words", () => {
  const l = { coachChat: [{ role: 'learner', text: 'I am nervous about the first week.' }, { role: 'agent', text: 'That makes sense.' }] };
  assert.ok(checks.learnerSaid('nervous about the first week', l));
  assert.ok(!checks.learnerSaid('That makes sense.', l), 'AI words are not the learner words');
  assert.ok(!checks.learnerSaid('I am worried about week one', l), 'paraphrase fails');
  assert.ok(!checks.learnerSaid('', l));
});

test('Quiet-learner facts are plain counts from the activity log', () => {
  const now = Date.parse('2026-12-08T12:00:00Z');
  const at = (d) => new Date(now - d * 864e5).toISOString();
  const activity = [16, 14, 12, 11, 10, 9].map((d) => ({ type: 'interview', detail: 'x', at: at(d) }))
    .concat([{ type: 'checkin', at: at(9) }, { type: 'checkin_missed', at: at(2) }, { type: 'checkin_missed', at: at(5) }]);
  const f = checks.quietFacts({ activity, coachChat: [{ role: 'learner', text: 'hi', at: at(9) }, { role: 'agent', text: 'hello', at: at(1) }] }, now);
  assert.deepStrictEqual(f.missed, [at(5), at(2)], 'missed in a row, oldest first');
  assert.strictEqual(f.daysSincePractice, 9);
  assert.strictEqual(f.usualPerWeek, 3);
  assert.strictEqual(f.practicedThisWeek, 0);
  assert.strictEqual(f.lastMessageAt, at(9), 'only the learner counts');
  assert.strictEqual(checks.quietFacts({}, now).daysSincePractice, null);
});

test('Practice feedback needs one thing that worked and one fix, and names are filled in by code', () => {
  assert.strictEqual(checks.cleanPractice({ worked: '', fix: 'Add a result.' }), null);
  assert.strictEqual(checks.cleanPractice({ worked: 'Clear.', fix: '' }).ready, true);
  assert.strictEqual(checks.cleanPractice({ worked: 'Clear.', fix: '', ready: 'true' }).ready, true);
  assert.strictEqual(checks.cleanPractice(null), null);
  assert.deepStrictEqual(checks.cleanPractice({ worked: 'Clear and specific.', fix: 'ignored', ready: true }), { worked: 'Clear and specific.', fix: '', other: '', ready: true });
  assert.strictEqual(checks.cleanPractice({ worked: 'x', fix: 'y', ready: 'yes' }).ready, false);
  assert.strictEqual(checks.cleanPractice({ worked: 'A **b**', fix: 'c' }).worked, 'A b');
  assert.deepStrictEqual(checks.cleanPractice({ worked: 'x', fix: 'y', other: 'Want to talk to your coach?' }), { worked: '', fix: '', other: 'Want to talk to your coach?', ready: false });
  assert.strictEqual(checks.fillNames('"Hi [NAME], it\'s [COACH]."', 'Sam', 'your career coach'), "Hi Sam, it's your career coach.");
});

test("The learner's crew panel never mentions flags", () => {
  const crew = require('../lib/crew');
  const l = { id: 'X', label: 'Sam Lee', intake: { profile: {} }, coachChat: [], notes: [], plan: null, flags: [{ status: 'open', confidence: 'high' }], coachMessages: [], meeting: null };
  const events = [{ learnerId: 'X', type: 'intake_completed' }, { learnerId: 'X', type: 'flag_created' }, { learnerId: 'X', type: 'outreach_drafted' }];
  const mine = crew.learnerPanel(l, events);
  assert.ok(!/flag/i.test(JSON.stringify(mine)));
  assert.strictEqual(mine.active, 'intake');
  assert.strictEqual(crew.coachPanel([l], events).people, 1);
});

test("The learner sees their own profile, but not the interviewer's notes or the decision", () => {
  const { learnerProfile } = require('../lib/intake');
  const seen = learnerProfile({ interviewDate: '2026-11-10', track: 'IT Support', backgroundShort: 'restaurant work', whyNowShort: 'you want steadier hours', scheduleConversation: 'Days.', interviewerNotes: 'PRIVATE', decision: { status: 'PRIVATE' } });
  assert.strictEqual(seen.background, 'Restaurant work.');
  assert.ok(!/PRIVATE/.test(JSON.stringify(seen)));
});

test('The AI coach reads what this learner said about its replies, newest first, never crisis words', () => {
  const list = [
    { learnerId: 'J1', rating: 'down', comment: 'too long', asked: 'hi', reply: 'A long reply', at: '2026-12-01T00:00:00Z' },
    { learnerId: 'J1', rating: 'up', comment: "don't assume we know nothing", asked: 'too basic', reply: 'Try DNS', at: '2026-12-02T00:00:00Z' },
    { learnerId: 'J1', rating: 'down', comment: 'I want to kill myself', reply: 'x', at: '2026-12-03T00:00:00Z' },
    { learnerId: 'M1', rating: 'up', comment: 'other learner', reply: 'y', at: '2026-12-04T00:00:00Z' },
  ];
  const notes = checks.feedbackNotes(list, 'J1');
  assert.strictEqual(notes.length, 2);
  assert.ok(notes[0].startsWith('- Helpful') && notes[0].includes("don't assume"));
  assert.ok(notes[1].startsWith('- Not helpful'));
  assert.ok(!/kill|other learner/.test(notes.join(' ')));
});

if (process.exitCode) console.log('\nSome checks failed.'); else console.log('\nAll code checks passed.');
