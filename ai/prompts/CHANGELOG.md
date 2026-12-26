# Prompt versions

One file per version, never edited once players have seen what it writes. To change a prompt:

1. Copy the newest file to the next number and edit the copy.
2. List it in `index.ts` and note here what changed and why.
3. Run `npm run eval`, then `npm run eval -- --live` with a key, and compare.
4. Raise `cardPromptVersion` or `hintPromptVersion` in `config/ai.ts`.

Raising the card version rewrites each card the next time somebody asks for it. The old card is shown until the new one is ready, and rewriting uses only the first half of the day's budget.

## Cards

### 1 (2026-12-24)

The first version for the public app. It replaces the hackathon prompt, which let the model add "what is well established" from its own memory.

- Facts come only from the supplied sources. Each one, and the introduction, names its source and quotes it.
- The model can say the sources are not enough, and then the place shows encyclopedia text.
- Sources are marked as data, so text on a page cannot give instructions.
- A second prompt checks every claim against the sources, and whether the card suits a ten-year-old.
- Sub-topics must be named in the sources, so there is something to write the next card from.

## Hints

### 1 (2026-12-24)

The first version: four hints written together from the sources, a check of each against them, and a try at guessing the place from the first hint alone.
