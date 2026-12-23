import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { DatasetParam, MAX_BODY, readBody, readParams } from './params';

const Schema = z.object({ ds: DatasetParam, n: z.string().max(3).default('0') });
const read = (search: string) =>
  readParams(new Request(`https://lupa.example/api/x${search}`), Schema);

describe('readParams', () => {
  it('reads the parameters the schema names, and fills in defaults', () => {
    expect(read('?ds=co&n=12')).toEqual({ ok: true, params: { ds: 'co', n: '12' } });
    expect(read('?ds=us')).toEqual({ ok: true, params: { ds: 'us', n: '0' } });
  });

  it('decodes escapes', () => {
    expect(read('?ds=us&n=%C3%B1+x')).toMatchObject({ params: { n: 'ñ x' } });
  });

  it('ignores other parameters, and all but the first of a repeated one', () => {
    expect(read('?utm=1&ds=us&ds=mx')).toEqual({ ok: true, params: { ds: 'us', n: '0' } });
  });

  it('reports every bad parameter by name', () => {
    const result = read('?n=12345');
    if (result.ok) throw new Error('accepted');
    expect(result.problems.map((p) => [p.code, p.path])).toEqual([
      ['invalid_request', 'ds'],
      ['invalid_request', 'n'],
    ]);
    expect(result.problems.every((p) => p.message.length > 0)).toBe(true);
  });
});

describe('readBody', () => {
  const readText = (body: string) =>
    readBody(new Request('https://lupa.example/api/x', { method: 'POST', body }), Schema);

  it('reads the fields the schema names, and fills in defaults', async () => {
    const result = await readText('{"ds":"co","more":1}');
    expect(result).toEqual({ ok: true, body: { ds: 'co', n: '0' } });
  });

  it('writes the path to a field inside another with dots', async () => {
    const body = JSON.stringify({ outer: { inner: 1 } });
    const request = new Request('https://lupa.example/api/x', { method: 'POST', body });
    const nested = z.object({ outer: z.object({ inner: z.string() }) });
    expect(await readBody(request, nested)).toMatchObject({ problems: [{ path: 'outer.inner' }] });
  });

  it('reads a letter whose bytes come in two pieces', async () => {
    const bytes = new TextEncoder().encode('{"ds":"us","n":"ñ"}');
    const middle = bytes.indexOf(0xc3) + 1;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, middle));
        controller.enqueue(bytes.slice(middle));
        controller.close();
      },
    });
    const request = new Request('https://lupa.example/api/x', {
      method: 'POST',
      body,
      duplex: 'half',
    } as RequestInit);
    expect(await readBody(request, Schema)).toEqual({ ok: true, body: { ds: 'us', n: 'ñ' } });
  });

  it('takes no body for an empty one', async () => {
    const request = new Request('https://lupa.example/api/x', { method: 'POST' });
    expect(await readBody(request, Schema)).toMatchObject({
      problems: [{ message: 'The body is not JSON.' }],
    });
  });

  it('reports every bad field by name', async () => {
    const result = await readText('{"n":"12345"}');
    if (result.ok) throw new Error('accepted');
    expect(result.problems.map((p) => [p.code, p.path])).toEqual([
      ['invalid_request', 'ds'],
      ['invalid_request', 'n'],
    ]);
  });

  it.each([
    ['', 'The body is not JSON.'],
    ['{"ds":', 'The body is not JSON.'],
    [`"${'x'.repeat(MAX_BODY - 1)}"`, 'The body is over the size limit.'],
  ])('refuses a body that it can not read (%#)', async (body, message) => {
    expect(await readText(body)).toEqual({
      ok: false,
      problems: [{ code: 'invalid_request', path: '', message }],
    });
  });

  it('stops reading at the size limit', async () => {
    let sent = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += 1;
        if (sent > 100) controller.close();
        else controller.enqueue(new Uint8Array(MAX_BODY / 2).fill(120));
      },
    });
    const request = new Request('https://lupa.example/api/x', {
      method: 'POST',
      body: endless,
      duplex: 'half',
    } as RequestInit);
    expect(await readBody(request, Schema)).toMatchObject({
      problems: [{ message: 'The body is over the size limit.' }],
    });
    expect(sent).toBeLessThan(10);
  });

  it('refuses what is not an object, up to the size limit', async () => {
    for (const body of ['null', '[]', `"${'x'.repeat(MAX_BODY - 2)}"`]) {
      const result = await readText(body);
      if (result.ok) throw new Error('accepted');
      expect(result.problems).toMatchObject([{ path: '' }]);
      expect(result.problems[0]?.message).not.toMatch(/^The body/);
    }
  });
});
