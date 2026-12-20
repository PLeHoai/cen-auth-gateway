interface InlineCodeTextProps {
  text: string;
  subtle?: boolean;
}

/**
 * Renders backtick-delimited inline code segments cleanly as monospace <code> spans
 * without exposing literal markdown backticks in the UI.
 */
export function InlineCodeText({ text, subtle = false }: InlineCodeTextProps) {
  if (!text.includes('`')) {
    return <>{text}</>;
  }

  const parts = text.split(/(`[^`]+`)/g);
  return (
    <>
      {parts.map((part, idx) => {
        if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
          const code = part.slice(1, -1);
          return (
            <code
              key={idx}
              className={
                subtle
                  ? 'font-mono text-[0.92em] font-medium'
                  : 'font-mono text-[0.88em] bg-slate-100 text-slate-800 px-1 py-0.5 rounded'
              }
            >
              {code}
            </code>
          );
        }
        return <span key={idx}>{part}</span>;
      })}
    </>
  );
}
