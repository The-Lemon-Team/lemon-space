import { DOCUMENT } from '@angular/common';
import { Injectable, computed, inject, signal } from '@angular/core';
import {
  ThemeMode,
  ThemePaletteId,
  ThemeState,
  applyThemeToDocument,
  loadThemeState,
  saveThemeState,
} from '@lemon/themes';

@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly document = inject(DOCUMENT);

  readonly state = signal<ThemeState>(this.loadInitialState());
  readonly mode = computed<ThemeMode>(() => this.state().mode);
  readonly palette = computed<ThemePaletteId>(() => this.state().palette);
  readonly isDark = computed<boolean>(() => this.state().mode === 'dark');

  constructor() {
    this.apply(this.state());
  }

  toggleMode(): void {
    const cur = this.state();
    this.setState({
      ...cur,
      mode: cur.mode === 'dark' ? 'light' : 'dark',
    });
  }

  togglePalette(): void {
    const cur = this.state();
    this.setState({
      ...cur,
      palette: cur.palette === 'atom' ? 'slate' : 'atom',
    });
  }

  setState(next: ThemeState): void {
    this.state.set(next);
    this.apply(next);
    saveThemeState(next);
  }

  private apply(state: ThemeState): void {
    applyThemeToDocument(state, this.document);
  }

  private loadInitialState(): ThemeState {
    const base = loadThemeState({
      defaultPalette: 'atom',
      defaultMode: 'dark',
      respectSystemMode: false,
    });
    const params = new URLSearchParams(this.document.defaultView?.location?.search ?? '');
    const fromTheme = params.get('theme');
    const fromPalette = params.get('palette');

    let palette: ThemePaletteId = base.palette;
    let mode: ThemeMode = base.mode;
    if (fromPalette === 'atom' || fromPalette === 'slate') {
      palette = fromPalette;
    }
    if (fromTheme === 'dark' || fromTheme === 'light') {
      mode = fromTheme;
    }
    return { palette, mode };
  }
}
