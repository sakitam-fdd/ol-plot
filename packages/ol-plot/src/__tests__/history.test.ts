import { test, expect } from 'vitest';
import { PlotHistory } from '../core/PlotHistory';

test('coalescing preserves the first undo and latest redo, respecting transactions and capacity', () => {
  const h = new PlotHistory(2, () => {});
  const key = {};
  let value = 0;
  const write = (next: number) => {
    const before = value;
    h.record(
      {
        undo: () => {
          value = before;
        },
        redo: () => {
          value = next;
        },
      },
      key,
      300,
    );
    value = next;
  };
  write(1);
  write(2);
  h.undo();
  expect(value).toBe(0);
  h.redo();
  expect(value).toBe(2);
  h.transaction(() => {
    write(3);
    h.transaction(() => write(4));
  });
  write(5);
  h.undo();
  expect(value).toBe(4);
  h.undo();
  expect(value).toBe(2);
  expect(h.undo()).toBe(false);
  write(6);
  expect(h.canRedo()).toBe(false);
  h.clear();
  expect(h.canUndo()).toBe(false);
});

test('explicit edits isolate nested actions and retain redo on cancellation', () => {
  const h = new PlotHistory(2, () => {});
  let n = 0;
  function add() {
    h.record({
      undo: () => {
        n--;
      },
      redo: () => {
        n++;
      },
    });
    n++;
  }
  add();
  h.undo();
  expect(h.beginEdit()).toBe(true);
  expect(h.beginEdit()).toBe(false);
  h.transaction(() => {
    add();
    add();
  });
  expect(h.redo()).toBe(false);
  expect(h.cancelEdit()).toBe(true);
  expect(n).toBe(0);
  expect(h.redo()).toBe(true);
  h.beginEdit();
  add();
  add();
  h.commitEdit();
  expect(n).toBe(3);
  h.undo();
  expect(n).toBe(1);
  h.redo();
  expect(n).toBe(3);
  expect(h.cancelEdit()).toBe(false);
});
