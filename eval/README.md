# Evaluation of the AI cards and hints

`npm run eval` puts 32 real cards for 31 places, and hints for 12 of them, through the code that writes them for players. It fails on answers that are out of shape, claims the sources do not support, and hints that give their place away.

- `places.js` lists the places. `cases/` holds the source texts for each, saved from English Wikipedia by `fetch-sources.js`. They are under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), shortened, and each file names its article, address and revision.
- `answers/` holds one sample answer per case. **They were written by hand. None of them came from a model that the app uses**, so a pass says that the checks work, and nothing about how well a model writes.
- `planted.ts` holds deliberately bad answers, one mistake each: invented years and names, quotes nobody wrote, hidden instructions, hints with the name of the place in them. Every one must be turned down, and for its own reason.

`npm run eval -- --live` puts the same cases to the real models. It needs `ANTHROPIC_API_KEY` in the environment, **costs about $1.20**, and stops before it could pass its limit of $1.50 (`--max-usd` changes that). It also shows the planted mistakes to the real checker, and asks the stronger model for a second opinion on every card that passed (`--no-audit` leaves that out and halves the cost). Run it when a prompt or a model changes, and read what was written with `--save answers.json`.
