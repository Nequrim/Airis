// Mini-Player der Desktop-Figur – reine Logik.

/** „Spotify.exe“ / „SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify“ / „Chrome“ → kurzer Name. */
export function appName(id: string): string {
  const s = id.split('!').pop()!.replace(/\.exe$/i, '').replace(/^.*[._]/, (m) => (/^[A-Z]/.test(id.split('!').pop()!) ? '' : m));
  return /spotify/i.test(id) ? 'Spotify' : /chrome/i.test(id) ? 'Chrome' : /msedge|edge/i.test(id) ? 'Edge' : /firefox/i.test(id) ? 'Firefox' : /opera/i.test(id) ? 'Opera' : s.slice(0, 30);
}
