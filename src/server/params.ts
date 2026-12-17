import { z } from 'zod';

import { DATASET_IDS } from '@/data/catalog';

import type { Problem } from './respond';

/** `ds`, the dataset: the same name as in the explorer's URL (plan 7.11). */
export const DatasetParam = z.enum(DATASET_IDS);

const problemsIn = (error: z.ZodError): Problem[] =>
  error.issues.map((issue) => ({
    code: 'invalid_request',
    path: issue.path.map(String).join('.'),
    message: issue.message,
  }));

/**
 * Reads a request's query string. Unknown parameters are ignored, and the first of a repeated one
 * counts, as in URLSearchParams.get.
 */
export function readParams<Shape extends z.ZodRawShape>(
  request: Request,
  schema: z.ZodObject<Shape>,
): { ok: true; params: z.output<z.ZodObject<Shape>> } | { ok: false; problems: Problem[] } {
  const { searchParams } = new URL(request.url);
  const given = Object.fromEntries(
    Object.keys(schema.shape).map((name) => [name, searchParams.get(name) ?? undefined]),
  );
  const parsed = schema.safeParse(given);
  if (parsed.success) return { ok: true, params: parsed.data };
  return { ok: false, problems: problemsIn(parsed.error) };
}

/** In bytes. Several times what a question, a 4 KB spec and a bot-check token take together. */
export const MAX_BODY = 32_768;

/** The body as text, or null once it passes the limit: the rest isn't read. */
async function bodyText({ body }: Request): Promise<string | null> {
  if (body === null) return '';
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  for await (const chunk of body) {
    size += chunk.byteLength;
    if (size > MAX_BODY) return null; // which also cancels the stream
    text += decoder.decode(chunk, { stream: true });
  }
  return text + decoder.decode();
}

/** Reads a request's JSON body. Unknown fields are ignored here too. */
export async function readBody<Shape extends z.ZodRawShape>(
  request: Request,
  schema: z.ZodObject<Shape>,
): Promise<{ ok: true; body: z.output<z.ZodObject<Shape>> } | { ok: false; problems: Problem[] }> {
  const refuse = (message: string) => ({
    ok: false as const,
    problems: [{ code: 'invalid_request', path: '', message }],
  });
  const text = await bodyText(request);
  if (text === null) return refuse('The body is over the size limit.');
  let given: unknown;
  try {
    given = JSON.parse(text);
  } catch {
    return refuse('The body is not JSON.');
  }
  const parsed = schema.safeParse(given);
  if (parsed.success) return { ok: true, body: parsed.data };
  return { ok: false, problems: problemsIn(parsed.error) };
}
