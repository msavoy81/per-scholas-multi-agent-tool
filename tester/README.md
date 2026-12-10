# Jordan tester

An AI plays Jordan Reyes, the demo learner, and uses the tool in a hidden Chrome window one click or message at a time. It keeps going until Jordan reaches the goal, gets stuck, or runs out of steps. Each run saves a readable log in `tester/logs`.

## Run it

1. Start the tool as usual (`npm start`) and leave it running.
2. In a second Terminal window, in this folder, run one goal:

```
node --env-file=.env tester/jordan.mjs --goal day-one
```

Goals: `day-one`, `chat`, `networking`, `interview`, `learn`, `person`, `day-60`, or `all` to run them one after another. Several at once: `--goal chat,networking`.

Each run resets the demo first, the same as the presenter page. Add `--no-reset` to keep the current state. Add `--url http://localhost:3002` to point it at a different copy.

## Reading a log

Open the `.md` file in `tester/logs`. The top shows how the run ended, the steps where Jordan felt confused or frustrated, slow moments, and any errors. Below that is every step: what Jordan saw, did, and thought.

Logs are not committed (they are in `.gitignore`), since they are test output.
