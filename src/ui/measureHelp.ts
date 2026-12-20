import { icon } from './icons';
export type HelpTopicId =
  | 'opening'
  | 'doorIntrusion'
  | 'hingeDepth'
  | 'pipeLowestH'
  | 'valveRadius'
  | 'tierSplitH';

interface HelpTopic {
  title: string;
  tip: string;
  svg: string;
}

export const HELP_TOPICS: Record<HelpTopicId, HelpTopic> = {
  opening: {
    title: 'Measure the opening, not the inside',
    tip: 'Measure the gap you’d push the item through, between the wooden frame edges. It’s usually 1–2" smaller than the inside.',
    svg: `<svg viewBox="0 0 120 72" width="120" height="72" aria-hidden="true">
      <rect x="6" y="6" width="108" height="60" fill="#f2ede5" stroke="#a99f92" stroke-width="1.5"/>
      <rect x="18" y="14" width="84" height="44" fill="#fff" stroke="#b4532f" stroke-width="2" stroke-dasharray="3,2"/>
      <line x1="20" y1="36" x2="100" y2="36" stroke="#b4532f" stroke-width="1.5"/>
      <text x="60" y="33" text-anchor="middle" font-size="9" font-weight="700" fill="#b4532f">Opening W</text>
      <line x1="88" y1="16" x2="88" y2="56" stroke="#b4532f" stroke-width="1.5"/>
      <text x="84" y="51" text-anchor="end" font-size="8" font-weight="700" fill="#b4532f">H</text>
    </svg>`,
  },
  doorIntrusion: {
    title: 'How far the open door sticks in',
    tip: 'Open the door to 90° and measure how far the door edge or handle sticks into the pull-out path (typically 0.5–1.5").',
    svg: `<svg viewBox="0 0 120 72" width="120" height="72" aria-hidden="true">
      <rect x="10" y="8" width="100" height="40" fill="#f2ede5" stroke="#7b7166" stroke-width="1.5"/>
      <rect x="10" y="48" width="10" height="20" fill="#b4532f" opacity="0.75"/>
      <line x1="20" y1="56" x2="110" y2="56" stroke="#5e5549" stroke-dasharray="3,2"/>
      <text x="64" y="65" text-anchor="middle" font-size="9" fill="#b4532f" font-weight="700">Open door thickness</text>
    </svg>`,
  },
  hingeDepth: {
    title: 'How far the hinges stick out',
    tip: 'Measure how far the cup hinge protrudes inward from the cabinet frame on each side (usually 0.5–1").',
    svg: `<svg viewBox="0 0 120 72" width="120" height="72" aria-hidden="true">
      <rect x="10" y="10" width="100" height="52" fill="#f2ede5" stroke="#7b7166" stroke-width="1.5"/>
      <rect x="10" y="20" width="16" height="12" fill="#b4532f" opacity="0.8"/>
      <rect x="10" y="42" width="16" height="12" fill="#b4532f" opacity="0.8"/>
      <text x="32" y="30" font-size="9" font-weight="700" fill="#b4532f">Hinge protrudes</text>
      <text x="32" y="42" font-size="9" fill="#5e5549">into clear width</text>
    </svg>`,
  },
  pipeLowestH: {
    title: 'Lowest point of the pipe',
    tip: 'Measure from the cabinet floor straight up to the lowest point of the curved P-trap or drain pipe.',
    svg: `<svg viewBox="0 0 120 72" width="120" height="72" aria-hidden="true">
      <rect x="10" y="6" width="100" height="58" fill="#f2ede5" stroke="#7b7166" stroke-width="1.5"/>
      <path d="M56 6 V30 C56 42 74 42 74 30 V22 H92" fill="none" stroke="#5e5549" stroke-width="7"/>
      <line x1="65" y1="39" x2="65" y2="64" stroke="#b4532f" stroke-width="2"/>
      <text x="48" y="55" text-anchor="end" font-size="9" font-weight="700" fill="#b4532f">Lowest H</text>
    </svg>`,
  },
  valveRadius: {
    title: 'Room to reach the water shutoff',
    tip: 'Space around the shutoff valve knob needed to reach in and turn water off in an emergency (usually 1.5–2").',
    svg: `<svg viewBox="0 0 120 72" width="120" height="72" aria-hidden="true">
      <rect x="10" y="8" width="100" height="56" fill="#f2ede5" stroke="#7b7166" stroke-width="1.5"/>
      <circle cx="60" cy="36" r="18" fill="rgba(180,83,47,0.12)" stroke="#b4532f" stroke-width="1.5" stroke-dasharray="3,2"/>
      <circle cx="60" cy="36" r="5" fill="#b4532f"/>
      <line x1="60" y1="36" x2="78" y2="36" stroke="#b4532f" stroke-width="1.5"/>
      <text x="60" y="60" text-anchor="middle" font-size="9" font-weight="700" fill="#b4532f">Hand clearance r</text>
    </svg>`,
  },
  tierSplitH: {
    title: 'Where the top shelf starts',
    tip: 'Height from the floor to where the narrower top basket begins. Pipes above this height clear the wide bottom tier.',
    svg: `<svg viewBox="0 0 120 72" width="120" height="72" aria-hidden="true">
      <rect x="18" y="40" width="76" height="24" fill="rgba(180,83,47,0.18)" stroke="#b4532f" stroke-width="1.5"/>
      <rect x="18" y="14" width="38" height="26" fill="rgba(180,83,47,0.18)" stroke="#b4532f" stroke-width="1.5"/>
      <circle cx="78" cy="26" r="8" fill="#d8cfc2" stroke="#5e5549" stroke-width="1.5"/>
      <line x1="102" y1="40" x2="102" y2="64" stroke="#b4532f" stroke-width="1.5"/>
      <text x="106" y="55" font-size="8" font-weight="700" fill="#b4532f">Split H</text>
    </svg>`,
  },
};

export function renderHelpButton(topic: HelpTopicId, label: string): string {
  return `<button type="button" class="help-btn" data-help="${topic}" aria-label="How to measure ${label}" title="Where to measure">${icon('help', 15)}</button>`;
}
