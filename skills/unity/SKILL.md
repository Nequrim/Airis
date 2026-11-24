---
name: unity
description: "Use for Unity projects: build complete game maps and games LIVE in the open Unity editor via mcp__unity__* (scenes, terrain, GameObjects, C# scripts, console, play mode, screenshots, builds), or headless with C# editor scripts in batch mode; Windows/Linux/WebGL builds."
---

# Unity

## A) Editor offen (mcp__airis__unity_bauen vorhanden) – IMMER bevorzugen
Der Nutzer schaut live zu. Das Grundgerüst legt AIRIS selbst an: `Assets/Scenes/Main.unity` mit Main Camera + Directional Light, Ordner, Build-Einstellungen. Nicht neu anlegen, keine zweite Kamera und kein zweites Licht.

Ein Paket = **ein Bau-Skript**, sichtbar im Editor ausgeführt:
```csharp
// Assets/Editor/Bau/InselBauer.cs
using UnityEditor; using UnityEditor.SceneManagement; using UnityEngine;
public static class InselBauer {
    [MenuItem("AIRIS/Bau/Insel")]
    public static void Bauen() {
        var alt = GameObject.Find("Insel"); if (alt) Object.DestroyImmediate(alt);   // wiederholbar, nichts doppelt
        var wurzel = new GameObject("Insel");
        var boden = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
        boden.name = "Boden"; boden.transform.SetParent(wurzel.transform);
        boden.transform.localScale = new Vector3(60, 1, 60);
        // … weitere Objekte, Materialien (new Material(Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Standard")))
        EditorSceneManager.MarkSceneDirty(wurzel.scene); EditorSceneManager.SaveOpenScenes();
    }
}
```
1. Mit Write anlegen, dann `mcp__airis__unity_bauen` (datei: Assets/Editor/Bau/InselBauer.cs). AIRIS liest es ein, wartet aufs Kompilieren, ruft den Menüeintrag auf und meldet Konsolenfehler und die Objekte der Szene.
2. Bei Fehlern das Skript korrigieren und erneut aufrufen.
3. Laufzeit-Logik (Spieler, Sammeln, UI) als `Assets/Scripts/*.cs` (MonoBehaviour). Das Bau-Skript hängt sie an: `obj.AddComponent<Spieler>()`, nachdem `unity_bauen` sie kompiliert hat.
4. Ansehen: `mcp__unity__manage_camera` action=screenshot, `mcp__unity__find_gameobjects`. Play-Test: `mcp__unity__manage_editor` play/stop + `read_console`.
5. Tests: EditMode-Tests unter `Assets/Tests/EditMode` (mit .asmdef), `run_tests`. Build: `mcp__unity__manage_build`.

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
