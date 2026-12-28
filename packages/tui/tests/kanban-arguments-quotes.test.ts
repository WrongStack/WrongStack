import { describe, expect, it } from 'vitest';
import { parseKanbanArgs } from '../src/kanban-arguments.js';

describe('quotes in /kanban arguments', () => {
  it('takes a quote that never closes literally', () => {
    expect(parseKanbanArgs("add Don't drop events --column review")).toEqual({
      kind: 'add',
      title: "Don't drop events",
      column: 'review',
    });
    expect(parseKanbanArgs("create Ersin's board")).toEqual({
      kind: 'create',
      title: "Ersin's board",
    });
    expect(parseKanbanArgs('create 5" screen')).toEqual({ kind: 'create', title: '5" screen' });
    expect(parseKanbanArgs('create a \\" b "')).toMatchObject({ kind: 'create' });
  });

  it('still groups a closed pair and unescapes inside double quotes', () => {
    expect(parseKanbanArgs(`add 'a b' "c \\"d\\" \\\\" --column=review`)).toEqual({
      kind: 'add',
      title: 'a b c "d" \\',
      column: 'review',
    });
    expect(parseKanbanArgs(`add "it's" --column review`)).toMatchObject({
      title: "it's",
      column: 'review',
    });
    // The escaped quote does not close the pair, so the opening one is literal.
    expect(parseKanbanArgs('create "a \\" b')).toMatchObject({ kind: 'create', title: '"a \\" b' });
  });
});
