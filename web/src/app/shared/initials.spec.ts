import { initials } from './initials';

describe('initials', () => {
  const cases: [string, string][] = [
    ['Lucía Ferreyra', 'LF'],
    ['maría josé pérez', 'MP'],
    ['  Tomás   Rinaldi  ', 'TR'],
    ['Ángela', 'Á'],
    ['', ''],
    ['🚀 Cohete', '🚀C'],
    ['Ana 😀', 'A😀'],
  ];

  for (const [name, expected] of cases) {
    it(`"${name}" da "${expected}"`, () => {
      expect(initials(name)).toBe(expected);
    });
  }
});
