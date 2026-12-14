const KEY = 'eiland.buildFilm';

/** Bouwfilmpjes aan of uit, per apparaat bewaard. Standaard aan. */
export function loadBuildFilm(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

export function saveBuildFilm(on: boolean) {
  try {
    if (on) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, 'off');
  } catch {
    // Geen opslag (privévenster): dan alleen voor nu.
  }
}
