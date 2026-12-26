/* Course icons: a small set of plain line icons (one colour, no fills). */

export const ICONS: Record<string, { label: string; body: string }> = {
  spark: {
    label: "Spark",
    body: `<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3Z"/><path d="M19 16l.7 1.8 1.8.7-1.8.7L19 21l-.7-1.8-1.8-.7 1.8-.7L19 16Z"/>`,
  },
  bolt: {
    label: "Lightning",
    body: `<path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z"/>`,
  },
  clock: {
    label: "Clock",
    body: `<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>`,
  },
  pen: {
    label: "Pen",
    body: `<path d="M4 20l4.5-1L20 7.5a2.1 2.1 0 0 0-3-3L5.5 16 4 20Z"/><path d="M14.5 6.5l3 3"/>`,
  },
  mail: {
    label: "Envelope",
    body: `<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3.5 7.5l8.5 6 8.5-6"/>`,
  },
  plane: {
    label: "Paper plane",
    body: `<path d="M21 3 3 10.5l7 2.5 2.5 7L21 3Z"/><path d="M10 13l4.5-4.5"/>`,
  },
  video: {
    label: "Video",
    body: `<rect x="3" y="6" width="12" height="12" rx="2"/><path d="M15 10.5 21 7v10l-6-3.5"/>`,
  },
  camera: {
    label: "Camera",
    body: `<path d="M4 7h3l1.5-2h7L17 7h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="3.5"/>`,
  },
  mic: {
    label: "Microphone",
    body: `<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3"/>`,
  },
  layers: {
    label: "Layers",
    body: `<path d="M12 3 3 8l9 5 9-5-9-5Z"/><path d="M3 12l9 5 9-5"/><path d="M3 16l9 5 9-5"/>`,
  },
  code: {
    label: "Code",
    body: `<path d="M8 7 3 12l5 5"/><path d="M16 7l5 5-5 5"/><path d="M13.5 5l-3 14"/>`,
  },
  tag: {
    label: "Price tag",
    body: `<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8Z"/><circle cx="7.5" cy="7.5" r="1.2"/>`,
  },
  chart: {
    label: "Chart",
    body: `<path d="M4 4v16h16"/><path d="M8 16v-5"/><path d="M12 16V8"/><path d="M16 16v-3"/>`,
  },
  compass: {
    label: "Compass",
    body: `<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5 5-2Z"/>`,
  },
  book: {
    label: "Book",
    body: `<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 3H20v14H6.5A2.5 2.5 0 0 0 4 19.5v-14A2.5 2.5 0 0 1 6.5 3Z"/>`,
  },
};

export const ICON_KEYS = Object.keys(ICONS);
export const DEFAULT_ICON = "book";

export function isIcon(name: unknown): name is string {
  return typeof name === "string" && Object.hasOwn(ICONS, name);
}

/** Inline SVG for a course icon. Unknown names fall back to the default. */
export function iconSvg(name: string): string {
  const key = isIcon(name) ? name : DEFAULT_ICON;
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICONS[key].body}</svg>`;
}
