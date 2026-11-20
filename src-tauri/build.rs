fn main() {
    // Eigene Befehle der App bekommen Berechtigungen „allow-<befehl>“. Ohne dieses Manifest lehnt Tauri 2 sie für die
    // Figurenseite (entfernte URL http://127.0.0.1:<port>) mit „not allowed by ACL“ ab – gemessen 0.19: auch das alte
    // aktives_fenster lief in der installierten App nie. Freigegeben werden sie nur für das Fenster „begleiter“ (main.rs).
    let attribute = tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&["aktives_fenster", "fenster_stapel", "vollbild_ruecksicht"]),
    );
    tauri_build::try_build(attribute).expect("tauri-build fehlgeschlagen");
}
