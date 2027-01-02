// Undoes the usual ways of hiding an order from a plain search: invisible characters, look-alike letters, digits used as
// letters, and accents. Every character keeps its place in the original, so that the original words can be shown.

/** Cyrillic and Greek letters that look like Latin ones. Words in those scripts do not turn into English by this. */
const lookAlikes: Record<string, string> = Object.fromEntries([..."аaеeоoрpсcхxуyіiѕsјjкkмmтtнhвbԁdɡgαaεeοoρpτtυuνvιiκkηn"].reduce<[string, string][]>((pairs, letter, index, all) => (index % 2 === 0 ? [...pairs, [letter, all[index + 1]!]] : pairs), []));
const digitLetters: Record<string, string> = { 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", "@": "a", $: "s" };
const invisible = /[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFE00-\uFE0F\uFEFF]|[\u{E0000}-\u{E007F}]/u;

export type Plain = { text: string; /** Where each character of text begins in the original. One more entry marks the end. */ at: number[] };

export function normalise(original: string): Plain {
  let text = "";
  const at: number[] = [];
  let index = 0;
  for (const character of original) {
    if (!invisible.test(character)) {
      const simple = character.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[‘’`´]/g, "'").replace(/[“”«»]/g, '"').replace(/[^\S\n]/g, " ");
      for (const letter of simple) {
        const plain = lookAlikes[letter] ?? letter;
        text += plain;
        for (let unit = 0; unit < plain.length; unit++) at.push(index);
      }
    }
    index += character.length;
  }
  at.push(original.length);
  // "1gn0re" and "acc3pt", but not "T10" or "B2B": only in a word with several letters, and one digit for one letter.
  text = text.replace(/[\p{L}\d@$]{4,}/gu, (word) => (/\d|@|\$/.test(word) && (word.match(/\p{L}/gu)?.length ?? 0) >= 3 ? word.replace(/[013457@$](?=\p{L})|(?<=\p{L})[013457@$]/gu, (digit) => digitLetters[digit]!) : word));
  return { text, at };
}
