// Jordan tester: an AI plays Jordan Reyes and uses the tool through a real
// (hidden) Chrome window, one click or one message at a time, until Jordan
// reaches the goal or gets stuck. Every step is saved to tester/logs.
//
// Run from the tool folder, with the tool already running:
//   node --env-file=.env tester/jordan.mjs --goal day-one
// Options: --goal <name>   (see GOALS below, or "all")
//          --url <address> (default http://localhost:3000)
//          --steps <n>     (most steps before stopping, default 30)
//          --no-reset      (keep the tool's current state instead of starting fresh)
// Starting fresh resets the demo, the same as the presenter page.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const require = createRequire(import.meta.url);
const Anthropic = require(path.join(ROOT, 'node_modules/@anthropic-ai/sdk')).default;

const MODEL = 'claude-sonnet-5-5';
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

// ---------- what Jordan is trying to do on each run ----------
const GOALS = {
  'day-one': {
    confirmed: false,
    text: 'You just got into the IT Support program and opened the site for the first time. Check that your profile is right. It is missing that you pick up your daughter from daycare at 4, so fix that. Book a time to meet your career coach. Then practice "Tell me about yourself" until you get feedback you feel good about.',
  },
  chat: {
    confirmed: true,
    text: 'You have a few minutes on your break. Use the AI coach to figure out what you should focus on this week, given your restaurant shifts and daycare pickup at 4.',
  },
  networking: {
    confirmed: true,
    text: 'There is a tech meetup next week and you are nervous about talking to people. Practice a networking conversation with the AI coach until you have a way to introduce yourself that you would actually use.',
  },
  interview: {
    confirmed: true,
    text: 'You have a practice interview coming up. Practice two different interview questions and improve at least one answer based on the feedback.',
  },
  'day-60': {
    confirmed: true, day60: true,
    text: 'You are two months into the program. Your career coach just sent you a 60 day check in. Follow what it suggests: practice networking until you have an introduction you would use at a meetup, then try the harder interview question.',
  },
  learn: {
    confirmed: true,
    text: 'Do your check in for today, then ask the AI coach to teach you one technical thing for IT support. Make sure it is pitched at the right level for you, and push back if it is not.',
  },
  person: {
    confirmed: true,
    text: 'Your restaurant manager just changed your shifts and you are worried you will fall behind. You want to talk to a real person, your career coach, about it.',
  },
};

// ---------- options ----------
const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : dflt; };
const BASE = opt('url', 'http://localhost:3000').replace(/\/$/, '');
const MAX_STEPS = Number(opt('steps', 30));
const RESET = !args.includes('--no-reset');
const goalArg = opt('goal', 'day-one');
const goalNames = goalArg === 'all' ? Object.keys(GOALS) : goalArg.split(',');
for (const g of goalNames) if (!GOALS[g]) { console.error('Unknown goal "' + g + '". Pick one of: ' + Object.keys(GOALS).join(', ') + ', all'); process.exit(1); }
if (!process.env.ANTHROPIC_API_KEY) { console.error('No API key. Run it with: node --env-file=.env tester/jordan.mjs'); process.exit(1); }

const sample = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/sample/learners.json'), 'utf8')).learners.find((l) => l.id === 'J1');
const ai = new Anthropic();
const LOGS = path.join(HERE, 'logs');
fs.mkdirSync(LOGS, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- Jordan ----------
function persona(goal) {
  return `You are Jordan Reyes. You are using a website for the first time, as yourself. Stay in character the whole time.

About you: ${sample.profile.summary} You keep a part-time restaurant job on evenings and weekends, and you pick up your daughter from daycare at 4. You are new to IT as a career, but not to technology: you use apps, phones and the payment systems at work every day. You are a little nervous, especially about interviews, where your mind goes blank. You like short, clear things. You are not great at typing long messages: you write the way a real person texts, short and plain, sometimes a little unsure. You never say you are an AI or a test.

What you want right now: ${goal}

Each turn you see the page as text, plus a numbered list of things you can click or type into. Pick ONE action, the way a real person would. Read the page before you act. If a box needs typing, type into it first, then click the button to send it on your next turn. When the site gives you feedback or a reply, react to it honestly: if it helps, use it; if it confuses you, say so in "feeling".

Push back sometimes, like a real learner would. About once every few replies, if the AI coach talks down to you, explains something too basic, uses an example that does not fit you, or goes on too long, tell it so in plain words ("that's too basic for me", "I don't get that example, try another way", "shorter please"). Do not push back on every reply, and do not push back on a reply that is actually good. When a reply is clearly good or clearly bad, use the thumbs on it and leave a short comment saying why.

Reply with JSON only:
{"thinking": "what you notice and why you are doing this, one or two sentences, as Jordan", "action": "click" | "type" | "done" | "stuck", "target": <number from the list, for click or type>, "text": "<what you type, for type>", "feeling": "good" | "ok" | "confused" | "frustrated", "note": "if something on the page went well or poorly for you, say what, else empty"}

Use "done" when you got what you came for. Use "stuck" only when you honestly cannot tell what to do next or the site is not helping. Do not click things that are clearly for staff, like switching to the coach view.`;
}

async function askJordan(goal, history, screen) {
  const recent = history.slice(-12).map((h) => `Step ${h.step}: you ${h.action === 'type' ? `typed "${h.text}" into [${h.target}] ${h.targetLabel}` : h.action === 'click' ? `clicked [${h.target}] ${h.targetLabel}` : h.action}. ${h.result || ''}`).join('\n');
  const user = (recent ? 'What you did so far:\n' + recent + '\n\n' : '') + 'The page now:\n' + screen.text + '\n\nThings you can use:\n' + screen.items.map((it) => `[${it.i}] ${it.kind}: ${it.label}${it.value ? ` (has: "${it.value.slice(0, 60)}")` : ''}`).join('\n');
  const r = await ai.messages.create({ model: MODEL, max_tokens: 600, system: persona(goal), messages: [{ role: 'user', content: user }], output_config: { effort: 'low' } });
  const raw = r.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  usage.in += r.usage.input_tokens; usage.out += r.usage.output_tokens;
  const m = raw.match(/\{[\s\S]*\}/);
  try { return JSON.parse(m[0]); } catch { return { action: 'stuck', thinking: 'Could not read my own reply: ' + raw.slice(0, 200), feeling: 'confused', note: 'tester error' }; }
}
const usage = { in: 0, out: 0 };

// ---------- browser ----------
async function openBrowser() {
  const port = 9400 + Math.floor(Math.random() * 400);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jordan-tester-'));
  const proc = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
  let target;
  for (let i = 0; i < 50 && !target; i++) { await sleep(200); try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page'); } catch {} }
  if (!target) throw new Error('Chrome did not start. Is Google Chrome installed?');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const waiting = {}; const problems = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && waiting[d.id]) waiting[d.id](d);
    if (d.method === 'Runtime.exceptionThrown') problems.push('Page error: ' + (d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text).split('\n')[0]);
    if (d.method === 'Network.responseReceived' && d.params.response.status >= 400) problems.push(`Server answered ${d.params.response.status} for ${new URL(d.params.response.url).pathname}`);
  };
  const cmd = (method, params = {}) => new Promise((r) => { waiting[++id] = r; ws.send(JSON.stringify({ id, method, params })); });
  const js = async (expr) => { const r = await cmd('Runtime.evaluate', { expression: `(async()=>{${expr}})()`, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description); return r.result?.result?.value; };
  await cmd('Page.enable'); await cmd('Runtime.enable'); await cmd('Network.enable');
  await cmd('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  return { cmd, js, problems, close: async () => { ws.close(); proc.kill(); await new Promise((r) => { proc.once('exit', r); setTimeout(r, 3000); }); try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {} } };
}

// Visible page text and a numbered list of what can be clicked or typed in.
const READ = `
  const vis = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && !e.closest('[hidden]'); };
  const dlg = [...document.querySelectorAll('dialog[open], #modal:not([hidden])')].find(vis);
  const scope = dlg || document.body;
  const els = [...scope.querySelectorAll('button, a[href], input:not([type=hidden]), textarea, select, summary, [role=button]')].filter(vis).filter((e) => !e.disabled);
  window.__items = els;
  const label = (e) => (e.getAttribute('aria-label') || e.innerText || e.placeholder || e.title || e.name || '').replace(/\\s+/g, ' ').trim().slice(0, 90) || '(no label)';
  const kind = (e) => e.tagName === 'TEXTAREA' || (e.tagName === 'INPUT' && !['button','submit','checkbox','radio'].includes(e.type)) ? 'text box' : e.tagName === 'A' ? 'link' : 'button';
  return {
    text: (dlg ? '(A pop-up is open)\\n' : '') + scope.innerText.replace(/\\n{3,}/g, '\\n\\n').slice(0, 4500),
    items: els.map((e, i) => ({ i, kind: kind(e), label: label(e), value: e.value || '' })),
    where: location.pathname + location.hash,
    heading: (scope.querySelector('h1, h2')?.innerText || '').trim(),
  };`;

async function settle(b) {
  // wait until nothing is loading and the page stops changing
  let last = '', same = 0;
  for (let i = 0; i < 120; i++) {
    await sleep(250);
    const now = await b.js(`return (document.querySelector('.wait, .typing, .spinner, [aria-busy=true]') || /Reading what you wrote|Writing back/.test(document.body.innerText) ? 'busy' : '') + document.body.innerText.length`).catch(() => 'nav');
    // done when the page is quiet, or when the text has not changed for 4 seconds
    if (now.replace('busy', '') === last.replace('busy', '')) { same++; if ((!now.startsWith('busy') && same >= 3) || same >= 60) return; } else same = 0;
    last = now;
  }
}

async function act(b, step) {
  const pos = await b.js(`const e = window.__items[${Number(step.target)}]; if (!e) return null; e.scrollIntoView({block: 'center'}); const r = e.getBoundingClientRect(); return {x: r.x + r.width/2, y: r.y + r.height/2}`);
  if (!pos) return 'That number was not on the list.';
  await sleep(150);
  if (step.action === 'type') {
    await b.js(`const e = window.__items[${Number(step.target)}]; e.focus(); e.select && e.select();`);
    await b.cmd('Input.insertText', { text: String(step.text || '') });
    return '';
  }
  for (const type of ['mousePressed', 'mouseReleased']) await b.cmd('Input.dispatchMouseEvent', { type, x: pos.x, y: pos.y, button: 'left', clickCount: 1 });
  return '';
}

// ---------- one run ----------
async function run(goalName) {
  const goal = GOALS[goalName];
  if (RESET) {
    for (let i = 0; i < 10; i++) {
      const r = await fetch(BASE + '/api/demo/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirmed: goal.confirmed, day60: !!goal.day60 }) });
      if (r.ok) break; await sleep(3000);
    }
    await sleep(goal.confirmed && !goal.day60 ? 15000 : 3000); // a confirmed start lets the agents prepare the plan first
  }
  const b = await openBrowser();
  const started = new Date();
  const history = []; let ending = 'Ran out of steps';
  const status = await (await fetch(BASE + '/api/status')).json().catch(() => ({}));
  try {
    await b.cmd('Page.navigate', { url: BASE + '/' }); await settle(b);
    for (let step = 1; step <= MAX_STEPS; step++) {
      const screen = await b.js(READ);
      const before = b.problems.length;
      const t0 = Date.now();
      const choice = await askJordan(goal.text, history, screen);
      const entry = { step, where: screen.where, heading: screen.heading, ...choice, targetLabel: screen.items[choice.target]?.label || '', seconds: 0 };
      process.stdout.write(`  ${step}. ${choice.action} ${entry.targetLabel || ''} ${choice.text ? '"' + choice.text.slice(0, 50) + '"' : ''}\n`);
      if (choice.action === 'done') { ending = 'Jordan finished: ' + (choice.thinking || ''); history.push(entry); break; }
      if (choice.action === 'stuck') { ending = 'Jordan got stuck: ' + (choice.thinking || ''); history.push(entry); break; }
      const t1 = Date.now();
      entry.result = await act(b, choice);
      await settle(b);
      entry.seconds = Math.round((Date.now() - t1) / 100) / 10;
      entry.problems = b.problems.slice(before);
      history.push(entry);
      // going in circles: the same action on the same screen three times
      const sig = (h) => h.where + h.action + h.targetLabel + (h.text || '');
      if (history.length >= 3 && history.slice(-3).every((h) => sig(h) === sig(entry))) { ending = 'Stopped: Jordan did the same thing three times in a row'; break; }
      void t0;
    }
    const shot = await b.cmd('Page.captureScreenshot', { format: 'png' });
    var lastShot = Buffer.from(shot.result.data, 'base64');
  } catch (err) {
    ending = 'The tester hit an error: ' + err.message;
  } finally { await b.close(); }
  return write(goalName, goal, history, ending, started, status, lastShot);
}

// ---------- the readable log ----------
function write(goalName, goal, history, ending, started, status, shot) {
  const stamp = started.toISOString().slice(0, 16).replace(/[:T]/g, '-');
  const base = `${stamp}-${goalName}`;
  const icon = { good: 'good', ok: 'ok', confused: 'CONFUSED', frustrated: 'FRUSTRATED' };
  const notes = history.filter((h) => h.note);
  const lows = history.filter((h) => h.feeling === 'confused' || h.feeling === 'frustrated');
  const problems = history.flatMap((h) => (h.problems || []).map((p) => `Step ${h.step}: ${p}`));
  const slow = history.filter((h) => h.seconds >= 8);
  const md = [
    `# Jordan tester: ${goalName}`,
    '',
    `${started.toLocaleString('en-US', { timeZone: 'America/New_York' })} ET · ${status.mockMode ? 'backup mode (pre-written replies)' : 'live AI'} · ${history.length} steps`,
    '',
    `**Goal:** ${goal.text}`,
    '',
    `**How it ended:** ${ending}`,
    '',
    '## At a glance',
    '',
    `- Steps where Jordan felt confused or frustrated: ${lows.length ? lows.map((h) => h.step).join(', ') : 'none'}`,
    `- Slow moments (8 seconds or more): ${slow.length ? slow.map((h) => `step ${h.step} (${h.seconds}s)`).join(', ') : 'none'}`,
    `- Errors from the page or server: ${problems.length ? problems.join('; ') : 'none'}`,
    '',
    '## What Jordan noticed',
    '',
    ...(notes.length ? notes.map((h) => `- Step ${h.step} (${icon[h.feeling] || h.feeling}): ${h.note}`) : ['- Nothing flagged.']),
    '',
    '## Step by step',
    '',
    ...history.map((h) => [
      `### ${h.step}. ${h.heading || h.where}`,
      '',
      `*${h.thinking || ''}*`,
      '',
      h.action === 'type' ? `Typed into "${h.targetLabel}": "${h.text}"` : h.action === 'click' ? `Clicked "${h.targetLabel}"` : h.action === 'done' ? 'Done.' : 'Stuck.',
      `Feeling: ${icon[h.feeling] || h.feeling || ''}${h.seconds ? ` · page took ${h.seconds}s` : ''}`,
      ...(h.result ? [`Result: ${h.result}`] : []),
      ...((h.problems || []).length ? [`Problems: ${h.problems.join('; ')}`] : []),
      '',
    ].join('\n')),
  ].join('\n');
  fs.writeFileSync(path.join(LOGS, base + '.md'), md);
  fs.writeFileSync(path.join(LOGS, base + '.json'), JSON.stringify({ goal: goalName, ending, started, history }, null, 2));
  if (shot) fs.writeFileSync(path.join(LOGS, base + '-last-screen.png'), shot);
  return { goal: goalName, ending, steps: history.length, lows: lows.length, problems: problems.length, file: path.join('tester/logs', base + '.md') };
}

// ---------- go ----------
const results = [];
for (const g of goalNames) {
  console.log(`\nJordan: ${g}`);
  results.push(await run(g));
  console.log('  -> ' + results.at(-1).ending.slice(0, 140));
}
const cost = (usage.in * 2 + usage.out * 10) / 1e6;
console.log(`\nLogs are in tester/logs. Jordan's own AI use this time: about $${cost.toFixed(2)} (the tool's replies are extra).`);
for (const r of results) console.log(`  ${r.goal}: ${r.steps} steps, ${r.lows} rough moments, ${r.problems} errors -> ${r.file}`);
