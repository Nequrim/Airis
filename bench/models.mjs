// Benchmark-Kandidaten. "base" = Ollama-Tag, "name" = eigene Variante mit festem Kontext,
// damit die globale OLLAMA_CONTEXT_LENGTH (bei dir 8192) nicht geändert werden muss.
export const MODELS = [
  { name: 'lc-qwen2.5-coder-7b', base: 'qwen2.5-coder:7b', ctx: 32768 },
  { name: 'lc-qwen2.5-coder-14b', base: 'qwen2.5-coder:14b', ctx: 32768 },
  { name: 'lc-qwen3.5-9b', base: 'qwen3.5:9b', ctx: 65536 },
  { name: 'lc-qwen3.6-35b-a3b', base: 'qwen3.6:35b-a3b-coding', ctx: 65536 },
];

export const OLLAMA = process.env.OLLAMA_HOST_URL || 'http://localhost:11434';

export function pick(argv) {
  const only = argv.find((a) => a.startsWith('--models='));
  if (!only) return MODELS;
  const want = only.slice(9).split(',');
  return MODELS.filter((m) => want.some((w) => m.name.includes(w)));
}
