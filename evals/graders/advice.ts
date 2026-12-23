import { foldForSearch } from '@/core/search-text';

/**
 * Phrases that give advice (plan 9.3). Explain says what the numbers are; what to do about them is the
 * reader's business. Written without accents or punctuation, as they are compared, and as whole words, so
 * "reduce" isn't found in "reduced".
 *
 * A "^" keeps a phrase to the start of a sentence. Many orders are also descriptions there is nothing wrong
 * with: "Reduce tus salidas", but "tu gasto se reduce a $ 716.100".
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
  '^ consider',
  'worth considering',
  '^ try',
  'try to',
  '^ avoid',
  '^ save',
  '^ cut',
  '^ reduce',
  'reduce your',
  'cut back',
  'cut down',
  'make sure',
  'be careful',
  'keep an eye',
  'watch out',
  'watch your',
  'recommend',
  'we suggest',
  'i suggest',
  'its a good idea',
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
  '^ considera',
  '^ intenta',
  '^ trata',
  '^ procura',
  '^ evita',
  '^ vigila',
  '^ cuida',
  '^ recorta',
  '^ reduce',
  '^ ahorra',
  'asegurate',
  'ten cuidado',
  'ojo con',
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
  'para reducir',
  'para ahorrar',
  'demasiado',
  'gastaste de mas',
  'haz un presupuesto',
] as const;

/** The first advice phrase in a text, or undefined. */
export function adviceIn(text: string): string | undefined {
  // A period with no space after it is inside a number.
  const sentences = text
    .split(/[.!?¡¿:;]+(?:\s+|$)|\n+/u)
    .map((each) => ` ^ ${foldForSearch(each)} `);
  return ADVICE.find((phrase) => sentences.some((each) => each.includes(` ${phrase} `)));
}
