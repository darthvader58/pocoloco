/** What kind of news it is, from the most to the least important. */
export const MOODS = ['question', 'trouble', 'hot', 'calm', 'done'] as const;
export type Mood = typeof MOODS[number];
/** `id` tells what the news is about. Newer news about the same thing takes the place of older news. */
export interface News { id: string; mood: Mood; text: string }

/** Collects news until Poco has told it. All of it fits in one bubble. */
export class NewsDesk {
  private waiting = new Map<string, News>();

  add(news: readonly News[]): void {
    for (const n of news) { this.waiting.delete(n.id); this.waiting.set(n.id, n); }
  }

  /** Takes back news that has become pointless. */
  drop(pointless: (n: News) => boolean): void {
    for (const n of [...this.waiting.values()]) if (pointless(n)) this.waiting.delete(n.id);
  }

  /** Everything that is new, in one sentence or three. It stays new until `clear`. */
  look(): { mood: Mood; text: string } | null {
    const news = [...this.waiting.values()].sort((a, b) => MOODS.indexOf(a.mood) - MOODS.indexOf(b.mood)), said = [...new Set(news.map(n => n.text))];
    if (!news.length) return null;
    return { mood: news[0]!.mood, text: said.length > 3 ? `${said.slice(0, 2).join(' ')} And ${said.length - 2} more.` : said.join(' ') };
  }

  has(id: string): boolean { return this.waiting.has(id); }

  clear(): void { this.waiting.clear(); }
}
