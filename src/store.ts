// Innstillinger som huskes mellom øktene (localStorage). Lagring kan svikte
// (full, eller slått av); da huskes valget bare ikke, og ingenting feiler.
export const store = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string): void {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* ikke kritisk */
    }
  },
  remove(key: string): void {
    try {
      localStorage.removeItem(key);
    } catch {
      /* ikke kritisk */
    }
  },
  /** JSON-verdi, eller `fallback` hvis den mangler eller er ødelagt. */
  json<T>(key: string, fallback: T): T {
    const raw = this.get(key);
    if (!raw) return fallback;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  },
};
