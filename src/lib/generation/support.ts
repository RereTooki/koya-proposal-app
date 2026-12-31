/**
 * Decides whether another call detail states the same claim as a sentence in the proposal.
 *
 * Sharing a word or an amount is not enough. The two sentences must say the same thing in the
 * same order. Only grammar words may differ. So a request ("asked for a guarantee"), a denial
 * ("not"), a hedge ("might") or a missing limit ("only") all stop the match. This is strict on
 * purpose: a true claim worded differently stays blocking until a person settles it.
 */
export type Span = { start: number; end: number; name: string };
export type Sentence = { text: string; words: string[]; actors: string };

// Words that change nothing about what is claimed. Negations, hedges and limits are never here.
const grammar = new Set(("a an the is are am be been being was were will shall do does did have has had of for over in on with by each every per and " +
  "this that these those it its there provide provides provided offer offers offered include includes included take takes last lasts").split(" "));
// Who makes the promise matters. The two sides must not disagree.
const actors = new Map<string, string>([
  ...["we", "us", "our", "koya", "talent"].map((word) => [word, "us"] as const),
  ...["you", "your", "they", "their", "them", "client"].map((word) => [word, "them"] as const),
]);

// "two rounds" and "2 rounds" are the same claim.
const smallNumbers = "zero one two three four five six seven eight nine ten eleven twelve".split(" ");

export function splitSentences(text: string): string[] {
  return text.split(/(?<=[.!?])\s+|\n+/).map((sentence) => sentence.replace(/^\s*-\s+/, "").trim()).filter(Boolean);
}

const plainWords = (text: string) => text.toLowerCase().replace(/[’']/g, "'").replace(/n't\b/g, " not").match(/[\p{L}\p{N}]+/gu) ?? [];
const stem = (word: string) => (word.length > 3 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word);

/** The words that carry the claim. Each commitment becomes its value, so "eight weeks" equals "8 weeks". */
export function readSentence(text: string, spans: Span[]): Sentence {
  const words: string[] = [];
  const who = new Set<string>();
  const add = (piece: string) => {
    for (const word of plainWords(piece)) {
      const actor = actors.get(word);
      if (actor) who.add(actor);
      else if (!grammar.has(word)) words.push(smallNumbers.includes(word) ? String(smallNumbers.indexOf(word)) : stem(word));
    }
  };
  let done = 0;
  for (const { start, end, name } of [...spans].sort((a, b) => a.start - b.start || b.end - a.end)) {
    if (start < done) continue;
    add(text.slice(done, start));
    words.push(`<${stem(name)}>`);
    done = end;
  }
  add(text.slice(done));
  // A question never supports anything.
  if (text.trim().endsWith("?")) words.push("<question>");
  return { text: text.trim(), words, actors: [...who].sort().join() };
}

export function states(detail: Sentence, claim: Sentence): boolean {
  // "We guarantee it." says nothing that could be matched.
  if (!claim.words.some((word) => !word.startsWith("<"))) return false;
  if (detail.actors && claim.actors && detail.actors !== claim.actors) return false;
  return detail.words.join(" ") === claim.words.join(" ");
}
