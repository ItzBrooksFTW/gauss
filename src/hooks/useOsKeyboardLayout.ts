import { useEffect, useMemo, useState } from 'react';

export type LayoutOverride = 'auto' | 'uk' | 'us' | 'de' | 'fr' | 'nordic' | 'jp';

type DetectedLayoutId =
  | 'uk'
  | 'us'
  | 'jp'
  | 'de'
  | 'ch'
  | 'hu'
  | 'cs'
  | 'sk'
  | 'hr'
  | 'fr'
  | 'be'
  | 'sv'
  | 'no'
  | 'da'
  | 'es'
  | 'pt'
  | 'it'
  | 'tr'
  | 'ru';

interface NavigatorKeyboard {
  getLayoutMap?: () => Promise<Map<string, string>>;
  addEventListener?: (type: 'layoutchange', listener: () => void) => void;
  removeEventListener?: (type: 'layoutchange', listener: () => void) => void;
}

const PRESET_MAPS: Record<Exclude<LayoutOverride, 'auto'>, Record<string, string>> = {
  uk: {
    Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']',
    Semicolon: ';', Quote: "'", Backslash: '#', IntlBackslash: '\\',
    Comma: ',', Period: '.', Slash: '/',
  },
  us: {
    Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']',
    Semicolon: ';', Quote: "'", Backslash: '\\', IntlBackslash: '\\',
    Comma: ',', Period: '.', Slash: '/',
  },
  de: {
    Backquote: '^', KeyY: 'Z', KeyZ: 'Y', Minus: 'ß', Equal: '´',
    BracketLeft: 'Ü', BracketRight: '+', Semicolon: 'Ö', Quote: 'Ä',
    Backslash: '#', IntlBackslash: '<', Comma: ',', Period: '.', Slash: '-',
  },
  fr: {
    Backquote: '²', Digit1: '&', Digit2: 'é', Digit3: '"', Digit4: "'", Digit5: '(',
    Digit6: '-', Digit7: 'è', Digit8: '_', Digit9: 'ç', Digit0: 'à',
    KeyQ: 'A', KeyW: 'Z', KeyA: 'Q', KeyZ: 'W', KeyM: ',',
    Semicolon: 'M', Quote: 'Ù', BracketLeft: '^', BracketRight: '$',
    Backslash: '*', IntlBackslash: '<', Comma: ';', Period: ':', Slash: '!',
    Minus: ')', Equal: '=',
  },
  nordic: {
    Backquote: '§', Minus: '+', Equal: '´', BracketLeft: 'Å', BracketRight: '¨',
    Semicolon: 'Ö', Quote: 'Ä', Backslash: "'", IntlBackslash: '<',
    Comma: ',', Period: '.', Slash: '-',
  },
  jp: {
    Backquote: '半/全', Minus: '-', Equal: '^', IntlYen: '¥',
    BracketLeft: '@', BracketRight: '[', Semicolon: ';', Quote: ':',
    Backslash: ']', Comma: ',', Period: '.', Slash: '/', IntlRo: '\\',
  },
};

const SHIFTED_TABLES: Record<DetectedLayoutId, Record<string, string>> = {
  uk: {
    Backquote: '¬', Digit1: '!', Digit2: '"', Digit3: '£', Digit4: '$', Digit5: '%',
    Digit6: '^', Digit7: '&', Digit8: '*', Digit9: '(', Digit0: ')',
    Minus: '_', Equal: '+', BracketLeft: '{', BracketRight: '}',
    Semicolon: ':', Quote: '@', Backslash: '~', IntlBackslash: '|',
    Comma: '<', Period: '>', Slash: '?',
  },
  us: {
    Backquote: '~', Digit1: '!', Digit2: '@', Digit3: '#', Digit4: '$', Digit5: '%',
    Digit6: '^', Digit7: '&', Digit8: '*', Digit9: '(', Digit0: ')',
    Minus: '_', Equal: '+', BracketLeft: '{', BracketRight: '}',
    Semicolon: ':', Quote: '"', Backslash: '|', IntlBackslash: '|',
    Comma: '<', Period: '>', Slash: '?',
  },
  jp: {
    Digit1: '!', Digit2: '"', Digit3: '#', Digit4: '$', Digit5: '%',
    Digit6: '&', Digit7: "'", Digit8: '(', Digit9: ')',
    Minus: '=', Equal: '~', IntlYen: '|', BracketLeft: '`', BracketRight: '{',
    Semicolon: '+', Quote: '*', Backslash: '}', Comma: '<', Period: '>',
    Slash: '?', IntlRo: '_',
  },
  de: {
    Backquote: '°', Digit1: '!', Digit2: '"', Digit3: '§', Digit4: '$', Digit5: '%',
    Digit6: '&', Digit7: '/', Digit8: '(', Digit9: ')', Digit0: '=',
    Minus: '?', Equal: '`', BracketRight: '*', Backslash: "'", IntlBackslash: '>',
    Comma: ';', Period: ':', Slash: '_',
  },
  ch: {
    Backquote: '°', Digit1: '+', Digit2: '"', Digit3: '*', Digit4: 'ç', Digit5: '%',
    Digit6: '&', Digit7: '/', Digit8: '(', Digit9: ')', Digit0: '=',
    Minus: '?', Equal: '`', BracketLeft: 'è', BracketRight: '!', Semicolon: 'é',
    Quote: 'à', Backslash: '£', IntlBackslash: '>', Comma: ';', Period: ':', Slash: '_',
  },
  hu: {
    Backquote: '§', Digit1: "'", Digit2: '"', Digit3: '+', Digit4: '!', Digit5: '%',
    Digit6: '/', Digit7: '=', Digit8: '(', Digit9: ')',
    Comma: '?', Period: ':', Slash: '_',
  },
  cs: {
    Backquote: '°', Digit1: '1', Digit2: '2', Digit3: '3', Digit4: '4', Digit5: '5',
    Digit6: '6', Digit7: '7', Digit8: '8', Digit9: '9', Digit0: '0',
    Minus: '%', Equal: 'ˇ', BracketLeft: '/', BracketRight: '(', Semicolon: '"',
    Quote: '!', Backslash: "'", IntlBackslash: '|', Comma: '?', Period: ':', Slash: '_',
  },
  sk: {
    Backquote: '°', Digit1: '1', Digit2: '2', Digit3: '3', Digit4: '4', Digit5: '5',
    Digit6: '6', Digit7: '7', Digit8: '8', Digit9: '9', Digit0: '0',
    Minus: '%', Equal: 'ˇ', BracketLeft: '/', BracketRight: '(', Semicolon: '"',
    Quote: '!', Backslash: "'", IntlBackslash: '|', Comma: '?', Period: ':', Slash: '_',
  },
  hr: {
    Backquote: '¨', Digit1: '!', Digit2: '"', Digit3: '#', Digit4: '$', Digit5: '%',
    Digit6: '&', Digit7: '/', Digit8: '(', Digit9: ')', Digit0: '=',
    Minus: '?', Equal: '*', IntlBackslash: '>', Comma: ';', Period: ':', Slash: '_',
  },
  fr: {
    Digit1: '1', Digit2: '2', Digit3: '3', Digit4: '4', Digit5: '5',
    Digit6: '6', Digit7: '7', Digit8: '8', Digit9: '9', Digit0: '0',
    Minus: '°', Equal: '+', BracketLeft: '¨', BracketRight: '£', Quote: '%',
    Backslash: 'µ', IntlBackslash: '>', KeyM: '?', Comma: '.', Period: '/', Slash: '§',
  },
  be: {
    Backquote: '³', Digit1: '1', Digit2: '2', Digit3: '3', Digit4: '4', Digit5: '5',
    Digit6: '6', Digit7: '7', Digit8: '8', Digit9: '9', Digit0: '0',
    Minus: '°', Equal: '_', BracketLeft: '¨', BracketRight: '*', Quote: '%',
    Backslash: '£', IntlBackslash: '>', KeyM: '?', Comma: '.', Period: '/', Slash: '+',
  },
  sv: {
    Backquote: '½', Digit1: '!', Digit2: '"', Digit3: '#', Digit4: '¤', Digit5: '%',
    Digit6: '&', Digit7: '/', Digit8: '(', Digit9: ')', Digit0: '=',
    Minus: '?', Equal: '`', BracketRight: '^', Backslash: '*', IntlBackslash: '>',
    Comma: ';', Period: ':', Slash: '_',
  },
  no: {
    Backquote: '§', Digit1: '!', Digit2: '"', Digit3: '#', Digit4: '¤', Digit5: '%',
    Digit6: '&', Digit7: '/', Digit8: '(', Digit9: ')', Digit0: '=',
    Minus: '?', Equal: '`', BracketRight: '^', Backslash: '*', IntlBackslash: '>',
    Comma: ';', Period: ':', Slash: '_',
  },
  da: {
    Backquote: '§', Digit1: '!', Digit2: '"', Digit3: '#', Digit4: '¤', Digit5: '%',
    Digit6: '&', Digit7: '/', Digit8: '(', Digit9: ')', Digit0: '=',
    Minus: '?', Equal: '`', BracketRight: '^', Backslash: '*', IntlBackslash: '>',
    Comma: ';', Period: ':', Slash: '_',
  },
  es: {
    Backquote: 'ª', Digit1: '!', Digit2: '"', Digit3: '·', Digit4: '$', Digit5: '%',
    Digit6: '&', Digit7: '/', Digit8: '(', Digit9: ')', Digit0: '=',
    Minus: '?', Equal: '¿', BracketLeft: '^', BracketRight: '*', Quote: '¨',
    IntlBackslash: '>', Comma: ';', Period: ':', Slash: '_',
  },
  pt: {
    Backquote: '|', Digit1: '!', Digit2: '"', Digit3: '#', Digit4: '$', Digit5: '%',
    Digit6: '&', Digit7: '/', Digit8: '(', Digit9: ')', Digit0: '=',
    Minus: '?', Equal: '»', BracketLeft: '*', BracketRight: '`', Quote: 'ª',
    Backslash: '^', IntlBackslash: '>', Comma: ';', Period: ':', Slash: '_',
  },
  it: {
    Backquote: '|', Digit1: '!', Digit2: '"', Digit3: '£', Digit4: '$', Digit5: '%',
    Digit6: '&', Digit7: '/', Digit8: '(', Digit9: ')', Digit0: '=',
    Minus: '?', Equal: '^', BracketLeft: 'é', BracketRight: '*', Semicolon: 'ç',
    Quote: '°', Backslash: '§', IntlBackslash: '>', Comma: ';', Period: ':', Slash: '_',
  },
  tr: {
    Backquote: 'é', Digit1: '!', Digit2: "'", Digit3: '^', Digit4: '+', Digit5: '%',
    Digit6: '&', Digit7: '/', Digit8: '(', Digit9: ')', Digit0: '=',
    Minus: '?', Equal: '_', Backslash: ';', IntlBackslash: '>', Comma: ';', Period: ':', Slash: ':',
  },
  ru: {
    Digit1: '!', Digit2: '"', Digit3: '№', Digit4: ';', Digit5: '%',
    Digit6: ':', Digit7: '?', Digit8: '*', Digit9: '(', Digit0: ')',
    Minus: '_', Equal: '+', Slash: ',',
  },
};

const DETECTED_LABELS: Record<DetectedLayoutId, string> = {
  uk: 'OS: UK (QWERTY)',
  us: 'OS: US (QWERTY)',
  jp: 'OS: Japanese (JIS)',
  de: 'OS: German (QWERTZ)',
  ch: 'OS: Swiss',
  hu: 'OS: Hungarian',
  cs: 'OS: Czech',
  sk: 'OS: Slovak',
  hr: 'OS: Croatian / SI',
  fr: 'OS: French (AZERTY)',
  be: 'OS: Belgian (AZERTY)',
  sv: 'OS: Swedish / FI',
  no: 'OS: Norwegian',
  da: 'OS: Danish',
  es: 'OS: Spanish',
  pt: 'OS: Portuguese',
  it: 'OS: Italian',
  tr: 'OS: Turkish Q',
  ru: 'OS: Russian',
};

export interface OsLayoutState {
  layoutMap: Map<string, string>;
  shiftedMap: Map<string, string>;
  detectedName: string;
  apiSupported: boolean;
  override: LayoutOverride;
  setOverride: (o: LayoutOverride) => void;
}

function physicalFallbackId(physicalLayout: 'iso' | 'ansi' | 'jis'): 'uk' | 'us' | 'jp' {
  if (physicalLayout === 'jis') return 'jp';
  if (physicalLayout === 'ansi') return 'us';
  return 'uk';
}

function detectLayoutId(
  map: Map<string, string>,
  fallbackPhysical: 'iso' | 'ansi' | 'jis'
): DetectedLayoutId {
  const q = map.get('KeyQ')?.toLowerCase();
  const y = map.get('KeyY')?.toLowerCase();
  const bq = map.get('Backquote');
  const d2 = map.get('Digit2');
  const eq = map.get('Equal');
  const bl = map.get('BracketLeft')?.toLowerCase();
  const semi = map.get('Semicolon')?.toLowerCase();
  const quote = map.get('Quote')?.toLowerCase();
  const bs = map.get('Backslash')?.toLowerCase();
  const minus = map.get('Minus')?.toLowerCase();
  const yen = map.get('IntlYen');

  if (q === 'й') return 'ru';
  if (q === 'a') return bs === 'µ' ? 'be' : 'fr';
  if (d2 === 'ě') return 'cs';
  if (d2 === 'ľ') return 'sk';
  if (bq === '0' && bs === 'ű') return 'hu';
  if ((eq === '^' && bl === '@') || yen === '¥') return 'jp';
  if (y === 'z') {
    if (bs === '$') return 'ch';
    if (semi === 'č' || bl === 'š') return 'hr';
    return 'de';
  }
  if (bl === 'å') {
    if (semi === 'ø') return 'no';
    if (semi === 'æ') return 'da';
    return 'sv';
  }
  if (semi === 'ñ') return 'es';
  if (semi === 'ò' && quote === 'à') return 'it';
  if (semi === 'ç' && minus === "'") return 'pt';
  if (bl === 'ğ' && semi === 'ş') return 'tr';
  if (bs === '#' && quote === "'") return 'uk';
  if (bs === '\\') return 'us';
  return physicalFallbackId(fallbackPhysical);
}

function guessLayoutLabel(map: Map<string, string>, id: DetectedLayoutId): string {
  const q = map.get('KeyQ')?.toUpperCase();
  if (q === "'" || q === '"') return 'OS: Dvorak';
  if (map.get('KeyE')?.toUpperCase() === 'F' && map.get('KeyR')?.toUpperCase() === 'P') {
    return 'OS: Colemak';
  }
  return DETECTED_LABELS[id];
}

/**
 * Reads the live keyboard layout assigned in the user's OS via the W3C
 * Keyboard Map API (`navigator.keyboard.getLayoutMap()`) and updates
 * automatically on `layoutchange`, with optional manual override and
 * live shifted-glyph detection.
 */
export function useOsKeyboardLayout(
  fallbackPhysicalLayout: 'iso' | 'ansi' | 'jis' = 'iso'
): OsLayoutState {
  const [override, setOverride] = useState<LayoutOverride>('auto');
  const [osMap, setOsMap] = useState<Map<string, string>>(new Map());
  const [learnedShifted, setLearnedShifted] = useState<Record<string, string>>({});
  const [apiSupported, setApiSupported] = useState(false);

  useEffect(() => {
    const kb = (navigator as unknown as { keyboard?: NavigatorKeyboard }).keyboard;
    if (!kb?.getLayoutMap) {
      setApiSupported(false);
      return;
    }
    setApiSupported(true);

    let cancelled = false;
    const load = async () => {
      try {
        const m = await kb.getLayoutMap!();
        if (!cancelled) {
          setOsMap(new Map(m.entries()));
          setLearnedShifted({});
        }
      } catch {
        // Ignore if denied/unavailable in non-top-level context
      }
    };
    load();

    const onChange = () => {
      void load();
    };
    kb.addEventListener?.('layoutchange', onChange);
    return () => {
      cancelled = true;
      kb.removeEventListener?.('layoutchange', onChange);
    };
  }, []);

  // Dynamically learn exact OS shifted glyphs if the user presses Shift+Key on any uncommon layout
  useEffect(() => {
    if (override !== 'auto') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
      if (!e.code || e.key.length !== 1) return;
      const base = osMap.get(e.code);
      // Skip plain letter case-changes (e.g. 'a' -> 'A', 'ö' -> 'Ö')
      if (base && base.toUpperCase() === e.key.toUpperCase()) return;
      setLearnedShifted((prev) => (prev[e.code] === e.key ? prev : { ...prev, [e.code]: e.key }));
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [override, osMap]);

  return useMemo<OsLayoutState>(() => {
    if (override !== 'auto') {
      const shiftedKey: DetectedLayoutId = override === 'nordic' ? 'sv' : override;
      return {
        layoutMap: new Map<string, string>(Object.entries(PRESET_MAPS[override])),
        shiftedMap: new Map<string, string>(Object.entries(SHIFTED_TABLES[shiftedKey])),
        detectedName: `Manual: ${override.toUpperCase()}`,
        apiSupported,
        override,
        setOverride,
      };
    }

    const fallbackId = physicalFallbackId(fallbackPhysicalLayout);
    const detectedId: DetectedLayoutId =
      osMap.size > 0 ? detectLayoutId(osMap, fallbackPhysicalLayout) : fallbackId;
    const mergedShifted = new Map<string, string>(Object.entries(SHIFTED_TABLES[detectedId]));
    for (const [code, ch] of Object.entries(learnedShifted)) {
      mergedShifted.set(code, ch);
    }

    const effectiveMap =
      osMap.size > 0 ? osMap : new Map<string, string>(Object.entries(PRESET_MAPS[fallbackId]));
    const fallbackName =
      fallbackId === 'jp' ? 'JIS (Default)' : fallbackId === 'us' ? 'US (Default)' : 'UK (Default)';

    return {
      layoutMap: effectiveMap,
      shiftedMap: mergedShifted,
      detectedName: osMap.size > 0 ? guessLayoutLabel(osMap, detectedId) : fallbackName,
      apiSupported,
      override,
      setOverride,
    };
  }, [override, osMap, learnedShifted, apiSupported, fallbackPhysicalLayout]);
}
