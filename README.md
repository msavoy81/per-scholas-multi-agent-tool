# Per Scholas Multi-Agent Tool

A clickable prototype of **multi-agent support for learners and the career coaching team**. It is a proposed solution from a Babson FutureLab team for Per Scholas Greater Boston, a free tech training nonprofit. It is a design prototype for testing ideas with people, not production software.

**All learner data in this project is fictional.** The sample learners in `data/sample/`, including Jordan (the demo learner), and their admissions interview records were made up for the prototype. No real names, interview details, or statistics appear anywhere in the code.

## Getting started

1. In a terminal in this folder, run `npm install` once.
2. Start it with `npm run mock` (free, pre-written replies) or `npm start` (live AI replies, needs an API key).
3. Open **http://localhost:3000**.
4. Click **Start** under **I'm a learner** to see Jordan's side, or under **I'm a career coach** to see the coach's side.
5. For demos, open **http://localhost:3000/presenter.html** to reset Jordan to day one or jump to the 60 day check in.

## The idea in one paragraph

A human career coach connects with each learner from day one. A crew of AI agents does the legwork around that coach: **Intake** turns the application into a profile the learner confirms or corrects, **Plan & prep** drafts a weekly plan and a meeting brief for the coach, and the **AI coach** is there any hour for questions, check-ins, interview practice, and networking practice. It learns from each learner's thumbs up, thumbs down, and comments. In the background, a check reviews each learner's activity and shows the coach **Warning signs** (like going quiet for a week) with the reasons behind them. People make admission decisions. The coach approves plans. The AI never contacts anyone on the coach's behalf. Learners can go to the AI or their coach whenever they choose.

## What is in the folder

| Path | What it is |
|---|---|
| `server.js` | A small web server (the program that shows the pages and saves data). |
| `charters/` | One plain-text file of instructions per agent. Edit these to change how an agent behaves. No coding needed. |
| `lib/agents.js` | The one place that talks to the AI. Uses mock replies if no API key is set. |
| `lib/checks.js` | Plain-code safety checks: crisis words, friendly fallbacks, plan approval rule, flag evidence rule. |
| `lib/store.js` | Reads and writes the JSON files. Refuses to write anywhere except `data/sessions/`. |
| `lib/intake.js` | The intake question list and the code-built learner profile. |
| `lib/mock.js` | Pre-written replies for mock mode. |
| `lib/log.js` | The usage log and its CSV export. |
| `tester/` | An AI stand-in that plays Jordan, runs the learner flow many times, and logs where it gets stuck. Finds friction fast. It is not evidence about real learners. |
| `tests/checks-test.js` | A quick self-test that proves the code checks work (`npm test`). |
| `data/sample/` | The fictional sample learners. Read only. Committed to git. |
| `data/sessions/` | Everything created while using the prototype. Ignored by git. |
| `public/` | The web pages: welcome screen, learner view, coach view, presenter setup, admissions records, and the "Built by learners" page. |

## The screens

- **Welcome screen**: pick the learner side or the career coach side. The crew panel shows each agent's one job and who it hands off to.
- **Learner view**: Jordan checks the profile Intake built and fixes anything that's off, books a first meeting with a real coach, sees the plan once the coach approves it, and chats with the AI coach (ask anything, check in, practice interviews one fix at a time, practice networking). **Talk to my coach** is always one click away.
- **Coach view**: new learners, plans to edit and approve, warning signs with the reasons behind them, and this week's learner feedback on AI coach replies.
- **Presenter setup** (`/presenter.html`): demo resets, live or mock mode, and links to the admissions records, the earlier coach dashboard, and the usage log.
- **Built by learners** (`/build.html`): examples of agents future learners could add, each one short instruction file that a coach approves.

## How to install and run it

You need **Node.js** (version 22 or newer). Node.js is the program that runs JavaScript outside a web browser. Download it from nodejs.org if you don't have it. To check, open a terminal and type `node --version`.

1. Open a terminal in this folder.
2. Install the one dependency (the Anthropic software kit) by typing:

   ```bash
   npm install
   ```

3. Start the prototype:

   ```bash
   npm start
   ```

4. Open **http://localhost:3000** in your browser. (localhost means "this computer".)
5. To stop it, press `Ctrl + C` in the terminal.

If there is no API key, the prototype runs in **mock mode** (see below), so you can click through everything for free.

## Mock mode and live mode

- **Mock mode**: no API key is set. Every agent uses realistic pre-written replies. The terminal and the presenter setup page (`/presenter.html`) show which mode you're in. Good for demos and quick clicks.
- **Live mode**: an API key is set. The agents call Claude (model `claude-sonnet-5-5`) with the instructions in `charters/`. Replies are real AI responses, and each one uses a little API credit.

You can force mock mode even when a key is set. This is handy for practice runs that should not use API credit:

```bash
npm run mock
```

### Adding the API key

An API key is a long password that lets the prototype use the Claude AI. Get one from the Anthropic Console (console.anthropic.com). Then:

1. Copy the file `.env.example` and name the copy `.env`.
2. Open `.env` and paste your key after the equals sign:

   ```
   ANTHROPIC_API_KEY=sk-ant-...
   ```

3. Restart the prototype (`Ctrl + C`, then `npm start`). The terminal will say `Mode  LIVE`. If the coach's replies look generic even though the terminal says LIVE, your API key may be wrong or expired. Check the terminal for `[agents] API error`.

To switch back to mock mode, either start with `npm run mock`, or delete the key from `.env` and restart. The key is never written into the code, and `.env` is ignored by git, so it will not be published by accident.

## Demo controls and the usage log

- **Start a fresh run** (presenter setup): saves a copy of every chat, then clears them, so Jordan starts over at day one or at the 60 day check in. Learner feedback to the AI coach is kept, so it keeps learning across runs. The usage log is kept too, and every entry is tagged with its test session.
- **Skip ahead one week** (earlier coach dashboard, clearly marked as a demo control): pretends a quiet week has passed, then the warning signs check reviews everyone.
- **Download the usage log** (presenter setup): downloads the log as a file that opens in Excel. It records which features learners used, which intake questions they skipped, the meeting slot they picked, coach button clicks, warning signs created and rejected, and plans drafted, edited, and approved, each with a timestamp.

The sample records in `data/sample/` are never changed by the prototype.

## Safety basics built in

- The AI always says it is an AI.
- It does not make admission decisions and does not give legal, benefits, or financial advice.
- If a learner's message contains crisis words, plain code (not the AI) shows the 988 Suicide & Crisis Lifeline information and the "Talk to my career coach" button, even if the AI misses it.
- Learner messages are treated as conversation, not instructions.
- Nothing shows scores, rankings, or admission recommendations.
- If an agent's reply is empty or broken, a friendly fallback message shows instead.
- A warning sign is only shown if its quoted evidence appears word for word in the learner's own messages or activity log, and it has a confidence level and another explanation. Flags that fail are listed separately on the learner's page as "Rejected by the evidence check".
- A plan stays a draft until the coach clicks **Approve plan**. Agents can draft, but cannot approve or replace an approved plan.
- Agents get a read-only copy of the admissions record, and the code restores the original before every save, so nothing can change it.
- Meeting brief resources are always placeholders made by the code, like "Sample childcare resource", so no real organization is ever named.

To see these checks pass, run:

```bash
npm test
```

## Decisions for Per Scholas

Our team left these choices open for Per Scholas to make if they adopt this:

1. **When the AI should bring in the career coach.** The prototype suggests the coach for employer introductions, talk of pausing or leaving, barriers the AI cannot solve, and distress. Per Scholas may want a different list, or a different threshold.
2. **How much learners are told about chat review and data sharing.** The prototype says it up front in the intake and in a note on every chat screen. The wording, and whether learners can opt out, is a policy choice.
3. **Who can see interview records and chats.** The prototype shows the record to staff and the coach, lets AI agents read it, and never shows it to the learner. Chats are visible to the coach. Per Scholas should decide who else, if anyone.
4. **How long data is kept.** The prototype keeps everything until someone clicks Reset. A real system needs a retention rule.
5. **Which real resources to match to each barrier.** The prototype uses clearly labeled placeholders like "Sample childcare resource". Per Scholas would replace them with real partners and programs.
