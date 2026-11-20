#!/usr/bin/env python3
"""DeepSeek-R1 gegen Qwen: gleiche Aufgaben direkt gegen Ollama (ohne AIRIS), mit Bewertung und Tempo.

Aufruf: python3 bench/r1-vergleich.py [modell ...]   (Ergebnis als JSON in ~/r1-vergleich.json)
"""
import json, re, subprocess, sys, tempfile, time, urllib.request
from pathlib import Path

OLLAMA = 'http://127.0.0.1:11434'
MODELLE = sys.argv[1:] or ['qwen3.5:9b', 'qwen3.6:35b-a3b', 'qwen3-coder:30b',
                           'deepseek-r1:14b-qwen-distill-q8_0', 'deepseek-r1:32b-qwen-distill-q4_K_M']


def api(pfad, daten, timeout=1200):
    req = urllib.request.Request(OLLAMA + pfad, data=json.dumps(daten).encode(), headers={'Content-Type': 'application/json'})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read())


def zahl_in(text, ziel):
    return any(abs(float(z.replace(',', '.')) - ziel) < 1e-9 for z in re.findall(r'\d+(?:[.,]\d+)?', text))


def py_test(text):
    m = re.search(r'```(?:python)?\n(.*?)```', text, re.S)
    code = (m.group(1) if m else text) + '''
assert ist_palindrom("Ein Neger mit Gazelle zagt im Regen nie") is True
assert ist_palindrom("Reliefpfeiler") is True
assert ist_palindrom("A man, a plan, a canal: Panama!") is True
assert ist_palindrom("Hallo Welt") is False
assert ist_palindrom("") is True
print("OK")
'''
    with tempfile.NamedTemporaryFile('w', suffix='.py', delete=False) as f:
        f.write(code)
    try:
        r = subprocess.run(['python3', '-I', f.name], capture_output=True, text=True, timeout=20)
        return r.stdout.strip().endswith('OK')
    except Exception:
        return False


WETTER = {'type': 'function', 'function': {'name': 'wetter', 'description': 'Aktuelles Wetter einer Stadt',
          'parameters': {'type': 'object', 'properties': {'stadt': {'type': 'string'}}, 'required': ['stadt']}}}

AUFGABEN = [
    ('logik', 'Ein Schläger und ein Ball kosten zusammen 1,10 €. Der Schläger kostet 1 € mehr als der Ball. '
              'Wie viele Cent kostet der Ball? Antworte am Ende mit „Ergebnis: <Zahl> Cent“.',
     lambda t, d: bool(re.search(r'Ergebnis:\s*5\s*Cent', t)) or (zahl_in(t[-80:], 5) and not zahl_in(t[-80:], 10))),
    ('mathe', 'Wie viele positive ganze Zahlen kleiner als 1000 sind durch 3 oder durch 5 teilbar? '
              'Antworte am Ende mit „Ergebnis: <Zahl>“.',
     lambda t, d: bool(re.search(r'Ergebnis:\s*\**466', t))),
    ('python', 'Schreibe eine Python-Funktion ist_palindrom(s: str) -> bool, die Groß-/Kleinschreibung, Leerzeichen '
               'und Satzzeichen ignoriert. Gib nur den Code in einem ```python-Block aus.',
     lambda t, d: py_test(t)),
    ('deutsch', 'Erkläre in genau drei kurzen Sätzen auf Deutsch, was eine Grafikkarte macht.',
     lambda t, d: 2 <= len([s for s in re.split(r'[.!?]+\s', t.strip()) if s.strip()]) <= 4 and ' die ' in f' {t} '),
    ('werkzeug', 'Wie ist gerade das Wetter in Berlin? Benutze das Werkzeug.',
     lambda t, d: any(c['function']['name'] == 'wetter' and 'berlin' in json.dumps(c['function']['arguments']).lower()
                      for c in (d.get('message', {}).get('tool_calls') or []))),
]


def vram():
    try:
        out = subprocess.run(['sh', '-c', 'cat /sys/class/drm/card*/device/mem_info_vram_used 2>/dev/null'], capture_output=True, text=True).stdout
        return [round(int(x) / 2**30, 1) for x in out.split()]
    except Exception:
        return []


def kann(modell):
    try:
        return api('/api/show', {'model': modell}).get('capabilities', [])
    except Exception:
        return []


ergebnis = {}
for modell in MODELLE:
    faehig = kann(modell)
    if not faehig:
        print(f'{modell}: nicht installiert – übersprungen', flush=True)
        continue
    zeilen = []
    for name, prompt, pruef in AUFGABEN:
        daten = {'model': modell, 'messages': [{'role': 'user', 'content': prompt}], 'stream': False,
                 'options': {'num_ctx': 8192, 'temperature': 0.2}, 'keep_alive': '10m'}
        if 'thinking' in faehig:
            daten['think'] = name != 'werkzeug'
        if name == 'werkzeug':
            if 'tools' not in faehig:
                zeilen.append({'aufgabe': name, 'ok': False, 'hinweis': 'keine Werkzeuge'})
                continue
            daten['tools'] = [WETTER]
        t0 = time.time()
        try:
            d = api('/api/chat', daten)
        except Exception as e:
            zeilen.append({'aufgabe': name, 'ok': False, 'hinweis': str(e)[:120], 'sek': round(time.time() - t0)})
            continue
        text = re.sub(r'<think>.*?</think>', '', d.get('message', {}).get('content', ''), flags=re.S)
        z = {'aufgabe': name, 'ok': bool(pruef(text, d)), 'sek': round(time.time() - t0, 1),
             'tok_s': round(d.get('eval_count', 0) / max(d.get('eval_duration', 1) / 1e9, 1e-9), 1),
             'tokens': d.get('eval_count', 0), 'laden_s': round(d.get('load_duration', 0) / 1e9, 1),
             'antwort': text.strip()[-300:]}
        if name == 'logik':
            z['vram_gb'] = vram()
        zeilen.append(z)
        print(modell, name, 'OK' if z['ok'] else 'FALSCH', z['sek'], 's', z['tok_s'], 'tok/s', flush=True)
    ergebnis[modell] = zeilen
    try:
        api('/api/generate', {'model': modell, 'keep_alive': 0}, timeout=60)
    except Exception:
        pass
    Path.home().joinpath('r1-vergleich.json').write_text(json.dumps(ergebnis, ensure_ascii=False, indent=1))

print('\nModell'.ljust(42), 'richtig', 'Ø tok/s', 'Ø Sek.')
for m, zs in ergebnis.items():
    ok = sum(z['ok'] for z in zs)
    ts = [z['tok_s'] for z in zs if z.get('tok_s')]
    ss = [z['sek'] for z in zs if z.get('sek')]
    print(m.ljust(42), f'{ok}/{len(zs)}'.ljust(7), str(round(sum(ts) / max(len(ts), 1), 1)).ljust(7), round(sum(ss) / max(len(ss), 1)))
