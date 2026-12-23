import { describeHistory, myShare } from '../rivalry-card';

describe('describeHistory', () => {
  it.each([
    [14, 9, 'You took 14 tiles from Luka. Luka took 9 back.'],
    [9, 14, 'Luka took 14 tiles from you. You took 9 back.'],
    [5, 5, 'You took 5 tiles from Luka. Luka took 5 back.'],
    [1, 0, "You took 1 tile from Luka. Luka hasn't taken any back."],
    [0, 1, "Luka took 1 tile from you. You haven't taken any back."],
    [2, 1, 'You took 2 tiles from Luka. Luka took 1 back.'],
    [0, 0, "You haven't taken any tiles from each other yet."],
    [1200, 0, "You took 1,200 tiles from Luka. Luka hasn't taken any back."],
  ])('%i taken and %i lost', (iTook, theyTook, sentence) => {
    expect(describeHistory('Luka', iTook, theyTook)).toBe(sentence);
  });
});

describe('myShare', () => {
  it('splits the bar by what each has', () => {
    expect(myShare(1, 3)).toBe(0.25);
    expect(myShare(5, 5)).toBe(0.5);
    expect(myShare(7, 0)).toBe(1);
    expect(myShare(0, 7)).toBe(0);
  });

  it('has no split when both have nothing', () => {
    expect(myShare(0, 0)).toBeNull();
  });
});
