// Markdown mit Syntax-Highlighting (highlight.js, offline) und Kopieren-Knopf an Codeblöcken.
import { memo, useState, type ReactNode } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import hljs from 'highlight.js/lib/common';
import { useGedrosselt } from './SlaveMode';

function textAus(kinder: ReactNode): string {
  if (typeof kinder === 'string') return kinder;
  if (Array.isArray(kinder)) return kinder.map(textAus).join('');
  if (kinder && typeof kinder === 'object' && 'props' in (kinder as any)) return textAus((kinder as any).props.children);
  return '';
}

function CodeBlock({ sprache, code }: { sprache?: string; code: string }) {
  const [kopiert, setKopiert] = useState(false);
  let html: string;
  try {
    html = sprache && hljs.getLanguage(sprache) ? hljs.highlight(code, { language: sprache }).value : hljs.highlightAuto(code).value;
  } catch { html = code.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]!)); }
  return (
    <pre className="group">
      <button className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 text-[11px] px-1.5 py-0.5 rounded bg-hover border border-line"
        onClick={() => { void navigator.clipboard.writeText(code); setKopiert(true); setTimeout(() => setKopiert(false), 1200); }}>
        {kopiert ? '✓ kopiert' : 'Kopieren'}
      </button>
      {sprache && <span className="absolute top-1.5 left-2.5 text-[10px] text-muted">{sprache}</span>}
      <code className={sprache ? 'block pt-3' : ''} dangerouslySetInnerHTML={{ __html: html }} />
    </pre>
  );
}

export const Md = memo(function Md({ text }: { text: string }) {
  return (
    <Markdown remarkPlugins={[remarkGfm]} components={{
      pre: ({ children }) => {
        const kind = (Array.isArray(children) ? children[0] : children) as any;
        const sprache = /language-(\w+)/.exec(kind?.props?.className ?? '')?.[1];
        return <CodeBlock sprache={sprache} code={textAus(kind?.props?.children).replace(/\n$/, '')} />;
      },
      a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>,
    }}>{text}</Markdown>
  );
});

/** Text-Antwort des Agenten – im Slave Mode im gedrosselten Tempo aufgedeckt. */
export function AntwortText({ id, text }: { id: string; text: string }) {
  const sichtbar = useGedrosselt(id, text);
  return <div className="md my-2"><Md text={sichtbar} />{sichtbar.length < text.length && <span className="inline-block w-2 h-4 bg-accent animate-pulse align-middle" />}</div>;
}
