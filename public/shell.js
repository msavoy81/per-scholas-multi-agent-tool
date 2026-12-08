// shell.js: what the learner and coach screens share: the step list, the crew panel, and small pieces.

const AGENTS = [
  { id: 'intake', name: 'Intake', icon: 'clipboard-text' },
  { id: 'plan', name: 'Plan & prep', icon: 'calendar-check' },
  { id: 'practice', name: 'Practice coach', icon: 'chats-circle' },
  { id: 'watcher', name: 'Watcher', icon: 'eye' },
];

const $ = (id) => document.getElementById(id);

// Steps on the left. counts: { flags: 3 } puts a number next to a step.
function drawSteps(steps, current, counts, go, swap) {
  $('steps').replaceChildren(
    ...steps.map((s) => el('button', { class: s.id === current ? 'on' : '', 'aria-current': s.id === current ? 'step' : 'false', onclick: () => go(s.id) }, [
      icon(s.icon), s.name, counts[s.id] ? el('span', { class: 'count', text: String(counts[s.id]) }) : null,
    ])),
    el('a', { class: 'swap', href: swap.href, text: swap.text }),
  );
}

// Crew panel on the right. d comes from /api/crew/..., which reads what the tool really did.
function drawCrew(d, you) {
  const on = d.busy.length ? d.busy : [d.active];
  $('crew').replaceChildren(
    el('h3', { text: 'Your crew' }),
    el('div', { class: 'lead' }, [
      el('div', { class: 'row', style: 'flex-wrap: nowrap' }, [
        el('div', { class: 'face', text: d.coach.initials }),
        el('div', {}, [el('b', { text: you ? 'You, ' + d.coach.first : d.coach.name }), el('span', { text: you ? 'You make the calls' : 'Your career coach' })]),
      ]),
      el('p', { text: d.coach.line }),
    ]),
    el('div', {}, AGENTS.map((a) => el('div', { class: 'agent' + (on.includes(a.id) ? ' on' : '') + (d.busy.includes(a.id) ? ' busy' : '') }, [
      icon(a.icon), el('div', {}, [el('b', { text: a.name }), el('p', { text: d.lines[a.id] })]),
    ]))),
    el('p', { class: 'promise', text: 'The agents do the legwork. A person makes every call.' }),
  );
}

// Checks the crew every two seconds. Redraws only when something changed.
function followCrew(url, you, onChange) {
  let last = '';
  let running = false;
  async function tick() {
    if (running) return;
    running = true;
    try {
      const d = await api(url);
      const now = JSON.stringify(d);
      if (now !== last) {
        const first = !last;
        last = now;
        drawCrew(d, you);
        if (onChange && !first) onChange(d);
      }
    } catch (e) { /* server restarting: keep the last panel and try again */ }
    running = false;
  }
  tick();
  setInterval(tick, 2000);
  return tick;
}

// AI replies sometimes use **bold**. Shows it as bold, never as HTML.
function rich(text) {
  return String(text).split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? el('strong', { text: part }) : part)).filter((p) => p !== '');
}

function panel(children, cls) {
  return el('section', { class: 'panel' + (cls ? ' ' + cls : '') }, children);
}

function heading(title, sub) {
  return el('div', {}, [el('h1', { text: title }), sub ? el('p', { class: 'soft', style: 'font-size: 20px; margin-top: 6px', text: sub }) : null]);
}

function show(children) {
  $('work').replaceChildren(el('div', { class: 'stack' }, children));
}

// Runs an action from a button: turns it off meanwhile, and shows a problem in plain words.
async function press(button, errorLine, action) {
  button.disabled = true;
  errorLine.textContent = '';
  try { await action(); } catch (e) { errorLine.textContent = e.message === 'Failed to fetch' ? 'Lost the connection. Try again.' : e.message; }
  button.disabled = false;
}
