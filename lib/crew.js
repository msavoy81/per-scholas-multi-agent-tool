// crew.js: what the "Your crew" panel says. Every line comes from something the
// tool really did: the usage log for this session, the learner's saved state, and
// the list of agents working right now. Nothing here is made up or animated.

// The career coach has no name in the demo. `sign` is how a drafted message introduces them.
const COACH = { sign: 'your career coach' };

// Which crew member did each logged event, and how the coach reads it.
// {n} is the learner's first name.
const EVENTS = {
  intake_started: ['intake', '{n} started intake'],
  intake_answered: ['intake', 'Talking with {n}'],
  intake_completed: ['intake', "{n}'s intake is done"],
  profile_confirmed: ['intake', '{n} confirmed their profile'],
  profile_corrected: ['intake', "Updated {n}'s profile with their correction"],
  plan_drafted: ['plan', "Drafted {n}'s plan and brief for you"],
  outreach_drafted: ['plan', 'Drafted a message to {n} for you to edit'],
  coach_feature_used: ['practice', 'Talked with {n}'],
  practice_feedback: ['practice', 'Gave {n} one fix on an answer'],
  handoff_summary: ['practice', 'Told you {n} wants to talk'],
  crisis_shown: ['practice', 'Showed {n} 988 and alerted you'],
  flag_created: ['watcher', 'Flagged {n} and sent it to you'],
};

const BUSY = {
  intake: { coach: "Updating {n}'s profile…", learner: 'Updating your profile…' },
  plan: { coach: 'Writing a draft for {n}…', learner: 'Drafting your plan for your coach…' },
  practice: { coach: 'Replying to {n}…', learner: 'Reading what you wrote…' },
  watcher: { coach: "Reviewing {n}'s week…", learner: '' },
};

// Agents working right now. The server wraps each AI call in during().
const working = new Map();
let nextJob = 1;
async function during(agent, learnerId, fn) {
  const id = nextJob++;
  working.set(id, { agent, learnerId });
  try { return await fn(); } finally { working.delete(id); }
}
function busyWith(learnerId) {
  return [...working.values()].filter((w) => !learnerId || w.learnerId === learnerId);
}

const firstName = (l) => (l ? l.label.split(' ')[0] : 'a learner');
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many || one + 's');

function waitingFor(l) {
  return {
    plans: l.plan && l.plan.status === 'Draft' ? 1 : 0,
    people: (l.flags || []).some((f) => f.status === 'open') || l.notes.some((n) => n.open) ? 1 : 0,
  };
}

// The coach's panel: the latest thing each agent did, across all learners.
function coachPanel(learners, events) {
  const byId = Object.fromEntries(learners.map((l) => [l.id, l]));
  const lines = { intake: 'Ready for new learners', plan: 'Ready to draft', practice: 'Ready to chat with learners', watcher: 'Nothing to flag' };
  let active = null;
  events.forEach((e) => {
    const known = EVENTS[e.type];
    if (!known || !byId[e.learnerId]) return;
    const [agent, text] = known;
    lines[agent] = text.replace('{n}', firstName(byId[e.learnerId]));
    active = agent;
  });
  const flagged = learners.filter((l) => (l.flags || []).some((f) => f.status === 'open'));
  if (flagged.length > 1) lines.watcher = `Flagged ${flagged.length} learners and sent them to you`;
  const busy = busyWith();
  busy.forEach((w) => { if (byId[w.learnerId]) lines[w.agent] = BUSY[w.agent].coach.replace('{n}', firstName(byId[w.learnerId])); });

  const plans = learners.reduce((n, l) => n + waitingFor(l).plans, 0);
  const people = learners.reduce((n, l) => n + waitingFor(l).people, 0);
  const waiting = [people ? plural(people, 'learner') : null, plans ? plural(plans, 'plan') : null].filter(Boolean).join(' and ');
  return {
    coach: { line: waiting ? waiting + ' waiting for you' : 'Nothing is waiting for you' },
    lines, active, busy: [...new Set(busy.map((w) => w.agent))], plans, people,
  };
}

// The learner's panel. It never mentions flags or what the watcher noticed.
function learnerPanel(l, events) {
  const approved = l.plan && l.plan.status === 'Approved';
  const answers = l.coachChat.filter((m) => m.role === 'learner').length;
  const lines = {
    intake: !l.intake.confirmedAt ? 'Your profile is ready for you to check' : l.intake.profile.correction ? 'Updated your profile and shared it with your coach' : 'Shared your profile with your coach',
    plan: approved ? 'Your coach approved your plan' : l.plan ? 'Drafted your plan. Your coach is reviewing it.' : 'Drafts your plan once you check your profile',
    practice: answers ? 'Replied to you. Ready for another.' : 'Ready to chat any time',
    watcher: 'Lets your coach know if you go quiet',
  };
  const mine = events.filter((e) => e.learnerId === l.id && EVENTS[e.type] && EVENTS[e.type][0] !== 'watcher' && e.type !== 'outreach_drafted');
  const busy = busyWith(l.id).filter((w) => w.agent !== 'watcher' && !(w.agent === 'plan' && l.plan));
  busy.forEach((w) => { lines[w.agent] = BUSY[w.agent].learner; });

  const messages = l.coachMessages || [];
  const last = messages[messages.length - 1];
  const asked = l.notes.some((n) => n.open && (n.type === 'coach_request' || n.type === 'crisis_words'));
  let line = 'Reads your profile before you meet and approves your plan.';
  if (approved) line = 'Approved your plan. Here whenever you need a person.';
  if (l.meeting) line = 'You meet ' + l.meeting.slot + '.';
  if (l.checkIn) line = `Sent your ${l.checkIn.day} day check in.`;
  if (last) line = 'Sent you a message.';
  if (asked) line = 'Knows you want to talk and will reach out.';
  return {
    coach: { line },
    lines, active: mine.length ? EVENTS[mine[mine.length - 1].type][0] : null, busy: [...new Set(busy.map((w) => w.agent))],
    planStatus: l.plan ? l.plan.status : 'none', messages: messages.length, meeting: l.meeting ? l.meeting.slot : null,
  };
}

module.exports = { COACH, during, busyWith, firstName, coachPanel, learnerPanel };
