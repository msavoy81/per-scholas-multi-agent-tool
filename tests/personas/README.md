# Synthetic persona tests

A repeatable way to test each new feature with the same four synthetic personas, following the Week 12 Synthetic Users Lab (Prompts 1 to 3, scoring in Step 3, sorting in Step 5). The difference from the lab: here each persona actually uses the running tool, instead of reading screenshots.

**Everything this produces is SYNTHETIC.** An AI plays each persona. It never counts as testers, and AI personas are likely more patient than real learners. Use it to decide what to show real people next.

## What lives where

| Path | What it is | In git? |
|---|---|---|
| `run.js` | The runner: each persona uses the learner chat, then writes a report shaped like the lab's Prompt 3. | Yes |
| `cards.example.json` | The shape of a persona card file, with a made-up persona. | Yes |
| `templates/step3-scoring.md` | Blank Step 3 scoreboard (panel vs real testers on v1). | Yes |
| `templates/step5-decide.md` | Blank Step 5 grid (sort problems across two runs). | Yes |
| `private/` | The real persona cards, interview evidence, tester card, and change list. | No: it holds interview evidence, and this repo is public |
| `results/` | Each run's reports and transcripts. | No |

## Setup (once)

1. In `private/`, keep `cards.json` (four cards, same shape as `cards.example.json`) and `task.txt` (the tester card).
2. The cards stay fixed between runs. Fix a card only in Step 3, when the panel didn't match real testers, and note what you changed.

## Each time you test a feature

1. Start the tool in its own Terminal tab: `npm start` (live, uses a little API credit) or `npm run mock` (free, but the coach replies are pre-written, so it only tests screens and flow).
2. Write one line per change in `private/changes.txt`.
3. In a second Terminal tab, run it twice:

   ```bash
   npm run personas -- --run 1 --reset-ok
   npm run personas -- --run 2 --reset-ok
   ```

   `--reset-ok` is required because each persona starts a new test session, which clears demo progress in the running tool. Optional: `--personas 1,4` to run only some, `--turns 8` to allow longer chats, `--base http://localhost:3001` for another copy.
4. Open the two folders in `results/` and fill in `templates/step5-decide.md`: a problem counts only if it repeats in both runs and for two or more personas.

## Rules carried over from the lab

- Personas come from interview evidence only, with P codes. No names, ages, race, or gender. Anything not in the evidence is marked [GUESS]. Persona 4 is the extreme user.
- Never tell the personas what real testers did or what you hope will happen.
- Don't change the personas or the task between v1 and v2. Only the tool changes.
