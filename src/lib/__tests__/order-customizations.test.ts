import { describeCustomizations } from '../order-customizations';

describe('describeCustomizations', () => {
  it('names the question and every answer', () => {
    expect(
      describeCustomizations(
        JSON.stringify([
          {
            customizationId: 'c1',
            customizationName: 'Extra Meat',
            optionIds: ['o1', 'o2'],
            optionNames: ['Chicken', 'Goat'],
          },
          {
            customizationId: 'c2',
            customizationName: 'Note',
            optionIds: [],
            optionNames: [],
            textValue: 'No onions',
          },
        ])
      )
    ).toEqual(['Extra Meat: Chicken, Goat', 'Note: No onions']);
  });

  // "None" is stored as `[]`, two characters long, which used to count as some.
  it.each(['[]', '', 'not json', '{}', 'null'])(
    'finds nothing in %p',
    stored => {
      expect(describeCustomizations(stored)).toEqual([]);
    }
  );
});
