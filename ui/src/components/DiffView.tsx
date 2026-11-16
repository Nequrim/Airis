import { structuredPatch } from 'diff';

/** Unified-Diff im Stil von Claude Code: rote/grüne Zeilen mit Zeilennummern. */
export function DiffView({ path, before, after }: { path: string; before: string; after: string }) {
  const patch = structuredPatch(path, path, before, after, '', '', { context: 3 });
  if (!patch.hunks.length) return <div className="text-xs text-muted px-3 py-2">Keine Änderung</div>;
  return (
    <div className="font-mono text-[12px] leading-[1.45] overflow-x-auto max-h-[420px] overflow-y-auto">
      {patch.hunks.map((h, hi) => {
        let oldNo = h.oldStart, newNo = h.newStart;
        return (
          <div key={hi} className={hi ? 'border-t border-line' : ''}>
            {h.lines.map((l, li) => {
              const sign = l[0];
              const text = l.slice(1);
              const cls = sign === '+' ? 'bg-add text-add-fg' : sign === '-' ? 'bg-del text-del-fg' : 'text-fg/80';
              const no = sign === '+' ? newNo++ : sign === '-' ? oldNo++ : (oldNo++, newNo++);
              if (sign === '\\') return null;
              return (
                <div key={li} className={`flex ${cls}`}>
                  <span className="w-12 shrink-0 text-right pr-2 select-none opacity-50">{no}</span>
                  <span className="w-4 shrink-0 select-none opacity-70">{sign === ' ' ? '' : sign}</span>
                  <span className="whitespace-pre pr-4">{text}</span>
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

/** Erzeugt vorher/nachher für Edit/Write/MultiEdit aus dem Tool-Input. */
export function diffFor(name: string, input: Record<string, any>, original?: string | null): { before: string; after: string } | null {
  if (name === 'Write') return { before: original ?? '', after: String(input.content ?? '') };
  if (name === 'Edit') {
    const o = String(input.old_string ?? ''), n = String(input.new_string ?? '');
    if (original != null && original.includes(o)) {
      return { before: original, after: input.replace_all ? original.split(o).join(n) : original.replace(o, n) };
    }
    return { before: o, after: n };
  }
  if (name === 'MultiEdit' && Array.isArray(input.edits)) {
    let before = original ?? '', after = before;
    for (const e of input.edits) after = e.replace_all ? after.split(e.old_string).join(e.new_string) : after.replace(e.old_string, e.new_string);
    if (original == null) { before = input.edits.map((e: any) => e.old_string).join('\n…\n'); after = input.edits.map((e: any) => e.new_string).join('\n…\n'); }
    return { before, after };
  }
  return null;
}
