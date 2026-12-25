import { keepSame } from '../keepSame';

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe('keepSame', () => {
  const posts = [
    { id: 'a', likes: 1, run: { route: [[14.5, 46.1], [14.6, 46.2]] } },
    { id: 'b', likes: 2, run: null },
  ];

  it('gives back what is shown when nothing changed', () => {
    expect(keepSame(posts, copy(posts))).toBe(posts);
  });

  it('only replaces the post that changed', () => {
    const next = copy(posts);
    next[1].likes = 3;
    const merged = keepSame(posts, next);
    expect(merged).toEqual(next);
    expect(merged[0]).toBe(posts[0]);
    expect(merged[1]).not.toBe(posts[1]);
  });

  it('knows posts by their id when a new one comes on top', () => {
    const merged = keepSame(posts, [{ id: 'new', likes: 0, run: null }, ...copy(posts)]);
    expect(merged.map(({ id }) => id)).toEqual(['new', 'a', 'b']);
    expect(merged[1]).toBe(posts[0]);
    expect(merged[2]).toBe(posts[1]);
  });

  it('notices a changed order, a shorter list and a missing field', () => {
    expect(keepSame(posts, copy([posts[1], posts[0]])).map(({ id }) => id)).toEqual(['b', 'a']);
    expect(keepSame(posts, copy(posts.slice(0, 1)))).toEqual(posts.slice(0, 1));
    expect(keepSame({ a: 1, b: 2 }, { a: 1 })).toEqual({ a: 1 });
    expect(keepSame({ a: 1 }, { a: 1, b: undefined })).toHaveProperty('b');
  });

  it('works on maps and takes the new answer when there was none', () => {
    const shown = new Map([['a', { km: 1 }]]);
    expect(keepSame(shown, new Map([['a', { km: 1 }]]))).toBe(shown);
    expect(keepSame(shown, new Map([['a', { km: 2 }]])).get('a')).toEqual({ km: 2 });
    expect(keepSame(null, posts)).toBe(posts);
    expect(keepSame(posts, null)).toBeNull();
  });
});
