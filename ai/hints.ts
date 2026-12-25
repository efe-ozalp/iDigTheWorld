import type { HintModule } from '../server/modules.js';

/**
 * The daily sticker's four hints.
 *
 * FOUNDATION VERSION: fixed texts that give nothing away. The AI agent owns
 * this file and writes real ones from the sources.
 */
export const hints: HintModule = {
  async write() {
    return [
      { level: 1, kind: 'region', text: 'A stand-in hint about the region and its climate.' },
      { level: 2, kind: 'culture', text: 'A stand-in hint about its culture or history.' },
      { level: 3, kind: 'giveaway', text: 'A stand-in hint that nearly gives it away.' },
      { level: 4, kind: 'antipode', text: 'A stand-in hint about where to start digging.' },
    ];
  },
};
