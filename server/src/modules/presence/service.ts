export class Presence {
  private connected = new Set<string>();
  private subscribers = new Set<{
    write: (online: number) => void;
    close: () => void;
  }>();
  private timer?: ReturnType<typeof setTimeout>;
  add(id: string) {
    const before = this.count;
    this.connected.add(id);
    if (before !== this.count) this.publish();
  }
  remove(id: string) {
    if (this.connected.delete(id)) this.publish();
  }
  private publish() {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      for (const subscriber of [...this.subscribers])
        subscriber.write(this.count);
    }, 250);
    this.timer.unref();
  }
  subscribe(write: (online: number) => void, close: () => void) {
    const subscriber = { write, close };
    this.subscribers.add(subscriber);
    write(this.count);
    return () => this.subscribers.delete(subscriber);
  }
  get subscriberCount() {
    return this.subscribers.size;
  }
  has(id: string) {
    return this.connected.has(id);
  }
  get count() {
    return this.connected.size;
  }
  clear() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    this.connected.clear();
    for (const subscriber of [...this.subscribers]) subscriber.close();
    this.subscribers.clear();
  }
}
