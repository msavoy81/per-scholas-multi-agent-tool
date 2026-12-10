// meet.js: "Meet the Day One Crew". A card for each agent and the career coach: what they
// do, what they have really done in this run, who they hand off to, and a link to see it. Used on the welcome screen and in the crew panel.
// Links depend on the page: home, learner or coach.

const CREW = {
  intake: {
    name: 'Intake', icon: 'clipboard-text',
    does: "Turns a learner's application and intake into one short profile. The learner confirms it or corrects it.",
    hands: 'The profile goes to Plan & prep and to the career coach, so the learner never starts over.',
    home: ['/learn.html#profile', 'See the profile'], learner: ['#profile', 'See my profile'], coach: ['#new', 'See new learners'],
  },
  plan: {
    name: 'Plan & prep', icon: 'calendar-check',
    does: 'Drafts a week-by-week plan, a one-page brief, and check-in messages.',
    hands: 'The career coach edits and approves the plan before the learner sees it.',
    home: ['/desk.html#plans', 'See the plans'], learner: ['#plan', 'See my plan'], coach: ['#plans', 'See the plans'],
  },
  person: {
    name: 'Career coach', icon: 'chalkboard-teacher', person: true,
    does: 'Meets with learners, approves their plans, and decides when to reach out.',
    hands: 'The agents bring the briefs, drafts, and warning signs. The coach makes every call.',
    home: ['/desk.html', "Open the coach's desk"], learner: ['#person', 'Reach my coach'], coach: ['#flags', 'See warning signs'],
  },
  practice: {
    name: 'AI coach', icon: 'chats-circle',
    does: 'Chats with learners any time and helps them get ready for interviews, one fix at a time.',
    hands: 'When a learner wants a person, the career coach gets a short summary. If crisis words come up, the learner sees 988 and the coach is alerted.',
    home: ['/learn.html#chat', 'Start chatting'], learner: ['#chat', 'Start chatting'], coach: ['#week', 'See learner feedback'],
  },
  watcher: {
    name: 'Watcher', icon: 'eye',
    does: 'Notices when a learner goes quiet or mentions something getting in the way.',
    hands: 'Each flag goes to the career coach with the reason behind it. The coach decides what happens next.',
    home: ['/desk.html#flags', 'See the flags'], learner: ['#person', 'Reach my coach'], coach: ['#flags', 'See the flags'],
  },
};

// What each one has done so far, counted from the coach's desk. Counts only, no names.
function soFar(desk) {
  const all = desk.learners;
  const count = (n, one, many) => n + ' ' + (n === 1 ? one : many);
  const drafts = all.filter((l) => l.plan && l.plan.status === 'Draft').length;
  const approved = all.filter((l) => l.plan && l.plan.status === 'Approved').length;
  const flagged = all.filter((l) => l.flags.some((f) => f.status === 'open')).length;
  const needs = all.filter((l) => l.flags.some((f) => f.status === 'open') || l.notes.some((n) => n.open)).length;
  const replies = all.reduce((n, l) => n + l.coachChat.filter((m) => m.role === 'agent').length, 0);
  const toCheck = all.filter((l) => l.week <= 1 && l.intake.profile && !l.intake.confirmed).length;
  return {
    intake: count(all.filter((l) => l.intake.profile).length, 'learner profile', 'learner profiles') + ' ready' + (toCheck ? `, ${toCheck} waiting for the learner to check` : '') + '.',
    plan: count(approved, 'plan', 'plans') + ' approved by the coach, ' + (drafts ? count(drafts, 'draft', 'drafts') + ' waiting for approval.' : 'no drafts waiting.'),
    person: needs || drafts ? [needs ? count(needs, 'learner', 'learners') : '', drafts ? count(drafts, 'plan', 'plans') : ''].filter(Boolean).join(' and ') + ' waiting for the coach.' : 'Nothing is waiting for the coach.',
    practice: count(replies, 'reply', 'replies') + ' to learners so far.',
    watcher: all.some((l) => l.watching) ? "Reviewing learners' weeks now." : flagged ? count(flagged, 'learner', 'learners') + ' flagged for the coach right now.' : 'Nobody is flagged right now.',
  };
}

const meetCard = el('dialog', { class: 'meet', 'aria-labelledby': 'meet-name' });
document.body.appendChild(meetCard);
meetCard.addEventListener('click', (e) => { if (e.target === meetCard) meetCard.close(); }); // a click outside the card

// line: the learner's own crew panel line. Learners never see counts about other people.
function meet(id, page, line) {
  const c = CREW[id];
  const link = c[page];
  const now = el('p', { class: 'now', text: line || 'Checking…' });
  if (!line) api('/api/coach/desk').then((d) => { now.textContent = soFar(d)[id]; }).catch(() => now.remove());
  meetCard.replaceChildren(el('div', { class: 'inside' }, [
    el('div', { class: 'row' }, [el('span', { class: 'face' }, [icon(c.icon)]), el('div', {}, [el('h2', { id: 'meet-name', text: c.name }), el('p', { class: 'soft', text: c.person ? 'A person' : 'AI agent' })])]),
    el('p', { text: c.does }),
    now,
    el('div', {}, [el('h3', { text: c.person ? 'Works with the crew' : 'How it hands off' }), el('p', { text: c.hands })]),
    el('div', { class: 'row' }, [
      el('a', { class: 'btn go', href: link[0], text: link[1], onclick: () => meetCard.close() }),
      el('button', { class: 'btn quiet', text: 'Close', onclick: () => meetCard.close() }),
    ]),
  ]));
  meetCard.showModal();
}
