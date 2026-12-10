// desk.js: the career coach path. New learners, Approve plans, Warning signs, This week.

const STEPS = [
  { id: 'new', name: 'New learners', icon: 'identification-card' },
  { id: 'plans', name: 'Approve plans', icon: 'check-square' },
  { id: 'flags', name: 'Warning signs', icon: 'flag' },
  { id: 'week', name: 'Week & feedback', icon: 'chart-bar' },
];
const SURE = { high: 'Very likely', medium: 'Possible', low: 'Unsure' };
const RANK = { high: 3, medium: 2, low: 1 };
const DECIDED = { reach_out: 'You reached out', watch: 'Keeping an eye on it', dismiss: 'Not a concern' };

let desk = null;
let step = 'new';
let openId = null; // the learner open on the Flags step
let justDid = '';
let checkCrew = () => {};

const first = (l) => l.label.split(' ')[0];
const day = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const where = (l) => l.track + ' · Week ' + l.week;
const openFlags = (l) => l.flags.filter((f) => f.status === 'open').sort((a, b) => RANK[b.confidence] - RANK[a.confidence]);
const openNotes = (l) => l.notes.filter((n) => n.open);
const crisis = (l) => openNotes(l).find((n) => n.type === 'crisis_words');
const asked = (l) => openNotes(l).filter((n) => n.type === 'coach_request').pop();
const needsYou = () => desk.learners.filter((l) => openFlags(l).length || openNotes(l).length)
  .sort((a, b) => score(b) - score(a));
const score = (l) => (crisis(l) ? 100 : 0) + (asked(l) ? 10 : 0) + (openFlags(l)[0] ? RANK[openFlags(l)[0].confidence] : 0);
const drafts = () => desk.learners.filter((l) => l.plan && l.plan.status === 'Draft');

async function load(open) { desk = await api('/api/coach/desk' + (open ? '?open=1' : '')); }

function go(id, learnerId) {
  step = id;
  openId = learnerId || null;
  history.replaceState(null, '', '#' + id + (openId ? '/' + openId : ''));
  draw();
  $('work').scrollTop = 0;
}

function draw() {
  drawSteps(STEPS, step, { plans: drafts().length, flags: needsYou().length }, (id) => { justDid = ''; go(id); }, { href: '/learn.html', text: 'Switch to learner' });
  ({ new: showNew, plans: showPlans, flags: showFlags, week: showWeek })[step]();
}

async function after(message, id) {
  await load();
  justDid = message;
  go(id || step);
  checkCrew();
}

const done = () => (justDid ? el('p', { class: 'sent', role: 'status' }, [icon('check-circle'), justDid]) : null);

function transcript(l) {
  if (!l.coachChat.length) return null;
  return el('details', {}, [
    el('summary', { text: `Read ${first(l)}'s chat with the AI coach` }),
    el('div', { class: 'talk' }, l.coachChat.map((m) => el('div', { class: 'say' + (m.role === 'learner' ? ' me' : '') }, m.role === 'learner' ? [(m.question ? m.question + '\n' : '') + m.text] : rich(m.text)))),
  ]);
}

// ---------- New learners: one-page brief ----------
function showNew() {
  const list = desk.learners.filter((l) => l.week <= 1);
  const others = desk.learners.filter((l) => l.week > 1);
  show([
    heading('New learners', 'Who they are and what they chose to share, before you meet.'), done(),
    ...(list.length ? list.map(brief) : [panel([el('p', { text: 'No new learners this week.' })])]),
    others.length ? el('h3', { text: 'Your other learners' }) : null,
    ...others.map((l) => el('details', { class: 'panel more' }, [el('summary', { text: l.label + ' · ' + where(l) }), brief(l)])),
  ]);
}

function brief(l) {
  const p = l.intake.profile;
  const head = el('div', { class: 'row' }, [
    el('div', {}, [el('h2', { style: 'font-size: 30px', text: l.label }), el('p', { class: 'soft', text: where(l) + (l.meeting ? ' · You meet ' + l.meeting.slot : '') })]),
    l.plan && l.plan.status === 'Draft' ? el('button', { class: 'btn go push', text: 'Review the plan', onclick: () => go('plans') }) : null,
    l.plan && l.plan.status === 'Approved' ? el('span', { class: 'tag high push' }, [icon('check-circle'), 'Plan approved']) : null,
  ]);
  if (!p) return panel([head, el('p', { text: `${first(l)} has been welcomed.` })]);
  const b = l.brief;
  if (!b && !l.intake.confirmed) return panel([head, el('p', { style: 'font-size: 20px', text: p.summary }), el('p', { class: 'soft', text: `${first(l)} hasn't checked their profile yet. Plan & prep writes the brief and plan as soon as they do.` })]);
  if (!b) return panel([head, el('p', { class: 'wait', text: 'Plan & prep is writing the brief' })]);
  return panel([
    head,
    el('p', { style: 'font-size: 20px', text: b.whoTheyAre }),
    p.correction ? el('div', { class: 'stack tight' }, [el('h3', { text: first(l) + ' corrected their profile' }), el('p', { class: 'quote', text: '“' + p.correction + '”' })]) : null,
    el('div', { class: 'stack tight' }, [
      el('h3', { text: 'Barriers they chose to share' }),
      p.barriers.length
        ? el('div', { class: 'row' }, p.barriers.map((x) => el('span', { class: 'tag medium', title: x.detail, text: x.type === 'other' && x.detail ? x.detail : x.type })))
        : el('p', { text: 'None shared' }),
    ]),
    b.worthAskingFirst && b.worthAskingFirst.length ? el('div', { class: 'stack tight' }, [el('h3', { text: 'Worth asking first' }), el('ul', { class: 'bullets' }, b.worthAskingFirst.map((t) => el('li', { text: t })))]) : null,
    el('div', { class: 'two' }, [
      el('div', { class: 'stack tight' }, [el('h3', { text: 'What they shared' }), el('ul', { class: 'bullets' }, b.whatTheyShared.map((t) => el('li', { text: t })))]),
      el('div', { class: 'stack tight' }, [el('h3', { text: 'Questions to open with' }), el('ol', { class: 'bullets' }, b.questions.map((t) => el('li', { text: t })))]),
    ]),
    transcript(l),
  ]);
}

// ---------- Approve plans ----------
function showPlans() {
  const waiting = drafts();
  const drafting = desk.learners.filter((l) => l.drafting && !l.plan);
  const approved = desk.learners.filter((l) => l.plan && l.plan.status === 'Approved').sort((a, b) => b.plan.approvedAt.localeCompare(a.plan.approvedAt));
  show([
    heading(waiting.length ? (waiting.length === 1 ? '1 plan to approve' : waiting.length + ' plans to approve') : 'No plans waiting', 'Plan & prep drafts. Learners see nothing until you approve it.'),
    done(),
    ...drafting.map((l) => panel([el('h2', { text: l.label }), el('p', { class: 'wait', text: 'Plan & prep is drafting this plan' })])),
    ...waiting.map(planEditor),
    approved.length ? panel([
      el('h3', { text: 'Approved' }),
      ...approved.map((l) => {
        const err = el('span', { class: 'error' });
        const reopen = el('button', { class: 'btn quiet push', text: 'Reopen to edit' });
        reopen.addEventListener('click', () => press(reopen, err, async () => { await api(`/api/coach/learners/${l.id}/plan/reopen`, 'POST'); await after(`${first(l)}'s plan is a draft again. They can't see it until you approve it.`); }));
        return el('div', {}, [
          el('div', { class: 'row' }, [icon('check-circle'), el('b', { text: l.label }), el('span', { class: 'soft', text: where(l) }), err, reopen]),
          el('details', {}, [el('summary', { text: 'Read the plan' }), el('ol', { class: 'weeks' }, l.plan.weeks.map((w) => el('li', {}, [el('b', { text: w.label }), el('span', { text: w.goal })])))]),
        ]);
      }),
    ]) : null,
  ]);
}

function planEditor(l) {
  const boxes = l.plan.weeks.map((w, i) => {
    const t = el('textarea', { rows: String(Math.max(2, Math.ceil(w.goal.length / 48))), id: l.id + '-w' + i });
    t.value = w.goal;
    return t;
  });
  const err = el('p', { class: 'error', role: 'alert' });
  const body = () => ({ weeks: boxes.map((b) => ({ goal: b.value })) });
  const approve = el('button', { class: 'btn go' }, [icon('check-circle'), 'Approve plan']);
  approve.addEventListener('click', () => press(approve, err, async () => {
    await api(`/api/coach/learners/${l.id}/plan/approve`, 'POST', body());
    await after(`Approved. ${first(l)} can see the plan now.`);
  }));
  const save = el('button', { class: 'btn', text: 'Save for later' });
  save.addEventListener('click', () => press(save, err, async () => {
    await api(`/api/coach/learners/${l.id}/plan/save`, 'POST', body());
    await after(`Saved. ${first(l)}'s plan is still a draft.`);
  }));
  return panel([
    el('div', { class: 'row' }, [el('div', {}, [el('h2', { text: l.label }), el('p', { class: 'soft', text: where(l) })]), el('span', { class: 'tag push', text: 'Draft from Plan & prep' })]),
    el('ol', { class: 'weeks' }, l.plan.weeks.map((w, i) => el('li', {}, [el('label', { for: l.id + '-w' + i, text: w.label }), boxes[i]]))),
    err,
    el('div', { class: 'row stay' }, [approve, save]),
  ]);
}

// ---------- Flags ----------
function showFlags() {
  const l = openId && desk.learners.find((x) => x.id === openId);
  if (l && (openFlags(l).length || openNotes(l).length)) return showFlag(l);
  openId = null;
  const list = needsYou();
  const watching = desk.learners.some((x) => x.watching);
  const decided = desk.learners.flatMap((x) => x.flags.filter((f) => f.status !== 'open').map((f) => ({ l: x, f })));
  show([
    heading('Potential warning signs', list.length === 0 ? 'No warning signs right now.' : (list.length === 1 ? '1 learner' : list.length + ' learners') + ' may need you, and why. You decide what happens next.'),
    done(),
    watching ? el('p', { class: 'wait', text: "Checking this week's activity" }) : null,
    ...list.map(flagRow),
    decided.length ? panel([
      el('h3', { text: 'What you decided' }),
      ...decided.map(({ l: x, f }) => el('div', { class: 'row' }, [el('b', { text: x.label }), el('span', { class: 'soft', style: 'flex: 1', text: f.summary }), el('span', { class: 'tag', text: DECIDED[f.decision] })])),
    ]) : null,
  ]);
}

function sureTag(l) {
  if (crisis(l)) return el('span', { class: 'tag alert push', text: 'Safety check needed' });
  if (asked(l)) return el('span', { class: 'tag high push', text: 'Asked for you' });
  const f = openFlags(l)[0];
  return el('span', { class: 'tag push ' + f.confidence, text: SURE[f.confidence] });
}

function signs(l) {
  const x = l.facts;
  const out = [];
  if (crisis(l)) out.push(['phone', crisis(l).text]);
  if (asked(l)) out.push(['hand-waving', `${first(l)} tapped "Talk to my coach" ${ago(asked(l).at)}`]);
  if (!openFlags(l).length) return out;
  if (x.missed.length) out.push(['calendar-x', `Missed ${x.missed.length} check-in${x.missed.length > 1 ? 's' : ''}: ${x.missed.map(day).join(', ')}`]);
  if (x.daysSincePractice >= 4) out.push(['chats-circle', `No practice in ${x.daysSincePractice} days` + (x.usualPerWeek ? ` (was about ${x.usualPerWeek} a week)` : '')]);
  if (!x.missed.length && !(x.daysSincePractice >= 4)) out.push(['eye', openFlags(l)[0].summary]);
  return out;
}

function flagRow(l) {
  return panel([
    el('div', { class: 'row' }, [el('h2', { text: l.label }), el('span', { class: 'soft', text: where(l) }), sureTag(l)]),
    el('div', { class: 'signs' }, signs(l).map(([i, t]) => el('div', {}, [icon(i), el('span', { text: t })]))),
    el('div', {}, [el('button', { class: 'btn go', text: 'Review', 'aria-label': 'Review ' + l.label, onclick: () => { justDid = ''; go('flags', l.id); } })]),
  ]);
}

// The learner's own words, if that is what the flag is based on.
const quoteOf = (l, f) => (l.coachChat.some((m) => m.role === 'learner' && m.text.includes(f.evidence)) ? f.evidence : '');
const noticed = (l, f, quote) => [
  el('p', { text: f.summary }),
  quote ? el('p', { class: 'quote', text: '“' + quote + '”' }) : null,
  el('p', { class: 'soft' }, [el('strong', { text: 'It could also be: ' }), f.otherExplanation]),
];

function showFlag(l) {
  const x = l.facts;
  const flags = openFlags(l);
  const note = asked(l);
  const alert = crisis(l);
  const barriers = l.intake.profile ? l.intake.profile.barriers.map((b) => b.detail && b.detail.length < 45 && !/^mentioned/i.test(b.detail) ? b.detail.toLowerCase() : b.type) : [];
  const err = el('p', { class: 'error', role: 'alert' });
  const fact = (big, small) => el('div', { class: 'fact' }, [el('b', { text: big }), el('span', { text: small })]);

  const kids = [
    el('div', { class: 'row' }, [
      el('div', { style: 'flex: 1; min-width: 300px' }, [el('h1', { text: l.label }), el('p', { class: 'soft', text: where(l) + (barriers.length ? ' · Shared at intake: ' + barriers.join(', ') : '') })]),
      sureTag(l),
    ]),
  ];
  if (alert) {
    const handled = el('button', { class: 'btn white', text: "I've checked on " + first(l) });
    handled.addEventListener('click', () => press(handled, err, async () => {
      for (const n of openNotes(l).filter((y) => y.type === 'crisis_words')) await api(`/api/coach/learners/${l.id}/notes/${n.i}/done`, 'POST');
      await after(`Safety check for ${first(l)} marked done.`);
    }));
    kids.push(panel([el('h2', { text: 'Reach out personally, today' }), el('p', { text: alert.text }), el('div', {}, [handled])], 'care'));
  }
  if (note) {
    kids.push(el('div', { class: 'stack tight' }, [
      el('h3', { text: 'What ' + first(l) + ' has been working on' }),
      note.summaryPending ? el('p', { class: 'wait', text: 'Writing a short summary' }) : el('p', { text: note.summary || 'No practice or chat yet.' }),
      note.quote ? el('p', { class: 'quote', text: '“' + note.quote + '”' }) : null,
    ]));
  }
  if (flags.length) {
    if (x.missed.length || x.daysSincePractice >= 4) {
      kids.push(el('div', { class: 'facts' }, [
        fact(String(x.missed.length), (x.missed.length === 1 ? 'check-in missed' : 'check-ins missed in a row') + (x.missed.length ? ' · ' + x.missed.map(day).join(', ') : '')),
        x.daysSincePractice === null ? null : fact(x.daysSincePractice + (x.daysSincePractice === 1 ? ' day' : ' days'), 'since last practice' + (x.usualPerWeek ? ` (was about ${x.usualPerWeek} a week)` : '')),
        x.lastMessageAt ? fact(day(x.lastMessageAt), 'last message') : null,
      ]));
    }
    kids.push(el('div', { class: 'stack tight' }, [
      el('div', { class: 'by' }, [icon('eye'), el('b', { text: 'Warning signs' })]),
      ...noticed(l, flags[0], flags.map((f) => quoteOf(l, f)).find((q) => q && !(note && note.quote === q))),
      flags.length > 1 ? el('details', {}, [el('summary', { text: flags.length === 2 ? '1 more thing it noticed' : flags.length - 1 + ' more things it noticed' }), ...flags.slice(1).flatMap((f) => noticed(l, f, quoteOf(l, f)))]) : null,
    ]));
  }

  const box = el('textarea', { rows: '4', 'aria-label': 'Message to ' + first(l), style: 'background: var(--mint); border-color: var(--mint-2); color: var(--deep); font-size: 19px' });
  const label = el('div', { class: 'by' }, [icon('calendar-check'), alert ? 'Your own words are best here, so there is no draft.' : 'Plan & prep is drafting a message…']);
  const send = el('button', { class: 'btn go' }, [icon('paper-plane-tilt'), 'Send']);
  send.addEventListener('click', () => press(send, err, async () => {
    await api(`/api/coach/learners/${l.id}/send`, 'POST', { text: box.value });
    await after(`Sent. ${first(l)} will see it in Day One Crew.`);
  }));
  if (!alert) {
    send.disabled = true;
    api(`/api/coach/learners/${l.id}/outreach-draft`, 'POST')
      .then((r) => { if (!box.value) box.value = r.text; label.replaceChildren(icon('calendar-check'), el('span', {}, [el('b', { text: 'Draft from Plan & prep. ' }), 'Edit before you send.'])); })
      .catch(() => { label.replaceChildren(icon('calendar-check'), 'No draft this time. Write your own.'); })
      .finally(() => { send.disabled = false; });
  }
  kids.push(el('div', { class: 'stack tight' }, [label, box]));

  const times = el('div', { class: 'chips' });
  const call = el('button', { class: 'btn', 'aria-expanded': 'false', onclick: () => {
    if (times.children.length) { times.replaceChildren(); call.setAttribute('aria-expanded', 'false'); return; }
    call.setAttribute('aria-expanded', 'true');
    times.replaceChildren(...desk.slots.map((s) => {
      const b = el('button', { class: 'btn', text: s });
      b.addEventListener('click', () => press(b, err, async () => { await api(`/api/coach/learners/${l.id}/call`, 'POST', { slot: s }); await after(`Call with ${first(l)} booked for ${s}.`); }));
      return b;
    }));
  } }, [icon('phone'), 'Book a call']);
  const decide = (decision, text, message) => {
    const b = el('button', { class: 'btn quiet', text });
    b.addEventListener('click', () => press(b, err, async () => { await api(`/api/coach/learners/${l.id}/decide`, 'POST', { decision }); await after(message); }));
    return b;
  };
  kids.push(times, err, transcript(l));
  kids.push(el('div', { class: 'row stay' }, [send, call].concat(flags.length && !alert && !note ? [decide('watch', 'Keep an eye on it', `OK, keeping an eye on ${first(l)}.`), decide('dismiss', 'Not a concern', `OK, ${first(l)} is not a concern.`)] : [])));
  show([el('button', { class: 'back', text: '← All flags', onclick: () => go('flags') }), panel(kids)]);
}

// ---------- This week ----------
function showWeek() {
  const all = desk.learners;
  const practiced = all.filter((l) => l.facts.practicedThisWeek > 0);
  const up = desk.feedback.filter((f) => f.rating === 'up').length;
  const err = el('p', { class: 'error', role: 'alert' });
  const hours = el('input', { type: 'number', min: '0', max: '80', step: '0.5', placeholder: '0', 'aria-label': 'Coach hours this week', style: 'width: 110px; font-size: 26px; font-weight: 700; padding: 6px 12px' });
  if (desk.hours !== null) hours.value = desk.hours;
  const save = el('button', { class: 'btn', text: 'Save' });
  save.addEventListener('click', () => press(save, err, async () => {
    if (hours.value === '') throw new Error('Enter your hours first.');
    await api('/api/coach/hours', 'POST', { hours: hours.value });
    await after('Hours saved.');
  }));
  show([
    heading('This week', 'Who is practicing, your time, and what learners think of the AI.'),
    done(),
    el('div', { class: 'two' }, [
      panel([
        el('h3', { text: 'Practiced in the last 7 days' }),
        el('p', { style: 'font-size: 40px; font-weight: 700; line-height: 1.1', text: `${practiced.length} of ${all.length}` }),
        ...all.map((l) => el('div', { class: 'row' }, [el('span', { text: l.label }), el('span', { class: 'push ' + (l.facts.practicedThisWeek ? '' : 'soft'), text: l.facts.practicedThisWeek ? l.facts.practicedThisWeek + (l.facts.practicedThisWeek === 1 ? ' time' : ' times') : 'Not yet' })])),
      ]),
      panel([
        el('h3', { text: 'Coach hours' }),
        el('div', { class: 'row' }, [hours, save]),
        el('p', { class: 'soft small', text: 'You log these, so you can see whether the crew saves you time.' }),
        err,
      ]),
    ]),
    panel([
      el('div', { class: 'row' }, [el('h3', { text: 'How is the AI coach doing?' }), desk.feedback.length ? el('span', { class: 'tag medium push' }, [icon('thumbs-up'), String(up), icon('thumbs-down'), String(desk.feedback.length - up)]) : null]),
      ...(desk.feedback.length ? desk.feedback.map((f) => el('div', { class: 'stack tight' }, [
        el('div', { class: 'row', style: 'flex-wrap: nowrap; align-items: flex-start' }, [icon('thumbs-' + f.rating), el('p', { text: f.comment ? '“' + f.comment + '”' : 'No comment' }), el('span', { class: 'soft small push', style: 'white-space: nowrap', text: f.label + ', ' + ago(f.at) })]),
        el('details', {}, [el('summary', { text: 'See the reply' }), el('div', { class: 'talk' }, [f.asked ? el('div', { class: 'say me', text: f.asked }) : null, el('div', { class: 'say' }, rich(f.reply))])]),
      ])) : [el('p', { class: 'soft', text: 'No ratings yet. Learners can rate every AI reply.' })]),
    ]),
  ]);
}

// ---------- Start ----------
// Something changed while the page is open: reload, but never wipe what the coach is typing.
async function crewChanged() {
  await load();
  const typing = $('work').contains(document.activeElement) && /TEXTAREA|INPUT/.test(document.activeElement.tagName);
  const reading = step === 'flags' && openId && !desk.learners.some((l) => l.id === openId && l.notes.some((n) => n.summaryPending)) && !$('work').querySelector('.wait');
  const editing = step === 'plans' && $('work').querySelector('textarea');
  if (typing || reading || editing) {
    drawSteps(STEPS, step, { plans: drafts().length, flags: needsYou().length }, (id) => { justDid = ''; go(id); }, { href: '/learn.html', text: 'Switch to learner' });
    return;
  }
  const top = $('work').scrollTop;
  draw();
  $('work').scrollTop = top;
}

(async () => {
  $('who').textContent = 'Career coach';
  try {
    await api('/api/demo/ready', 'POST');
    await load(true);
  } catch (e) {
    return show([heading('Day One Crew is not running', 'Start the tool, then refresh this page.')]);
  }
  const fromLink = () => {
    const [wanted, id] = location.hash.slice(1).split('/');
    go(STEPS.some((s) => s.id === wanted) ? wanted : 'new', id);
  };
  fromLink();
  addEventListener('hashchange', fromLink); // links in the crew cards
  checkCrew = followCrew('/api/crew/coach', true, crewChanged);
})();
