import { useState } from 'react';
import { applyTheme, readTheme, saveTheme, type Theme } from './theme.ts';

export function ThemeSettings() {
  const [theme, setTheme] = useState<Theme>(() => readTheme());

  function choose(next: Theme) {
    saveTheme(next);
    applyTheme(next);
    setTheme(next);
  }

  return <ThemeSettingsView theme={theme} onChange={choose} />;
}

export function ThemeSettingsView({ theme, onChange }: { theme: Theme; onChange: (theme: Theme) => void }) {
  return (
    <section id="appearance" className="card settings-card settings-card-bar" aria-labelledby="appearance-title">
      <div className="settings-row-text">
        <h2 id="appearance-title" className="h2">
          Appearance
        </h2>
        <span className="t2">Applies on this device.</span>
      </div>
      <div className="seg" role="group" aria-label="Theme">
        <button type="button" aria-pressed={theme === 'light'} onClick={() => onChange('light')}>
          Light
        </button>
        <button type="button" aria-pressed={theme === 'dark'} onClick={() => onChange('dark')}>
          Dark
        </button>
      </div>
    </section>
  );
}
