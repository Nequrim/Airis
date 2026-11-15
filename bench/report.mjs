// Fasst results/speed.json und results/agent.jsonl zu results/summary.json + Konsolentabelle zusammen.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const speed = existsSync(new URL('./results/speed.json', import.meta.url))
  ? JSON.parse(readFileSync(new URL('./results/speed.json', import.meta.url), 'utf8')) : [];
const agentPath = new URL('./results/agent.jsonl', import.meta.url);
const agent = existsSync(agentPath)
  ? readFileSync(agentPath, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];

const models = [...new Set([...speed.map((s) => s.model), ...agent.map((a) => a.model)])];
const tasks = [...new Set(agent.map((a) => a.task))];
const summary = models.map((model) => {
  const sp = speed.filter((s) => s.model === model);
  const ag = agent.filter((a) => a.model === model);
  const perTask = Object.fromEntries(tasks.map((t) => {
    const r = ag.filter((a) => a.task === t);
    return [t, r.length ? `${r.filter((x) => x.pass).length}/${r.length}` : '-'];
  }));
  const passed = ag.filter((a) => a.pass);
  return {
    model,
    split: sp[0]?.split ?? '?',
    genTps2k: sp.find((s) => s.promptTokens < 5000)?.genTps ?? null,
    promptTps16k: sp.find((s) => s.promptTokens > 10000 && s.promptTokens < 30000)?.promptTps ?? null,
    ttft16k: sp.find((s) => s.promptTokens > 10000 && s.promptTokens < 30000)?.ttftS ?? null,
    vramMiB: Math.max(0, ...sp.map((s) => s.vramPeakMiB ?? 0)),
    passRate: ag.length ? +(passed.length / ag.length * 100).toFixed(0) : null,
    passed: `${passed.length}/${ag.length}`,
    avgSecondsPassed: passed.length ? +(passed.reduce((s, a) => s + a.seconds, 0) / passed.length).toFixed(0) : null,
    noToolRuns: ag.filter((a) => a.describedOnly).length,
    timeouts: ag.filter((a) => a.timedOut).length,
    perTask,
  };
});

writeFileSync(new URL('./results/summary.json', import.meta.url), JSON.stringify({ summary, speed, agent }, null, 2));
console.table(summary.map(({ perTask, ...r }) => ({ ...r, ...perTask })));
