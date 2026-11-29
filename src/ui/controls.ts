import { arrivalRate, serviceMoments, type BasketShape, type ChoiceRule } from '../sim';
import { decimal, duration } from './format';
import { LIMITS, type AppState } from './state';

type Hint = string | ((state: AppState) => string);

interface SliderSpec {
  kind: 'slider';
  id: string;
  label: string;
  min: number;
  max: number;
  step: number;
  read: (state: AppState) => number;
  write: (state: AppState, value: number) => void;
  format: (value: number) => string;
  hint?: Hint;
}

interface SelectSpec {
  kind: 'select';
  id: string;
  label: string;
  options: Array<[value: string, label: string]>;
  read: (state: AppState) => string;
  write: (state: AppState, value: string) => void;
  hint?: Hint;
}

interface ToggleSpec {
  kind: 'toggle';
  id: string;
  label: string;
  read: (state: AppState) => boolean;
  write: (state: AppState, value: boolean) => void;
  hint?: Hint;
}

type Spec = SliderSpec | SelectSpec | ToggleSpec;

interface Group {
  title: string;
  note?: string;
  fields: Spec[];
}

const percent = (value: number) => `${value}%`;
const seconds = (value: number) => `${decimal(value)} s`;

const GROUPS: Group[] = [
  {
    title: 'The shop',
    fields: [
      {
        kind: 'slider',
        id: 'tills',
        label: 'Tills',
        min: LIMITS.tills[0],
        max: LIMITS.tills[1],
        step: 1,
        read: (s) => s.config.tills,
        write: (s, v) => (s.config.tills = v),
        format: String,
      },
      {
        kind: 'slider',
        id: 'load',
        label: 'How busy',
        min: LIMITS.load[0] * 100,
        max: LIMITS.load[1] * 100,
        step: 1,
        read: (s) => Math.round(s.config.load * 100),
        write: (s, v) => (s.config.load = v / 100),
        format: percent,
        hint: (s) =>
          `Share of the cashiers’ time that is spoken for. Here: ${decimal(arrivalRate(s.config) * 60)} shoppers a minute.`,
      },
      {
        kind: 'slider',
        id: 'open',
        label: 'Doors open for',
        min: LIMITS.duration[0] / 60,
        max: LIMITS.duration[1] / 60,
        step: 10,
        read: (s) => s.config.duration / 60,
        write: (s, v) => (s.config.duration = v * 60),
        format: (v) => `${v} min`,
      },
    ],
  },
  {
    title: 'Baskets',
    fields: [
      {
        kind: 'slider',
        id: 'basket',
        label: 'Average basket',
        min: LIMITS.basketMean[0],
        max: LIMITS.basketMean[1],
        step: 1,
        read: (s) => s.config.basketMean,
        write: (s, v) => (s.config.basketMean = v),
        format: (v) => `${v} items`,
      },
      {
        kind: 'select',
        id: 'shape',
        label: 'Mix of baskets',
        options: [
          ['longtail', 'Mostly small, a few huge'],
          ['twokinds', 'Quick trips and weekly shops'],
          ['memoryless', 'Textbook (exponential)'],
        ],
        read: (s) => s.config.basketShape,
        write: (s, v) => (s.config.basketShape = v as BasketShape),
        hint: (s) =>
          s.config.basketShape === 'memoryless'
            ? 'The time at the till is one exponential draw, as queueing formulas assume. The spread below is not used.'
            : '',
      },
      {
        kind: 'slider',
        id: 'spread',
        label: 'Spread of basket sizes',
        min: 0,
        max: LIMITS.basketSpread[1] * 100,
        step: 5,
        read: (s) => Math.round(s.config.basketSpread * 100),
        write: (s, v) => (s.config.basketSpread = v / 100),
        format: (v) => `± ${v}%`,
        hint: 'Standard deviation as a share of the average. At 0 every basket is the same.',
      },
    ],
  },
  {
    title: 'At the till',
    fields: [
      {
        kind: 'slider',
        id: 'scan',
        label: 'Scanning, per item',
        min: LIMITS.scanTime[0],
        max: LIMITS.scanTime[1],
        step: 0.5,
        read: (s) => s.config.scanTime,
        write: (s, v) => (s.config.scanTime = v),
        format: seconds,
      },
      {
        kind: 'slider',
        id: 'pay',
        label: 'Paying',
        min: LIMITS.payTime[0],
        max: LIMITS.payTime[1],
        step: 5,
        read: (s) => s.config.payTime,
        write: (s, v) => (s.config.payTime = v),
        format: seconds,
        hint: (s) => `An average shopper takes ${duration(serviceMoments(s.config).mean)} in all.`,
      },
      {
        kind: 'slider',
        id: 'slow',
        label: 'Hold-ups',
        min: 0,
        max: LIMITS.slowShare[1] * 100,
        step: 1,
        read: (s) => Math.round(s.config.slowShare * 100),
        write: (s, v) => (s.config.slowShare = v / 100),
        format: (v) => (v === 0 ? 'never' : `${v}% of shoppers`),
        hint: 'A price check, a forgotten item, a card that will not read.',
      },
      {
        kind: 'slider',
        id: 'cashiers',
        label: 'Difference between cashiers',
        min: 0,
        max: LIMITS.cashierSpread[1] * 100,
        step: 5,
        read: (s) => Math.round(s.config.cashierSpread * 100),
        write: (s, v) => (s.config.cashierSpread = v / 100),
        format: (v) => `± ${v}%`,
      },
    ],
  },
  {
    title: 'Shoppers facing separate lines',
    note: 'Used by every layout with separate lines, except the two that carry their own rule in the name.',
    fields: [
      {
        kind: 'select',
        id: 'rule',
        label: 'They join',
        options: [
          ['people', 'the line with fewest people'],
          ['items', 'the line with fewest items'],
          ['random', 'any line, without looking'],
        ],
        read: (s) => s.config.choice,
        write: (s, v) => (s.config.choice = v as ChoiceRule),
      },
      {
        kind: 'toggle',
        id: 'switch',
        label: 'Switch lines when another gets shorter',
        read: (s) => s.config.switching,
        write: (s, v) => (s.config.switching = v),
      },
      {
        kind: 'slider',
        id: 'limit',
        label: 'Express and self-checkout limit',
        min: LIMITS.expressLimit[0],
        max: LIMITS.expressLimit[1],
        step: 1,
        read: (s) => s.config.expressLimit,
        write: (s, v) => (s.config.expressLimit = v),
        format: (v) => `${v} items`,
      },
    ],
  },
];

export interface SettingsPanel {
  /** Pushes a state into the inputs, for restores from the URL, presets and resets. */
  sync(state: AppState): void;
}

export function buildSettings(
  root: HTMLElement,
  state: () => AppState,
  onChange: () => void,
): SettingsPanel {
  const syncers: Array<(state: AppState) => void> = [];
  const hintText = (hint: Hint | undefined, current: AppState) =>
    typeof hint === 'function' ? hint(current) : (hint ?? '');

  for (const group of GROUPS) {
    const fieldset = document.createElement('fieldset');
    const legend = document.createElement('legend');
    legend.textContent = group.title;
    fieldset.append(legend);
    if (group.note) {
      const note = document.createElement('p');
      note.className = 'field-hint group-note';
      note.textContent = group.note;
      fieldset.append(note);
    }

    for (const spec of group.fields) {
      const id = `setting-${spec.id}`;
      const field = document.createElement('div');
      field.className = `field field-${spec.kind}`;

      const label = document.createElement('label');
      label.className = 'field-label';
      label.htmlFor = id;
      label.textContent = spec.label;

      const hint = document.createElement('p');
      hint.className = 'field-hint';
      const paintHint = (current: AppState) => {
        hint.textContent = hintText(spec.hint, current);
        hint.hidden = hint.textContent === '';
      };

      if (spec.kind === 'slider') {
        const output = document.createElement('output');
        output.htmlFor = id;
        const input = document.createElement('input');
        input.type = 'range';
        input.id = id;
        input.min = String(spec.min);
        input.max = String(spec.max);
        input.step = String(spec.step);

        const paint = (current: AppState) => {
          const value = Number(input.value);
          output.textContent = spec.format(value);
          input.style.setProperty(
            '--fill',
            `${((value - spec.min) / (spec.max - spec.min)) * 100}%`,
          );
          paintHint(current);
        };
        input.addEventListener('input', () => {
          spec.write(state(), Number(input.value));
          onChange();
        });
        field.append(label, output, input);
        syncers.push((current) => {
          input.value = String(Math.round(spec.read(current) * 100) / 100);
          paint(current);
        });
      } else if (spec.kind === 'select') {
        const select = document.createElement('select');
        select.id = id;
        for (const [value, text] of spec.options) select.add(new Option(text, value));
        select.addEventListener('change', () => {
          spec.write(state(), select.value);
          onChange();
        });
        field.append(label, select);
        syncers.push((current) => {
          select.value = spec.read(current);
          paintHint(current);
        });
      } else {
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.id = id;
        input.addEventListener('change', () => {
          spec.write(state(), input.checked);
          onChange();
        });
        field.append(input, label);
        syncers.push((current) => {
          input.checked = spec.read(current);
          paintHint(current);
        });
      }

      field.append(hint);
      fieldset.append(field);
    }
    root.append(fieldset);
  }

  const panel: SettingsPanel = {
    sync(current) {
      for (const sync of syncers) sync(current);
    },
  };
  panel.sync(state());
  return panel;
}
