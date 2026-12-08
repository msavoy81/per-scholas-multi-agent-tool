// learn.js: the learner path. Intake, My plan, Practice, Need a person.

const ID = 'J1';
const COACH = 'Dana';
const STEPS = [
  { id: 'intake', name: 'Intake', icon: 'clipboard-text' },
  { id: 'plan', name: 'My plan', icon: 'calendar-check' },
  { id: 'practice', name: 'Practice', icon: 'chats-circle' },
  { id: 'person', name: 'Need a person', icon: 'hand-waving' },
];
const QUESTIONS = ['Tell me about yourself', 'A time you solved a problem under pressure', 'Why are you switching into tech?', 'Explain a tech issue simply'];
const CRISIS_TEXT = 'You can call or text 988 (the Suicide & Crisis Lifeline in the US) any time, day or night. If you are in immediate danger, call 911. ' + COACH + ' has been notified and will reach out.';

let me = null;
let step = null;
let intake = null; // { messages, step, total, done }
let seenMessages = 0;
let checkCrew = () => {};

const base = '/api/learners/' + ID;
const loadMe = async () => { me = await api(base + '/me'); };

function go(id) {
  step = id;
  history.replaceState(null, '', '#' + id);
  if (id === 'person') { seenMessages = (me.coachMessages || []).length; sessionStorage.setItem('seen', seenMessages); }
  drawNav();
  ({ intake: showIntake, plan: showPlan, practice: showPractice, person: showPerson })[id]();
  $('work').scrollTop = 0;
}

function drawNav() {
  const unread = Math.max(0, (me.coachMessages || []).length - seenMessages);
  drawSteps(STEPS, step, { person: unread }, go, { href: '/desk.html', text: 'Switch to coach' });
  $('who').textContent = [me.label, me.track, 'Week ' + me.week].join(' · ');
}

function careCard() {
  return panel([
    el('h2', { text: 'You deserve a person right now' }),
    el('p', { text: CRISIS_TEXT }),
    el('div', {}, [el('button', { class: 'btn go', text: 'Talk to my coach', onclick: () => openModal('crisis') })]),
  ], 'care');
}

// ---------- Intake ----------
async function showIntake() {
  if (me.intake.profile && !(intake && intake.justDone)) {
    const p = me.intake.profile;
    return show([
      heading('Your intake is done', `${COACH} reads this before you meet, so you don't start from scratch.`),
      panel([
        el('h3', { text: 'What you shared' }),
        el('p', {}, [el('strong', { text: 'What could get in the way: ' }), p.barriers.length ? p.barriers.map((b) => b.type).join(', ') : 'nothing shared']),
        el('p', {}, [el('strong', { text: 'How you like support: ' }), p.supportPreferences]),
      ]),
      el('div', {}, [el('button', { class: 'btn go', text: 'See my plan', onclick: () => go('plan') })]),
    ]);
  }
  if (!me.intake.started) {
    const err = el('p', { class: 'error', role: 'alert' });
    const start = el('button', { class: 'btn go', text: "Let's start" });
    start.addEventListener('click', () => press(start, err, async () => {
      intake = await api(base + '/intake/start', 'POST');
      me.intake.started = true;
      if (step === 'intake') drawIntake();
    }));
    return show([
      heading("Congratulations, you're in!", 'A few quick questions, so your support starts on day one.'),
      panel([
        el('p', { text: 'Why are you enrolling? What could get in the way? Every question is optional, and you can skip any of them.' }),
        el('p', { class: 'soft', text: `The Intake assistant is an AI. What you share goes to ${COACH} and your practice coach. It is never used for admissions decisions.` }),
        el('div', { class: 'row' }, [start, el('button', { class: 'btn quiet', text: 'Not now', onclick: () => go('practice') })]),
        err,
      ]),
    ]);
  }
  if (!intake) intake = await api(base + '/intake/start', 'POST');
  if (step === 'intake') drawIntake();
}

function drawIntake(waiting, draft, problem) {
  const talk = el('div', { class: 'talk' });
  intake.messages.forEach((m) => {
    talk.appendChild(el('div', { class: 'say' + (m.role === 'learner' ? ' me' : '') }, m.role === 'learner' ? [m.text === '(skipped)' ? 'Skipped' : m.text] : rich(m.text)));
    if (m.crisis) talk.appendChild(careCard());
  });
  const kids = [heading('Intake', 'Every question is optional.'), talk];
  if (waiting) kids.push(el('p', { class: 'wait', text: 'Reading your answer' }));
  else if (intake.done) {
    kids.push(panel([
      el('h2', { text: `Next, pick a time to meet ${COACH}` }),
      slotPicker(() => go('plan')),
      el('div', {}, [el('button', { class: 'btn quiet', text: 'Not now', onclick: () => go('plan') })]),
    ]));
  } else {
    const box = el('textarea', { rows: '2', placeholder: 'Type your answer', 'aria-label': 'Your answer' });
    box.value = draft || '';
    const send = () => { if (box.value.trim()) answer({ text: box.value.trim() }); };
    box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
    kids.push(el('div', { class: 'compose' }, [box, el('button', { class: 'btn go', text: 'Send', onclick: send })]));
    kids.push(el('p', { class: 'error', role: 'alert', text: problem || '' }));
    kids.push(el('div', { class: 'row' }, [
      el('span', { class: 'soft small', text: `Question ${intake.step + 1} of ${intake.total}` }),
      el('button', { class: 'btn text push', text: 'Skip this one', onclick: () => answer({ skip: true }) }),
      el('button', { class: 'btn quiet', text: 'Skip the rest', onclick: () => answer({ skip: true, skipRest: true }) }),
    ]));
    setTimeout(() => box.focus({ preventScroll: true }), 30);
  }
  show(kids);
  $('work').scrollTop = $('work').scrollHeight;
}

async function answer(body) {
  const before = intake;
  intake = { ...before, messages: before.messages.concat({ role: 'learner', text: body.skip ? '(skipped)' : body.text }) };
  drawIntake(true);
  setTimeout(checkCrew, 150);
  let problem = '';
  try {
    intake = await api(base + '/intake/answer', 'POST', body);
    if (intake.done) { await loadMe(); intake.justDone = true; }
  } catch (e) {
    intake = before;
    problem = 'That did not go through. Try again.';
  }
  if (step === 'intake') drawIntake(false, problem ? body.text : '', problem);
}

function slotPicker(then) {
  const box = el('div', { class: 'chips' });
  const err = el('p', { class: 'error', role: 'alert' });
  api(base + '/slots').then(({ slots }) => slots.forEach((s) => {
    const b = el('button', { class: 'btn', text: s });
    b.addEventListener('click', () => press(b, err, async () => {
      await api(base + '/book', 'POST', { slot: s });
      if (intake) intake.justDone = false;
      await loadMe();
      then();
    }));
    box.appendChild(b);
  })).catch(() => { err.textContent = 'Could not load times. Try again in a moment.'; });
  return el('div', {}, [box, err]);
}

// ---------- My plan ----------
function showPlan() {
  if (intake) intake.justDone = false;
  if (me.plan) {
    return show([
      el('div', { class: 'row' }, [heading('My plan'), el('span', { class: 'tag high push' }, [icon('check-circle'), 'Approved by ' + COACH])]),
      panel([el('ol', { class: 'weeks' }, me.plan.weeks.map((w) => el('li', {}, [el('b', { text: w.label }), el('span', { text: w.goal })])))]),
      el('div', {}, [el('button', { class: 'btn go', text: 'Start practicing', onclick: () => go('practice') })]),
    ]);
  }
  const done = !!me.intake.profile;
  show([
    heading('My plan'),
    panel([
      el('h2', { text: done ? `${COACH} is reviewing your plan` : 'Your plan starts with intake' }),
      el('p', { text: done
        ? `Plan & prep drafts it from what you shared. You'll see it here as soon as ${COACH} approves it.`
        : `Answer what you like, skip the rest. Plan & prep drafts a plan, and ${COACH} approves it before you see it.` }),
      el('div', {}, [el('button', { class: 'btn go', text: done ? 'Practice while you wait' : 'Go to intake', onclick: () => go(done ? 'practice' : 'intake') })]),
    ]),
  ]);
}

// ---------- Practice ----------
// p is the round on screen. It stays put when the learner visits another step.
const p = { mode: 'interview', question: null, own: false, draft: '', attempt: 1, answer: null, reply: null, index: null, waiting: false, error: '' };
const chat = { draft: '', feature: 'general', waiting: false, error: '' };

function newQuestion(question, own) {
  Object.assign(p, { question, own: !!own, draft: '', attempt: 1, answer: null, reply: null, index: null, error: '', lastFix: '' });
  showPractice();
}

function showPractice() {
  const mode = (id, label) => el('button', { class: p.mode === id ? 'on' : '', 'aria-pressed': String(p.mode === id), text: label, onclick: () => { p.mode = id; showPractice(); } });
  const kids = [
    el('div', { class: 'row title' }, [
      heading('Practice', p.mode === 'interview' ? 'Pick a question, answer it, get one thing to fix.' : 'Check in, practice a conversation, or ask a question.'),
      el('div', { class: 'seg push' }, [mode('interview', 'Interview'), mode('chat', 'Chat')]),
    ]),
  ];
  (p.mode === 'interview' ? interviewKids : chatKids)(kids);
  kids.push(el('p', { class: 'notice', text: `Your practice coach is an AI, not a person. ${COACH} may review what you write here.` }));
  show(kids);
}

function interviewKids(kids) {
  const chip = (label, on, pick) => {
    const b = el('button', { class: 'chip' + (on ? ' on' : ''), 'aria-pressed': String(on), text: label, onclick: pick });
    b.disabled = p.waiting;
    return b;
  };
  kids.push(el('div', { class: 'chips' }, QUESTIONS.map((q) => chip(q, !p.own && p.question === q, () => newQuestion(q))).concat(chip('My own question', p.own, () => newQuestion('', true)))));

  if (p.question === null) {
    kids.push(panel([el('h2', { text: 'Which one makes you most nervous?' }), el('p', { class: 'soft', text: 'Start there. Nobody sees your first try but you, your practice coach, and ' + COACH + '.' })]));
    return;
  }
  if (p.answer !== null) {
    kids.push(panel([
      el('h3', { text: (p.own ? p.question + ' · ' : '') + 'Your answer · try ' + p.attempt }),
      el('p', { class: 'answer', text: p.answer }),
    ]));
    if (p.waiting) { kids.push(el('p', { class: 'wait', text: 'Your practice coach is reading it' })); return; }
    kids.push(replyCard());
    if (p.reply.crisis) kids.push(careCard());
    return;
  }

  const own = p.own ? el('input', { type: 'text', maxlength: '200', placeholder: 'Type the question you want to practice', 'aria-label': 'Your question' }) : null;
  if (own) { own.value = p.question; own.addEventListener('input', () => { p.question = own.value; }); }
  const box = el('textarea', { rows: '5', placeholder: 'Answer the way you would in the room. A few sentences is fine.', 'aria-label': 'Your answer' });
  box.value = p.draft;
  box.addEventListener('input', () => { p.draft = box.value; });
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendAnswer(); } });
  kids.push(panel([
    own || el('h2', { text: p.question }),
    p.lastFix ? el('p', { class: 'small', style: 'color: var(--deep)' }, [el('strong', { text: 'Your one fix: ' }), p.lastFix]) : null,
    box,
    el('div', { class: 'row' }, [el('button', { class: 'btn go', text: 'Get one fix', onclick: sendAnswer }), el('span', { class: 'soft small', text: 'Try ' + p.attempt })]),
    el('p', { class: 'error', role: 'alert', text: p.error }),
  ]));
  setTimeout(() => (own && !p.question ? own : box).focus({ preventScroll: true }), 30);
}

async function sendAnswer() {
  if (p.waiting) return;
  if (!p.question.trim() || !p.draft.trim()) { p.error = p.question.trim() ? 'Type an answer first.' : 'Type your question first.'; return showPractice(); }
  Object.assign(p, { answer: p.draft.trim(), waiting: true, error: '' });
  showPractice();
  setTimeout(checkCrew, 150);
  try {
    const r = await api(base + '/practice', 'POST', { question: p.question, text: p.answer, attempt: p.attempt });
    Object.assign(p, { reply: r.message, index: r.index });
    await loadMe().catch(() => {});
  } catch (e) {
    Object.assign(p, { answer: null, error: e.message === 'Failed to fetch' ? 'Lost the connection. Your answer is still here, so try once more.' : e.message });
  }
  p.waiting = false;
  if (step === 'practice') { showPractice(); if (p.reply) $('work').scrollTo({ top: $('work').scrollHeight, behavior: 'smooth' }); }
  checkCrew();
}

function replyCard() {
  const m = p.reply;
  const f = m.practice;
  const structured = f && f.fix;
  const again = () => { Object.assign(p, { lastFix: structured ? f.fix : '', draft: p.answer, answer: null, reply: null, attempt: p.attempt + 1 }); showPractice(); };
  const next = () => newQuestion(null);
  return panel([
    el('div', { class: 'by' }, [icon('chats-circle'), el('b', { text: 'Practice coach' }), '· AI']),
    structured ? el('p', { text: f.worked }) : el('p', { class: 'answer' }, rich(m.text)),
    structured ? el('div', {}, [el('h3', { text: 'One fix' }), el('p', { class: 'fix', text: f.fix })]) : null,
    el('div', { class: 'row' }, [
      el('button', { class: 'btn go', onclick: again }, [icon('arrow-counter-clockwise'), 'Try again']),
      el('button', { class: 'btn text', text: 'Next question', onclick: next }),
      canRate(m) ? rating(m, p.index) : null,
    ]),
  ], 'mint');
}

// Same rule as canRate in lib/checks.js: safety replies are not rated.
function canRate(m) {
  return m.role === 'agent' && !m.crisis && !/\b988\b/.test(m.text);
}

function rating(m, index) {
  const box = el('div', { class: 'stack tight' });
  let open = false;
  let problem = '';
  async function save(value, comment) {
    problem = '';
    try { m.feedback = (await api(base + '/feedback', 'POST', { index, rating: value, comment })).feedback; } catch (e) { problem = 'Not saved. Try again.'; }
    return !problem;
  }
  function draw() {
    const f = m.feedback;
    const thumb = (value, label) => el('button', {
      class: 'thumb' + (f && f.rating === value ? ' on' : ''), 'aria-label': label, title: label, 'aria-pressed': String(!!f && f.rating === value),
      onclick: async () => { if (await save(value, f ? f.comment : '')) open = !m.feedback.comment; draw(); },
    }, [icon('thumbs-' + value)]);
    box.className = 'stack tight push' + (open ? ' wide' : '');
    const kids = [el('div', { class: 'rate' }, [
      'Helpful?', thumb('up', 'Yes, helpful'), thumb('down', 'No, not helpful'),
      f && !open ? el('span', { text: 'Thanks, ' + COACH + ' can see this.' }) : null,
    ])];
    if (open) {
      const input = el('input', { type: 'text', maxlength: '500', placeholder: 'Add a comment (optional)', 'aria-label': 'Add a comment (optional)' });
      const send = async () => { if (input.value.trim() && await save(m.feedback.rating, input.value.trim())) { open = false; draw(); } };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); send(); } });
      kids.push(el('div', { class: 'comment' }, [input, el('button', { class: 'btn white', text: 'Send', onclick: send })]));
    }
    if (problem) kids.push(el('p', { class: 'error', role: 'alert', text: problem }));
    if (f && f.crisis) kids.push(careCard());
    box.replaceChildren(...kids);
  }
  draw();
  return box;
}

// ---------- Practice: chat ----------
const TOPICS = [
  { id: 'checkin', label: 'Check in', starter: "Here's my check-in for today." },
  { id: 'project', label: 'Explain a project', starter: "I'd like to practice explaining a project." },
  { id: 'networking', label: 'Networking', starter: "Let's practice a networking conversation." },
  { id: 'general', label: 'Ask a tech question', starter: "I have a question about what I'm learning." },
];

function chatKids(kids) {
  const talk = el('div', { class: 'talk' });
  if (!me.coachChat.some((m) => !m.question && !m.practice)) talk.appendChild(el('div', { class: 'say', text: 'Hi! What would help today? Pick one below, or just type.' }));
  me.coachChat.forEach((m, i) => {
    if (m.question || m.practice || (me.coachChat[i - 1] && me.coachChat[i - 1].question)) return; // interview rounds have their own screen
    talk.appendChild(el('div', { class: 'say' + (m.role === 'learner' ? ' me' : '') }, m.role === 'learner' ? [m.text] : rich(m.text)));
    if (m.crisis) talk.appendChild(careCard());
    if (canRate(m)) talk.appendChild(rating(m, i));
  });
  if (chat.waiting) talk.appendChild(el('p', { class: 'wait', text: 'Writing back' }));
  kids.push(talk);
  const box = el('textarea', { rows: '2', placeholder: 'Message your practice coach', 'aria-label': 'Message your practice coach' });
  box.value = chat.draft;
  box.addEventListener('input', () => { chat.draft = box.value; });
  const send = () => sendChat(box.value);
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
  kids.push(el('div', { class: 'chips' }, TOPICS.map((t) => el('button', { class: 'chip', text: t.label, onclick: () => { chat.feature = t.id; sendChat(t.starter); } }))));
  kids.push(el('div', { class: 'compose' }, [box, el('button', { class: 'btn go', text: 'Send', onclick: send })]));
  kids.push(el('p', { class: 'error', role: 'alert', text: chat.error }));
  setTimeout(() => { $('work').scrollTop = $('work').scrollHeight; box.focus({ preventScroll: true }); }, 30);
}

async function sendChat(text) {
  text = text.trim();
  if (!text || chat.waiting) return;
  Object.assign(chat, { draft: '', waiting: true, error: '' });
  me.coachChat.push({ role: 'learner', text, feature: chat.feature });
  showPractice();
  setTimeout(checkCrew, 150);
  try {
    await api(base + '/chat', 'POST', { text, feature: chat.feature });
    await loadMe();
  } catch (e) {
    me.coachChat.pop();
    Object.assign(chat, { draft: text, error: 'That did not go through. Try again.' });
  }
  chat.waiting = false;
  if (step === 'practice') showPractice();
  checkCrew();
}

// ---------- Need a person ----------
function showPerson() {
  const messages = (me.coachMessages || []).slice().reverse();
  show([
    heading('Need a person?', `${COACH} is your career coach. You can reach out any time, for any reason.`),
    ...messages.map((m) => panel([
      el('div', { class: 'row' }, [el('div', { class: 'face sm', text: 'DO' }), el('b', { text: 'Message from ' + COACH }), el('span', { class: 'soft small push', text: ago(m.at) })]),
      el('p', { class: 'answer', text: m.text }),
    ])),
    panel([
      el('h2', { text: `Ask ${COACH} to reach out` }),
      el('p', { class: 'soft', text: `${COACH} gets a short summary, so you don't have to start over.` }),
      el('div', {}, [el('button', { class: 'btn go', onclick: () => openModal('need a person') }, [icon('hand-waving'), 'Talk to my coach'])]),
    ]),
    panel(me.meeting
      ? [el('h2', { text: 'Your next meeting' }), el('p', { text: me.meeting.slot + ' with ' + COACH })]
      : [el('h2', { text: 'Book a time' }), slotPicker(() => go('person'))]),
    el('p', { class: 'notice', text: 'In a crisis, call or text 988 any time, day or night. If you are in immediate danger, call 911.' }),
  ]);
}

let lastFocus = null;
function openModal(from) {
  lastFocus = document.activeElement;
  const err = el('p', { class: 'error', role: 'alert' });
  const yes = el('button', { class: 'btn go', text: 'Yes, let ' + COACH + ' know' });
  yes.addEventListener('click', () => press(yes, err, async () => {
    await api(base + '/coach-request', 'POST', { from });
    $('modal').replaceChildren(panel([
      el('h2', { id: 'modal-title', text: COACH + ' knows you want to talk' }),
      el('p', { text: 'Look for a message here, under Need a person.' }),
      el('div', {}, [el('button', { class: 'btn go', text: 'Done', onclick: closeModal })]),
    ]));
    checkCrew();
  }));
  $('modal').replaceChildren(panel([
    el('h2', { id: 'modal-title', text: 'Talk to ' + COACH + '?' }),
    el('p', { text: `We'll let ${COACH} know, with a short summary of your recent practice.` }),
    el('div', { class: 'row' }, [yes, el('button', { class: 'btn quiet', text: 'Not now', onclick: closeModal })]),
    err,
  ]));
  $('modal').classList.add('on');
  yes.focus();
}
function closeModal() { $('modal').classList.remove('on'); if (lastFocus) lastFocus.focus(); }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });
$('talk').prepend(icon('hand-waving'));
$('talk').addEventListener('click', () => openModal('top bar'));

// ---------- Start ----------
async function crewChanged(d) {
  const before = { plan: me.planStatus, messages: (me.coachMessages || []).length, meeting: me.meeting ? me.meeting.slot : null };
  if (d.planStatus === before.plan && d.messages === before.messages && d.meeting === before.meeting) return;
  if (chat.waiting || p.waiting) return; // the reply will reload everything
  await loadMe();
  if (step === 'person' || step === 'plan') go(step); else drawNav();
}

(async () => {
  try {
    await api('/api/demo/ready', 'POST');
    await loadMe();
  } catch (e) {
    return show([heading('Day One Crew is not running', 'Start the tool, then refresh this page.')]);
  }
  seenMessages = Number(sessionStorage.getItem('seen') || 0);
  if (seenMessages > (me.coachMessages || []).length) seenMessages = 0;
  const wanted = location.hash.slice(1);
  go(STEPS.some((s) => s.id === wanted) ? wanted : me.intake.profile ? 'practice' : 'intake');
  checkCrew = followCrew('/api/crew/learner/' + ID, false, crewChanged);
})();
