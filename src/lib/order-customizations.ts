import type { SelectedCustomization } from '@/types';

/**
 * The choices on an ordered dish, as "Pepper Level: Hot".
 *
 * `OrderItem.customizations` is JSON in a text column. Testing the raw string
 * for a length calls every dish customised, because "none" is stored as `[]`.
 */
export function describeCustomizations(json: string): string[] {
  let selections: SelectedCustomization[];
  try {
    const parsed: unknown = JSON.parse(json || '[]');
    selections = Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }

  return selections.flatMap(({ customizationName, optionNames, textValue }) => {
    const chosen = [...(optionNames ?? []), ...(textValue ? [textValue] : [])];
    if (chosen.length === 0) return [];
    const choices = chosen.join(', ');
    return [customizationName ? `${customizationName}: ${choices}` : choices];
  });
}
