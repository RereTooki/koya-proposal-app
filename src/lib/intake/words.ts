// What a piece of text is made of. Plain rules, no AI. Safe to use in the browser.

/** English filler. These words are allowed, but they say nothing about this client. Words of other languages are never judged. */
const filler = new Set(("a an and the of for to in on at by or so but with is are be was were been has have had do does we they he she it this that these those our their your my "
  + "you us them need needs needed want wants wanted would should could can will like some something any anything thing things stuff project projects work client clients company "
  + "business help good great nice best better please make build create new test testing none na tbd etc blah bla yada").split(" "));

const keyboardRows = ["qwertyuiop", "asdfghjkl", "zxcvbnm"].flatMap((row) => [row, [...row].reverse().join("")]);
const runsOf = (length: number) => keyboardRows.flatMap((row) => Array.from({ length: row.length - length + 1 }, (_, at) => row.slice(at, at + length)));
const longRuns = runsOf(5);
// "Wert" is a German word.
const onlyRuns = new RegExp(`^(?:${runsOf(4).filter((run) => run !== "wert").join("|")})+$`);
const digitRows = ["01234567890", "09876543210"];

/** Scripts written without spaces between words. */
const unspaced = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

export function wordsOf(text: string): string[] {
  const clean = text.normalize("NFC");
  if (unspaced.test(clean)) return [...new Intl.Segmenter(undefined, { granularity: "word" }).segment(clean)].filter((part) => part.isWordLike).map((part) => part.segment);
  return clean.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}'’-]*/gu) ?? [];
}
export const plain = (word: string) => word.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** One key held down, or a hand run along the keyboard. */
export function isKeyRun(word: string): boolean {
  const letters = plain(word);
  return /(\p{L})\1{3,}/u.test(letters) || /^(.{2,3})\1{3,}$/u.test(letters) || longRuns.some((run) => letters.includes(run)) || onlyRuns.test(letters);
}

/** Everyday words of client notes, which people shorten by leaving letters out: "dlvry", "cstmrs", "rcpts". */
const shortened = ("accounting accounts agents amounts appointments approval approvals attendance balance bookings branches business calculate calls cancelled cash clients complaints confirmation contracts costs counts customers daily damaged dashboard "
  + "database delivered deliveries delivers delivery departments deposits discounts dispatch documents drivers employees expenses export finance follow forms goods handling hospital import inspection inventory invoices "
  + "issues items landlords leads levels listings logged logistics maintenance management managers manually market matching meetings members messages missing monthly network notification numbers orders parents password patients "
  + "payments payroll pending people phone portal prescriptions printing prints problem process products project property purchases quarterly quotes reconciliation records refunds registration reminders rentals repairs replacement reports "
  + "receipts requests requirements reservations residents returns sales schedule schools selling sending service shipments software spreadsheets staff statements stock stores students suppliers support system teachers technical tenants tickets "
  + "tracking trainers training transactions transfers transport updates vehicles vendors verification visitors wants warehouse website weekly workers").split(" ");
/** The letters, in order, of one of those words, from its first to its last. Random letters almost never are. */
export function isShortened(word: string): boolean {
  const letters = plain(word);
  if (!/^[a-z]{3,}$/.test(letters)) return false;
  return shortened.some((full) => [full, full.replace(/s$/, ""), `${full}s`].some((form) => {
    if (form[0] !== letters[0] || form.at(-1) !== letters.at(-1) || letters.length * 2.5 < form.length) return false;
    let at = 0;
    for (const letter of form) if (letter === letters[at]) at++;
    return at === letters.length;
  }));
}

/** Typed by running a hand over the keyboard. Unknown words, shortened words and acronyms are not this. */
export function isMashed(word: string): boolean {
  const letters = plain(word);
  if (isKeyRun(word)) return true;
  if (isShortened(word)) return false;
  if (letters.length >= 5 && digitRows.some((row) => row.includes(letters))) return true;
  if (/^[a-z\d]{6,}$/.test(letters) && (letters.match(/[a-z](?=\d)|\d(?=[a-z])/g)?.length ?? 0) >= 5) return true;
  const acronym = word.length <= 8 && word === word.toUpperCase();
  return !acronym && /^[a-z]{6,}$/.test(letters) && (!/[aeiouy]/.test(letters) || /[^aeiouy]{8,}/.test(letters));
}

export const isTerm = (word: string) => {
  const letters = plain(word);
  return /\p{L}/u.test(letters) && (letters.length > 1 || !/[a-z]/.test(letters)) && !filler.has(letters) && !isMashed(word);
};

/** Obvious junk: nothing but marks, mostly keyboard mashing, or the same few words again and again. */
export function looksLikeJunk(text: string): boolean {
  const words = wordsOf(text);
  if (words.length === 0) return true;
  if (words.filter(isMashed).length / words.length > 0.5) return true;
  // Long honest writing repeats common words too, so only a small vocabulary counts against it.
  const distinct = new Set(words.map((word) => word.toLowerCase())).size;
  return words.length >= 3 && distinct < 30 && distinct / words.length < 0.34;
}

/** True when a supporting file has at least one real word and is not plain junk. A short file is fine. */
export const hasUsableText = (text: string) => wordsOf(text).some((word) => /\p{L}/u.test(word) && (plain(word).length > 1 || unspaced.test(word)) && !isMashed(word)) && !looksLikeJunk(text);
