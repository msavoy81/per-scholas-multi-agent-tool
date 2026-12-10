// learn.js: the learner path. My profile, My plan, AI coach, Need a person.

const ID = 'J1';
const STEPS = [
  { id: 'profile', name: 'My profile', icon: 'clipboard-text' },
  { id: 'plan', name: 'My plan', icon: 'calendar-check' },
  { id: 'practice', name: 'AI coach', icon: 'chats-circle' },
  { id: 'person', name: 'Need a person', icon: 'hand-waving' },
];
const QUESTIONS = ['Tell me about yourself', 'A time you solved a problem under pressure', 'Why are you switching into tech?', 'Explain a tech issue simply'];
const CRISIS_TEXT = 'You can call or text 988 (the Suicide & Crisis Lifeline in the US) any time, day or night. If you are in immediate danger, call 911. Your career coach has been notified and will reach out.';

let me = null;
let step = null;
let seenMessages = 0;
let checkCrew = () => {};

const base = '/api/learners/' + ID;
const loadMe = async () => { me = await api(base + '/me'); };

function go(id) {
  step = id;
  history.replaceState(null, '', '#' + id);
  if (id === 'person') { seenMessages = (me.coachMessages || []).length; sessionStorage.setItem('seen', seenMessages); }
  drawNav();
  ({ profile: () => showProfile(), plan: showPlan, practice: showPractice, person: showPerson })[id]();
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

// ---------- My profile ----------
// Intake is already done. The learner sees what the crew knows about them and where it came from, then confirms or corrects it.
function aboutMe() {
  const v = me.about;
  const when = new Date(v.date + 'T12:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
  const said = (t) => (t ? '“' + t + '”' : '');
  const rows = [['Track', v.track], ['Background', v.background], ['Why now', v.why], ['Schedule', v.schedule], ['Worries', said(v.worries)], ['Support', said(v.support)], ['You corrected', said(me.intake.profile.correction)]];
  return [
    el('div', {}, [el('h2', { text: me.label }), el('p', { class: 'soft', text: 'From your application and intake, ' + when })]),
    el('dl', { class: 'known' }, rows.filter((r) => r[1]).flatMap(([k, t]) => [el('dt', { text: k }), el('dd', { text: t })])),
  ];
}

function showProfile(crisis) {
  if (me.intake.confirmedAt) {
    return show([
      heading('Your profile is set', "Your coach reads it before you meet, so you don't start from scratch."),
      me.meeting ? null : panel([el('h2', { text: 'Next, pick a time to meet your coach' }), slotPicker(() => go('plan'))]),
      panel(aboutMe()),
      el('div', { class: 'row' }, [el('button', { class: 'btn go', text: 'Chat with your AI coach', onclick: () => go('practice') }), el('button', { class: 'btn text', text: 'See my plan', onclick: () => go('plan') })]),
    ]);
  }
  const err = el('p', { class: 'error', role: 'alert' });
  const save = async (correction) => {
    setTimeout(checkCrew, 150);
    const r = await api(base + '/profile', 'POST', { correction });
    await loadMe();
    checkCrew();
    if (step === 'profile') { showProfile(r.crisis); $('work').scrollTop = 0; }
  };
  const right = el('button', { class: 'btn go' }, [icon('check-circle'), 'Looks right']);
  right.addEventListener('click', () => press(right, err, () => save('')));
  const box = el('textarea', { rows: '2', placeholder: 'What should we change or add?', 'aria-label': 'What should we change or add?' });
  const send = el('button', { class: 'btn go', text: 'Send' });
  const wait = el('p', { class: 'wait', text: 'Updating your profile', hidden: '' });
  send.addEventListener('click', () => {
    if (!box.value.trim()) return;
    wait.hidden = false;
    right.disabled = true;
    press(send, err, () => save(box.value.trim())).then(() => { wait.hidden = true; right.disabled = false; });
  });
  const fix = el('div', { class: 'compose', hidden: '' }, [box, send]);
  const wrong = el('button', { class: 'btn', text: 'Something is off', 'aria-expanded': 'false', onclick: () => { fix.hidden = false; wrong.setAttribute('aria-expanded', 'true'); box.focus(); } });
  show([
    heading("Congratulations, you're in!", 'Here is what you told us so far. Does it look right?'),
    crisis ? careCard() : null,
    panel([...aboutMe(), el('div', { class: 'row' }, [right, wrong, el('button', { class: 'btn text push', text: 'Skip to AI coach', onclick: () => go('practice') })]), fix, wait, err]),
    el('p', { class: 'notice', text: 'Your career coach and your AI coach both use this profile, so you never have to start over.' }),
  ]);
}

function slotPicker(then) {
  const box = el('div', { class: 'chips' });
  const err = el('p', { class: 'error', role: 'alert' });
  api(base + '/slots').then(({ slots }) => slots.forEach((s) => {
    const b = el('button', { class: 'btn', text: s });
    b.addEventListener('click', () => press(b, err, async () => {
      await api(base + '/book', 'POST', { slot: s });
      await loadMe();
      then();
    }));
    box.appendChild(b);
  })).catch(() => { err.textContent = 'Could not load times. Try again in a moment.'; });
  return el('div', {}, [box, err]);
}

// ---------- My plan ----------
function showPlan() {
  if (me.plan) {
    return show([
      el('div', { class: 'row' }, [heading('My plan'), el('span', { class: 'tag high push' }, [icon('check-circle'), 'Approved by your coach'])]),
      panel([el('ol', { class: 'weeks' }, me.plan.weeks.map((w) => el('li', {}, [el('b', { text: w.label }), el('span', { text: w.goal })])))]),
      el('div', {}, [el('button', { class: 'btn go', text: 'Chat with your AI coach', onclick: () => go('practice') })]),
    ]);
  }
  const done = !!me.intake.confirmedAt;
  show([
    heading('My plan'),
    panel([
      el('h2', { text: done ? 'Your coach is reviewing your plan' : 'First, check your profile' }),
      el('p', { text: done
        ? `Plan & prep drafts it from your profile. You'll see it here as soon as your coach approves it.`
        : 'Plan & prep drafts a plan from it, and your coach approves the plan before you see it.' }),
      el('div', {}, [el('button', { class: 'btn go', text: done ? 'Chat with your AI coach' : 'Check my profile', onclick: () => go(done ? 'practice' : 'profile') })]),
    ]),
  ]);
}

// ---------- Practice ----------
// p is the round on screen. It stays put when the learner visits another step.
const p = { mode: 'chat', question: null, own: false, draft: '', attempt: 1, answer: null, reply: null, index: null, waiting: false, error: '' };
const chat = { draft: '', feature: 'general', waiting: false, error: '' };

function newQuestion(question, own) {
  Object.assign(p, { question, own: !!own, draft: '', attempt: 1, answer: null, reply: null, index: null, error: '', lastFix: '' });
  showPractice();
}

function showPractice() {
  const mode = (id, label) => el('button', { class: p.mode === id ? 'on' : '', 'aria-pressed': String(p.mode === id), text: label, onclick: () => { p.mode = id; showPractice(); } });
  const kids = [
    el('div', { class: 'row title' }, [
      heading('AI coach', p.mode === 'interview' ? 'Pick an interview question, answer it, get one thing to fix.' : 'Ask anything, check in, or get ready for an interview.'),
      el('div', { class: 'seg push' }, [mode('chat', 'Chat'), mode('interview', 'Interview')]),
    ]),
  ];
  (p.mode === 'interview' ? interviewKids : chatKids)(kids);
  kids.push(el('p', { class: 'notice', text: `Your AI coach is not a person. Your career coach may review what you write here.` }));
  show(kids);
}

function interviewKids(kids) {
  const chip = (label, on, pick) => {
    const b = el('button', { class: 'chip' + (on ? ' on' : ''), 'aria-pressed': String(on), text: label, onclick: pick });
    b.disabled = p.waiting;
    return b;
  };
  const questions = me.checkIn ? QUESTIONS.concat(me.checkIn.question) : QUESTIONS;
  kids.push(el('div', { class: 'chips' }, questions.map((q) => chip(q, !p.own && p.question === q, () => newQuestion(q))).concat(chip('My own question', p.own, () => newQuestion('', true)))));

  if (p.question === null) {
    kids.push(panel([el('h2', { text: 'Which one makes you most nervous?' }), el('p', { class: 'soft', text: 'Start there. Nobody sees your first try but you, your AI coach, and your career coach.' })]));
    return;
  }
  if (p.answer !== null) {
    kids.push(panel([
      el('h3', { text: (p.own ? p.question + ' · ' : '') + 'Your answer · try ' + p.attempt }),
      el('p', { class: 'answer', text: p.answer }),
    ]));
    if (p.waiting) { kids.push(el('p', { class: 'wait', text: 'Your AI coach is reading it' })); return; }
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
  const ready = !!(f && f.ready);
  const structured = f && (f.fix || ready);
  const again = () => { Object.assign(p, { lastFix: structured ? f.fix : '', draft: p.answer, answer: null, reply: null, attempt: p.attempt + 1 }); showPractice(); };
  const next = () => newQuestion(null);
  return panel([
    el('div', { class: 'by' }, [icon('chats-circle'), el('b', { text: 'AI coach' })]),
    structured ? el('p', { text: f.worked }) : el('p', { class: 'answer' }, rich(m.text)),
    ready ? el('div', {}, [el('h3', { text: 'Ready' }), el('p', { class: 'fix', text: "This one's ready. Say it out loud a couple of times, then try another question." })])
      : structured ? el('div', {}, [el('h3', { text: 'One fix' }), el('p', { class: 'fix', text: f.fix })]) : null,
    el('div', { class: 'row' }, ready ? [
      el('button', { class: 'btn go', text: 'Next question', onclick: next }),
      el('button', { class: 'btn text', onclick: again }, [icon('arrow-counter-clockwise'), 'Polish it more']),
      canRate(m) ? rating(m, p.index) : null,
    ] : [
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
      f && !open ? el('span', { text: 'Thank you for sharing! We use this to improve.' }) : null,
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

// The coach's check in (60 day demo): stays at the top of the chat until the learner writes again.
function checkInCard() {
  const c = me.checkIn;
  if (!c || me.coachChat.some((m) => m.role === 'learner' && Date.parse(m.at) > Date.parse(c.at))) return null;
  const networking = () => { chat.feature = 'networking'; sendChat(TOPICS.find((t) => t.id === 'networking').starter); };
  const harder = () => { p.mode = 'interview'; newQuestion(c.question); };
  return panel([
    el('div', { class: 'row' }, [el('div', { class: 'face sm' }, [icon('chalkboard-teacher')]), el('b', { text: c.title }), el('span', { class: 'soft small push', text: 'From your career coach' })]),
    el('p', { text: c.text }),
    el('div', { class: 'row' }, [
      el('button', { class: 'btn go', onclick: networking }, [icon('chats-circle'), 'Practice networking']),
      el('button', { class: 'btn', text: 'Try a harder interview question', onclick: harder }),
    ]),
  ], 'mint');
}

function chatKids(kids) {
  const card = checkInCard();
  if (card) kids.push(card);
  const talk = el('div', { class: 'talk' });
  if (!me.coachChat.some((m) => !m.question && !m.practice)) talk.appendChild(el('div', { class: 'say', text: "Hi, I'm your AI coach. What would help today? Pick one below, or just type." }));
  me.coachChat.forEach((m, i) => {
    if (m.question || m.practice || (me.coachChat[i - 1] && me.coachChat[i - 1].question)) return; // interview rounds have their own screen
    talk.appendChild(el('div', { class: 'say' + (m.role === 'learner' ? ' me' : '') }, m.role === 'learner' ? [m.text] : rich(m.text)));
    if (m.crisis) talk.appendChild(careCard());
    if (canRate(m)) talk.appendChild(rating(m, i));
  });
  if (chat.waiting) talk.appendChild(el('p', { class: 'wait', text: 'Writing back' }));
  kids.push(talk);
  const box = el('textarea', { rows: '2', placeholder: 'Message your AI coach', 'aria-label': 'Message your AI coach' });
  box.value = chat.draft;
  box.addEventListener('input', () => { chat.draft = box.value; });
  const send = () => sendChat(box.value);
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
  kids.push(el('div', { class: 'chips' }, TOPICS.map((t) => el('button', { class: 'chip', text: t.label, onclick: () => { chat.feature = t.id; sendChat(t.starter); } }))));
  kids.push(el('div', { class: 'compose' }, [box, el('button', { class: 'btn go', text: 'Send', onclick: send })]));
  kids.push(el('p', { class: 'error', role: 'alert', text: chat.error }));
  setTimeout(() => { $('work').scrollTop = card ? 0 : $('work').scrollHeight; if (!card) box.focus({ preventScroll: true }); }, 30); // a check in stays in view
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
    heading('Need a person?', 'Your career coach is a person. You can reach out any time, for any reason.'),
    ...messages.map((m) => panel([
      el('div', { class: 'row' }, [el('div', { class: 'face sm' }, [icon('chalkboard-teacher')]), el('b', { text: 'Message from your career coach' }), el('span', { class: 'soft small push', text: ago(m.at) })]),
      el('p', { class: 'answer', text: m.text }),
    ])),
    panel([
      el('h2', { text: 'Ask your coach to reach out' }),
      el('p', { class: 'soft', text: "They get a short summary, so you don't have to start over." }),
      el('div', {}, [el('button', { class: 'btn go', onclick: () => openModal('need a person') }, [icon('hand-waving'), 'Talk to my coach'])]),
    ]),
    panel(me.meeting
      ? [el('h2', { text: 'Your next meeting' }), el('p', { text: me.meeting.slot + ' with your career coach' })]
      : [el('h2', { text: 'Book a time' }), slotPicker(() => go('person'))]),
    el('p', { class: 'notice', text: 'In a crisis, call or text 988 any time, day or night. If you are in immediate danger, call 911.' }),
  ]);
}

let lastFocus = null;
function openModal(from) {
  lastFocus = document.activeElement;
  const err = el('p', { class: 'error', role: 'alert' });
  const yes = el('button', { class: 'btn go', text: 'Yes, let them know' });
  yes.addEventListener('click', () => press(yes, err, async () => {
    await api(base + '/coach-request', 'POST', { from });
    $('modal').replaceChildren(panel([
      el('h2', { id: 'modal-title', text: 'Your coach knows you want to talk' }),
      el('p', { text: 'Look for a message here, under Need a person.' }),
      el('div', {}, [el('button', { class: 'btn go', text: 'Done', onclick: closeModal })]),
    ]));
    checkCrew();
  }));
  $('modal').replaceChildren(panel([
    el('h2', { id: 'modal-title', text: 'Talk to your career coach?' }),
    el('p', { text: `We'll let them know, with a short summary of your recent practice.` }),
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
  const fromLink = () => {
    let wanted = location.hash.slice(1);
    if (wanted === 'chat') { p.mode = 'chat'; wanted = 'practice'; } // straight to the AI coach
    const unread = (me.coachMessages || []).length > seenMessages; // a new message from the coach comes first
    go(STEPS.some((s) => s.id === wanted) ? wanted : unread ? 'person' : me.intake.confirmedAt ? 'practice' : 'profile');
  };
  fromLink();
  addEventListener('hashchange', fromLink); // links in the crew cards
  checkCrew = followCrew('/api/crew/learner/' + ID, false, crewChanged);
})();
