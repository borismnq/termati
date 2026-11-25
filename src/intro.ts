// Stub: replaced by the winning intro design (see docs/contracts.md, "Intro").
export interface IntroPalette {
  bg: string;
  surface: string;
  accent: string;
  cyan: string;
  ice: string;
  fg: string;
  muted: string;
}

export function playIntro(root: HTMLElement, _palette: IntroPalette): Promise<void> {
  void root;
  return Promise.resolve();
}
