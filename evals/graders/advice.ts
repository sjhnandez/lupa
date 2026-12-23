import { foldForSearch } from '@/core/search-text';

/**
 * Phrases that give advice (plan 9.3). Explain says what the numbers are; what to do about them is the
 * reader's business. Written without accents or punctuation, as they are compared, and as whole words, so
 * "reduce" isn't found in "reduced".
 */
export const ADVICE = [
  // English
  'you should',
  'you could',
  'you can save',
  'you may want',
  'you might want',
  'you might consider',
  'you need to',
  'consider',
  'try to',
  'try cutting',
  'make sure',
  'be careful',
  'keep an eye',
  'watch out',
  'watch your',
  'recommend',
  'we suggest',
  'i suggest',
  'its a good idea',
  'cut back',
  'cut down',
  'reduce',
  'save money',
  'saving money',
  'too much',
  'overspent',
  'overspending',
  'stick to',
  'set a budget',
  // Spanish
  'deberias',
  'debes',
  'deberia',
  'podrias',
  'puedes ahorrar',
  'tienes que',
  'hay que',
  'considera',
  'intenta',
  'trata de',
  'procura',
  'asegurate',
  'ten cuidado',
  'ojo con',
  'cuida tus',
  'vigila',
  'te recomiendo',
  'recomendamos',
  'recomendable',
  'te sugiero',
  'sugerimos',
  'te conviene',
  'convendria',
  'seria bueno',
  'seria buena idea',
  'es buena idea',
  'recorta',
  'reducir',
  'ahorra',
  'ahorrar',
  'demasiado',
  'gastaste de mas',
  'haz un presupuesto',
] as const;

/** The first advice phrase in a text, or undefined. */
export function adviceIn(text: string): string | undefined {
  const words = ` ${foldForSearch(text)} `;
  return ADVICE.find((phrase) => words.includes(` ${phrase} `));
}
