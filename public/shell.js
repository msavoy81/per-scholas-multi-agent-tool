// shell.js: what the learner and coach screens share: the step list, the crew panel, and small pieces.

const AGENTS = ['intake', 'plan', 'practice']; // names and icons are in meet.js

const $ = (id) => document.getElementById(id);

// Steps on the left. counts: { flags: 3 } puts a number next to a step.
function drawSteps(steps, current, counts, go, swap) {
  $('steps').replaceChildren(
    ...steps.map((s) => el('button', { class: s.id === current ? 'on' : '', 'aria-current': s.id === current ? 'step' : 'false', onclick: () => go(s.id) }, [
      icon(s.icon), s.name, counts[s.id] ? el('span', { class: 'count', text: String(counts[s.id]) }) : null,
    ])),
    el('a', { class: 'swap', href: swap.href }, [swap.text, icon('arrow-right')]),
  );
}

// Crew panel on the right. d comes from /api/crew/..., which reads what the tool really did.
function drawCrew(d, you) {
  const on = d.busy.length ? d.busy : [d.active];
  const page = you ? 'coach' : 'learner';
  $('crew').replaceChildren(
    el('h3', { text: 'Your crew' }),
    el('button', { class: 'lead', 'aria-haspopup': 'dialog', onclick: () => meet('person', page, you ? '' : d.coach.line) }, [
      el('div', { class: 'row', style: 'flex-wrap: nowrap' }, [
        el('div', { class: 'face' }, [icon('chalkboard-teacher')]),
        el('div', {}, [el('b', { text: you ? 'You' : 'Your career coach' }), el('span', { text: you ? 'Career coach' : 'A person, not an AI' })]),
      ]),
      el('p', { text: d.coach.line }),
    ]),
    el('div', {}, AGENTS.map((id) => el('button', { class: 'agent' + (on.includes(id) ? ' on' : '') + (d.busy.includes(id) ? ' busy' : ''), 'aria-haspopup': 'dialog', onclick: () => meet(id, page, you ? '' : d.lines[id]) }, [
      icon(CREW[id].icon), el('div', {}, [el('b', { text: CREW[id].name }), el('p', { text: d.lines[id] })]),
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
// Shows the AI's **bold** and *italic* as real formatting instead of raw stars.
// Text is set with textContent, never as HTML, so a reply can't inject markup.
function rich(text) {
  return String(text)
    .split(/(\*\*[^*\n]+?\*\*|\*(?!\s)[^*\n]+?(?<!\s)\*)/g)
    .filter((p) => p !== '')
    .map((part) => {
      if (/^\*\*[^*\n]+\*\*$/.test(part)) return el('strong', { text: part.slice(2, -2) });
      if (/^\*[^*\n]+\*$/.test(part)) return el('em', { text: part.slice(1, -1) });
      return part;
    });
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
