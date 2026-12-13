/** The heading and one-line introduction every placeholder page starts with. */
export function PageIntro({ title, intro }: { title: string; intro: string }) {
  return (
    <div className="max-w-prose">
      <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
      <p className="mt-3 text-lg text-ink-secondary">{intro}</p>
    </div>
  );
}
