# Code-Agent: Was bringt lokal am meisten? (Recherche und Messung, Nov. 2026)

Wunsch des Nutzers: Der Code-Tab soll so gut coden wie Fable 5.2. Ehrlich vorweg: Ein lokales Modell auf 12 GB VRAM erreicht kein großes Cloud-Modell. Ziel war deshalb das bestmögliche lokale Ergebnis, und zwar gemessen statt behauptet.

## Modelle (Recherche 19.11.2026)

Für 12 GB VRAM plus Auslagerung in den RAM sind die Modelle im AIRIS-Katalog weiter die stärksten frei verfügbaren:

- **Qwen3.6-35B-A3B (Coding)**: MoE mit 3B aktiven Parametern, agentisches Coden. Läuft mit CPU-Hilfe.
- **Qwen3-Coder-30B-A3B**.
- **Qwen3.5-9B**: passt komplett auf die GPU.

Eine neuere Qwen-MoE-Generation (Qwen3.8 als 35B-A3B) gibt es nicht in Ollama; Qwen3.8 27B ist dicht und passt nicht in 12 GB. Devstral Small 2 (24B dicht, ≈ 13–15 GB bei 4 Bit) und Gemma 4 26B-A4B liegen knapp über 12 GB. Ihre SWE-bench-Werte sind umstritten (Herstellerangabe gegenüber unabhängiger Messung).

Quellen:
- [morphllm.com – Best Ollama Models](https://www.morphllm.com/best-ollama-models)
- [promptquorum.com – Best local LLMs for coding](https://www.promptquorum.com/local-llms/best-local-llms-for-coding)
- [localaimaster.com](https://localaimaster.com/blog/best-ollama-model-for-coding)
- [simonpcouch.com – 8B LLMs can almost do agentic coding](https://simonpcouch.com/blog/2026-09-02-local-agents-3/)

**Folgerung:** Der größte Hebel ist nicht ein anderes Modell, sondern das **Harness** um das Modell herum.

## Harness-Techniken aus der Praxis

Quellen: SmallCode, Copair, Verifier-Loop-Berichte (Links in den Suchergebnissen vom 19.11.2026).

- **Unabhängige Prüfung vor dem Abschluss:** Ein Ergebnis gilt erst, wenn ein eigener Prüfschritt besteht (Tests, Typprüfung).
- **Schleifenschutz:** Identische Werkzeugaufrufe kurz hintereinander werden erkannt und abgebrochen.
- **Reparatur:** Fehlgeschlagene Edits und kaputte Werkzeugaufrufe bekommen eine Reparaturhilfe.
- **Kontext:** wird mit Budget und Zusammenfassungen gesteuert (macht AIRIS schon: `kontextLogik.ts`).

## Umgesetzt in AIRIS 0.17 (`agent-host/src/codeHarness.ts`, Logik `codeHarnessLogik.ts`)

1. **Prüfung vor „fertig“** (SDK-Hook `Stop`):
   - Hat der Agent Dateien geändert, führt AIRIS selbst die Prüfbefehle des Projekts aus: `tsc`, `npm test` (vitest ohne Watch), `cargo check`, `pytest` oder `go test`.
   - Ist eine Prüfung rot, bekommt der Agent die gekürzte Fehlerausgabe zurück und muss weitermachen. Das passiert höchstens 3 Runden lang.
   - Abschaltbar über die Einstellung `codePruefen`.
2. **Schleifenschutz** (`PreToolUse`): Der dritte identische Aufruf in Folge wird mit einem Hinweis abgelehnt.
3. **Edit-Hilfe** (`PostToolUseFailure`): Passt `old_string` nicht, sieht der Agent die ähnlichste Stelle der Datei mit Zeilennummern.
4. Für „Hey AIRIS“-Aufgaben unter Windows gibt es das **PowerShell-Werkzeug statt Git-Bash**. In Git-Bash mischte das Modell PowerShell und Bash und zog daraus falsche Schlüsse.

## Messung (`bench/harness.mts`, gleiche Aufgaben, Qwen3.5 9B ganz auf der RTX 4070 Ti, je 3 Läufe)

| Aufgaben | ohne Harness | mit Harness |
|---|---|---|
| leicht (t1–t6, Prompt nennt die Tests) | 17/18, Ø 16,5 s | **18/18**, Ø 16,5 s |
| schwer (h1–h3, Prompt nennt die Tests NICHT) | 4/9, Ø 23 s | **8/9**, Ø 113 s |

Am deutlichsten bei h3 (Datumslogik): ohne Harness 0/3 – das Modell schrieb Code und meldete nach 2 Werkzeugaufrufen „fertig“; mit Harness 3/3, weil die Prüfung die roten Tests zurückgab. Es dauert länger, weil wirklich geprüft und nachgebessert wird.

Rohdaten liegen in `bench/results/harness-leicht.jsonl` und `bench/results/harness.jsonl`.

## Noch nicht umgesetzt (ehrlich)

- **Tool-Aufruf-Reparatur im Proxy** (Tool-JSON als Text → echter `tool_use`): Das bringt vor allem sehr kleinen Modellen (7B) etwas. Die Katalog-Modelle rufen Werkzeuge sauber auf (0 Fälle in den Messungen).
- **Repo-Karte (`AIRIS.md`) beim ersten Öffnen** und **Modellwahl je Phase** (planen groß, editieren klein).
- Messung mit Qwen3-Coder-30B/35B-A3B. Diese Modelle laufen mit CPU-Hilfe etwa viermal langsamer; ein voller Lauf dauert Stunden.
