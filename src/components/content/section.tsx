import { useId, type ReactNode } from 'react';

/** A titled section of a text page, announced by its heading. `wide` is for one with tables or charts. */
export function Section({
  title,
  wide = false,
  children,
}: {
  title: string;
  wide?: boolean;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={`mt-10 ${wide ? '' : 'max-w-prose'}`}>
      <h2 id={id} className="text-xl font-semibold tracking-tight">
        {title}
      </h2>
      <div className="mt-3 space-y-3">{children}</div>
    </section>
  );
}

export const bulletListClass = 'list-disc space-y-2 ps-5 marker:text-ink-secondary';
export const stepListClass = 'list-decimal space-y-2 ps-5 marker:text-ink-secondary';
