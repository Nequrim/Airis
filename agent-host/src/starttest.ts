// Starttest für alle Systeme (npm run starttest): Server mit allen Modulen laden, lauschen, sofort beenden.
// Fängt Fehler ab, die die Typprüfung nicht sieht – z. B. Import-Zyklen („Cannot access … before initialization“).
process.env.AIRIS_STARTTEST = '1';
process.env.AIRIS_PORT ??= '4399';
await import('./server.js');
