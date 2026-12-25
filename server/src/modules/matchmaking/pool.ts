// Dense indexes provide O(1) insertion/removal and randomized traversal without cloning the queue.
export class RandomPool {
  private items: string[] = [];
  private positions = new Map<string, number>();
  get size() {
    return this.items.length;
  }
  add(id: string) {
    if (this.positions.has(id)) return;
    this.positions.set(id, this.items.length);
    this.items.push(id);
  }
  delete(id: string) {
    const index = this.positions.get(id);
    if (index === undefined) return;
    const last = this.items.pop()!;
    this.positions.delete(id);
    if (index < this.items.length) {
      this.items[index] = last;
      this.positions.set(last, index);
    }
  }
  find(test: (id: string) => boolean, random: (max: number) => number) {
    const length = this.items.length;
    if (!length) return undefined;
    const start = random(length);
    for (let offset = 0; offset < length; offset++) {
      const id = this.items[(start + offset) % length];
      if (id !== undefined && test(id)) return id;
    }
    return undefined;
  }
  *values() {
    yield* this.items;
  }
  clear() {
    this.items = [];
    this.positions.clear();
  }
}
