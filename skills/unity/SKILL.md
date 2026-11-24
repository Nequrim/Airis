---
name: unity
description: "Use for Unity projects: build complete game maps and games LIVE in the open Unity editor via mcp__unity__* (scenes, terrain, GameObjects, C# scripts, console, play mode, screenshots, builds), or headless with C# editor scripts in batch mode; Windows/Linux/WebGL builds."
---

# Unity

## A) Editor offen (mcp__unity__* vorhanden) – IMMER bevorzugen
Der Nutzer schaut live zu. Arbeite wie ein Mensch im Editor, Schritt für Schritt sichtbar:
1. `manage_scene` action=create/load → Szene `Assets/Scenes/Main.unity`; nach jedem Abschnitt action=save.
2. Karte bauen mit `manage_gameobject` (create: primitive_type Plane/Cube/Sphere, position, scale, components_to_add) und `manage_components` (Eigenschaften setzen). Gelände: Terrain-Objekt oder große Plane + Hügel; Wasser: flache Plane mit blauem Material (`manage_material`). Licht: Directional Light, Kamera.
3. Nach jedem neuen Objekt `manage_scene` action=scene_view_frame auf das Objekt – so sieht der Nutzer, woran du arbeitest.
4. Logik: `create_script` (Pfad `Assets/Scripts/Name.cs`, vollständiger C#-Inhalt), Änderungen mit `script_apply_edits`. Danach `refresh_unity` und `read_console` (types: error) – Fehler sofort beheben.
5. Skripte an Objekte hängen: `manage_gameobject` action=modify mit components_to_add ["PlayerController"].
6. Play-Test: `manage_editor` action=play, kurz warten, `read_console`, `manage_camera` action=screenshot ansehen, dann action=stop.
7. Tests: EditMode-Tests unter `Assets/Tests/EditMode` (mit .asmdef), `run_tests` + `get_test_job`.
8. Build: `manage_build` (Linux64 bzw. StandaloneWindows64 / WebGL) nach `Build/`.
Verfügbar sind nur die Kernwerkzeuge (manage_scene, manage_gameobject, find_gameobjects, manage_components, manage_material, manage_camera, manage_editor, read_console, refresh_unity, create_script, script_apply_edits, run_tests, get_test_job, manage_build). UI (Canvas, Text) baust du mit manage_gameobject/manage_components oder per C#-Skript.

## B) Ohne Editor (Batchmodus)

Werkzeug: `unity_ausfuehren(projekt, skript_datei?, methode?, build?, version?)`.
Unity startet langsam (1–3 min, neues Projekt 3–8 min). Darum **pro Aufruf viel erledigen**, aber in kleinen, prüfbaren Methoden.

## Ablauf
1. C#-Editor-Skript mit Write anlegen, z. B. `unity/SzeneBauer.cs`.
2. `unity_ausfuehren` mit `projekt: "MeinSpiel"`, `skript_datei: "unity/SzeneBauer.cs"`, `methode: "SzeneBauer.Bauen"`.
   Neues Projekt wird automatisch angelegt.
3. Ausgabe lesen: Bei „error CS…“ das Skript mit Edit korrigieren und erneut ausführen.
4. Spiel-Skripte (MonoBehaviour) direkt nach `MeinSpiel/Assets/Scripts/` schreiben.
5. Build: `build: "windows"` → `MeinSpiel/Build/Windows/MeinSpiel.exe`.

## Vorlage Editor-Skript
```csharp
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;

public static class SzeneBauer
{
    public static void Bauen()
    {
        var szene = EditorSceneManager.NewScene(NewSceneSetup.DefaultGameObjects, NewSceneMode.Single);
        var boden = GameObject.CreatePrimitive(PrimitiveType.Plane);
        boden.transform.localScale = new Vector3(5, 1, 5);
        var spieler = GameObject.CreatePrimitive(PrimitiveType.Capsule);
        spieler.name = "Spieler";
        spieler.transform.position = new Vector3(0, 1, 0);
        spieler.AddComponent<Rigidbody>();
        var mat = new Material(Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Standard"));
        mat.color = new Color(0.2f, 0.6f, 1f);
        AssetDatabase.CreateAsset(mat, "Assets/Spieler.mat");
        spieler.GetComponent<Renderer>().sharedMaterial = mat;
        EditorSceneManager.SaveScene(szene, "Assets/Scenes/Haupt.unity");
        EditorBuildSettings.scenes = new[] { new EditorBuildSettingsScene("Assets/Scenes/Haupt.unity", true) };
        Debug.Log("AIRIS: Szene gebaut");
    }
}
```
- Ordner vorher anlegen: `System.IO.Directory.CreateDirectory("Assets/Scenes");`
- Modelle aus Blender: GLB/FBX nach `Assets/Models/` kopieren, dann `AssetDatabase.Refresh();` und mit `AssetDatabase.LoadAssetAtPath<GameObject>("Assets/Models/haus.fbx")` + `PrefabUtility.InstantiatePrefab(...)` platzieren. Blender-FBX: Maßstab 1, Achsen „-Z vorwärts, Y oben“.
- Prefab speichern: `PrefabUtility.SaveAsPrefabAsset(obj, "Assets/Prefabs/Haus.prefab");`

## Lizenz
Unity läuft ohne Fenster nur mit aktiver Lizenz. Meldet das Werkzeug „keine aktive Lizenz“: dem Nutzer sagen, er soll im Unity Hub anmelden und unter Einstellungen → Lizenzen die kostenlose Personal-Lizenz hinzufügen. Bis dahin Skripte/Assets direkt in den Projektordner schreiben.

## Fallen
- Unity 6 (6000.x) nutzt URP – Shader „Universal Render Pipeline/Lit“; ältere Projekte „Standard“.
- `-quit` beendet nach der Methode; Exceptions in der Methode → Exitcode ≠ 0.
- Nie das Projekt öffnen, während der Nutzer es im Unity-Editor offen hat (Sperre „Temp/UnityLockfile“) – dann fragen.
