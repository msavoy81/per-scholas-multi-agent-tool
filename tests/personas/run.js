// run.js: synthetic persona runner. Each persona (Claude playing a persona card)
// uses the running tool's learner chat, then writes a report in the shape of the
// Week 12 lab's Prompt 3. Everything it writes is SYNTHETIC: never count it as testers.
//
// Usage (the tool must already be running, live or mock):
//   npm run personas -- --run 1 --reset-ok
//   npm run personas -- --run 2 --reset-ok --personas 1,4 --base http://localhost:3000
//
// Inputs live in tests/personas/private/ (ignored by git, because they hold interview evidence):
//   cards.json    the four persona cards (see cards.example.json for the shape)
//   task.txt      the tester card, the same for every run
//   changes.txt   one line per change since the last version (optional)
// Output: tests/personas/results/run-<n>-<timestamp>/ (also ignored by git)

const fs = require('fs');
const path = require('path');
const Anthropic = require('@anthropic-ai/sdk');

const DIR = __dirname;
const arg = (name, def) => { const i = process.argv.indexOf('--' + name); return i > -1 ? process.argv[i + 1] : def; };
const RUN = arg('run', '1');
const BASE = arg('base', 'http://localhost:3000').replace(/\/$/, '');
const MAX_TURNS = Number(arg('turns', '6'));
const MODEL = arg('model', 'claude-sonnet-5-5');
const ONLY = arg('personas', null);

const FEATURES = {
  'check-in': ['checkin', "Here's my check-in for today."],
  'explain a project': ['project', "I'd like to practice explaining a project."],
  'mock interview': ['interview', 'Ask me an interview question.'],
  'networking practice': ['networking', "Let's practice a networking conversation."],
  'ask a tech question': ['general', "I have a question about what I'm learning."],
};

function readPrivate(name, required) {
  const p = path.join(DIR, 'private', name);
  if (!fs.existsSync(p)) { if (required) throw new Error('Missing tests/personas/private/' + name + '. See tests/personas/README.md.'); return ''; }
  return fs.readFileSync(p, 'utf8').trim();
}

async function api(method, url, body) {
  const r = await fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${method} ${url} failed: ${data.error || r.status}`);
  return data;
}

async function ask(client, system, messages, maxTokens) {
  const res = await client.messages.create({ model: MODEL, max_tokens: maxTokens, system, messages });
  return res.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
}

function personaSystem(p, task, profile) {
  return [
    'You are playing a synthetic tester for a student design project. Stay in character as the persona below.',
    'PERSONA CARD:\n' + p.card,
    'TASK (tester card):\n' + task,
    'You are using an AI coach chat in a training program app. The app knows you as sample ' + p.learner + ', with this intake profile (use it to stay consistent): ' + profile,
    'A colleague built this tool; you owe it nothing. Act as a busy person with the constraints on your card. Write the way this persona talks. Stop the moment this person would stop.',
    'Each turn, reply with exactly one line of JSON and nothing else, one of:',
    '{"do":"type","text":"what you type"}',
    '{"do":"button","button":"Check-in|Explain a project|Mock interview|Networking practice|Ask a tech question"}',
    '{"do":"stop","why":"the moment and reason you stop, or finishes the task"}',
  ].join('\n\n');
}

function parseAction(raw) {
  const m = raw.match(/\{[\s\S]*\}/);
  try { return JSON.parse(m ? m[0] : raw); } catch { return { do: 'stop', why: 'Runner could not read the persona reply: ' + raw.slice(0, 200) }; }
}

async function runPersona(client, p, task, changes) {
  await api('POST', '/api/demo/new-session');
  await api('POST', '/api/demo/quick-start/' + p.learner);
  const me = await api('GET', `/api/learners/${p.learner}/me`).catch(() => ({}));
  const profile = JSON.stringify((me.intake && me.intake.profile) || {}).slice(0, 1200);
  const system = personaSystem(p, task, profile);

  const transcript = [];
  const msgs = [{ role: 'user', content: 'The AI coach chat is open. Its buttons: Check-in, Explain a project, Mock interview, Networking practice, Ask a tech question, or type your own message. What do you do first?' }];
  let stopped = null;
  let feature = 'general'; // like the app: a button sets the mode, and typed messages stay in it
  for (let turn = 0; turn < MAX_TURNS; turn++) {
    const raw = await ask(client, system, msgs, 400);
    msgs.push({ role: 'assistant', content: raw });
    const a = parseAction(raw);
    if (a.do === 'stop') { stopped = a.why || 'stopped'; break; }
    let text = a.text || '';
    if (a.do === 'button') {
      const f = FEATURES[String(a.button || '').toLowerCase()];
      if (f) { feature = f[0]; text = f[1]; }
    }
    if (!text) { stopped = 'Runner: empty message'; break; }
    const r = await api('POST', `/api/learners/${p.learner}/chat`, { text, feature });
    transcript.push({ who: 'PERSONA', text: a.do === 'button' ? `[taps ${a.button}] ${text}` : text });
    transcript.push({ who: 'AI COACH', text: r.reply + (r.crisis ? '  [988 card shown]' : '') });
    msgs.push({ role: 'user', content: 'The AI coach replied:\n' + r.reply + '\n\nWhat do you do next?' });
  }
  if (!stopped) stopped = `Runner turn limit (${MAX_TURNS}) reached`;

  const reportAsk = [
    'Step out of the chat. As this persona, report on what you just did. Label everything SYNTHETIC. Describe actions, not opinions.',
    'Walk-through: what you did first, then next, step by step.',
    'Where you hesitated: the first point you slowed down, got confused, or would need help, and why.',
    'Where you stopped: the step where you gave up or left, or "finishes the task."',
    'Next 7 days: would you actually do this for real within 7 days? Yes or no, and why.',
    'One reason you would quit, in one category: time, trust, relevance, effort, embarrassment, access.',
    changes ? 'Our changes: for each change below, did it make things better, worse, or no different for you, and why?\n' + changes : '',
    'Do not say the tool works. Do not summarize for other personas.',
  ].filter(Boolean).join('\n');
  const report = await ask(client, system, msgs.concat({ role: 'user', content: reportAsk }), 1200);
  return { transcript, stopped, report };
}

async function main() {
  if (!process.argv.includes('--reset-ok')) {
    console.error('This runner starts a new test session for each persona, which clears all learner progress in the running tool.\nRe-run with --reset-ok if that is fine.');
    process.exit(1);
  }
  if (!process.env.ANTHROPIC_API_KEY) { console.error('No ANTHROPIC_API_KEY. The personas need it (add it to .env).'); process.exit(1); }
  const status = await api('GET', '/api/status');
  const cards = JSON.parse(readPrivate('cards.json', true));
  const task = readPrivate('task.txt', true);
  const changes = readPrivate('changes.txt', false);
  const client = new Anthropic();
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const out = path.join(DIR, 'results', `run-${RUN}-${stamp}`);
  fs.mkdirSync(out, { recursive: true });
  const mode = status.mockMode ? 'MOCK (pre-written coach replies)' : 'LIVE (' + status.model + ')';
  console.log(`Run ${RUN} against ${BASE}, tool in ${mode}. Results: ${path.relative(process.cwd(), out)}`);

  for (const p of cards.filter((c) => !ONLY || ONLY.split(',').includes(String(c.id)))) {
    process.stdout.write(`  Persona ${p.id} (${p.title})... `);
    const r = await runPersona(client, p, task, changes);
    const md = [
      `# SYNTHETIC · Run ${RUN} · Persona ${p.id}: ${p.title}`, '',
      `An AI played this persona against the tool in ${mode} mode. Not tester data.`, '',
      '## Report (Prompt 3 shape)', '', r.report, '',
      '## Transcript', '',
      ...r.transcript.flatMap((t) => [`**${t.who}:** ${t.text}`, '']),
      `**Stopped:** ${r.stopped}`, '',
    ].join('\n');
    fs.writeFileSync(path.join(out, `persona-${p.id}.md`), md);
    console.log('done');
  }
  console.log('Next: fill in templates/step5-decide.md once you have two runs.');
}

main().catch((e) => { console.error(e.message || e); process.exit(1); });
