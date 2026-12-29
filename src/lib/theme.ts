// Light, dark or dev (the green dark mode): follow the device ("system"), or a choice saved in this browser from Settings.
// The choice lives on <html data-theme>, which globals.css turns into `color-scheme`.

export type Theme = "system" | "light" | "dark" | "dev";

const KEY = "cadent.theme";

/** The browser bar colour: the `bg` token's value in each theme (globals.css). */
export const BAR_COLORS = { light: "#f3f5f1", dark: "#24272b", dev: "#15332a" } as const;

/** A saved or applied choice, or System when there is none. */
const toTheme = (value: string | null | undefined): Theme => (value === "light" || value === "dark" || value === "dev" ? value : "system");

/** The home screen icon: the `action` and `on-action` tokens' light values. Drawn as an image, which can't read CSS tokens; src/app/icon.svg repeats them. */
export const ICON_COLORS = { background: "#17492f", mark: "#ffffff" } as const;

// For System, layout.tsx's `viewport` gives one theme-color per scheme. A choice adds this one
// first in <head>, with no media query, so it wins. React doesn't render it, so hydration leaves it be.
const BAR_ID = "cadent-bar";

/** Runs in <head> before the first paint so a saved choice never flashes the other theme. */
export const APPLY_SAVED_THEME = `try{var t=localStorage.getItem("${KEY}");if(t==="light"||t==="dark"||t==="dev"){document.documentElement.dataset.theme=t;var m=document.createElement("meta");m.name="theme-color";m.id="${BAR_ID}";m.content=${JSON.stringify(BAR_COLORS)}[t];document.head.prepend(m)}}catch(e){}`;

const listeners = new Set<() => void>();

export function subscribeTheme(listener: () => void): () => void {
  // Another tab changed the choice: follow it here too.
  const onStorage = (event: StorageEvent) => {
    if (event.key !== KEY) return;
    applyTheme(toTheme(event.newValue));
    listener();
  };
  listeners.add(listener);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function currentTheme(): Theme {
  return toTheme(document.documentElement.dataset.theme);
}

/** Sets data-theme and the browser bar colour for `theme`, without saving it. */
function applyTheme(theme: Theme): void {
  const root = document.documentElement;
  let bar = document.getElementById(BAR_ID) as HTMLMetaElement | null;
  if (theme === "system") {
    delete root.dataset.theme;
    bar?.remove();
  } else {
    root.dataset.theme = theme;
    if (!bar) {
      bar = Object.assign(document.createElement("meta"), { name: "theme-color", id: BAR_ID });
      document.head.prepend(bar);
    }
    bar.content = BAR_COLORS[theme];
  }
}

export function setTheme(theme: Theme): void {
  applyTheme(theme);
  try {
    if (theme === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, theme);
  } catch {
    // Storage blocked (private browsing): the choice still applies until the page reloads.
  }
  listeners.forEach((listener) => listener());
}
