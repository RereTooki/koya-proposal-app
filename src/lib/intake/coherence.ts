// Free signs that a piece of text says nothing. Plain rules, no AI. Safe to use in the browser.
// They refuse only what several signs agree on. Anything doubtful goes on to the paid check of meaning.
import { isKeyRun, isMashed, isShortened, plain, wordsOf } from "./words";

const list = (text: string) => text.split(" ").sort((a, b) => b.length - a.length).join("|");
// Groups of consonants that open or close a syllable. English, other European languages, and African and Asian languages written in Latin letters.
const opening = list("b bh bl br c ch chc chl chr chrz chw cl cn cr cz czw d dh dl dm dn dr dw dz dzw f fl fr g gb gd gh gl gm gn gr gw h hl hr j jh k kh kl km kn kp kr krz ks kt kv kw l lh ll lw m mb mbr mbw mch md mf mg mgb mh ml mn mp mpw mr ms msh mt mtw mv mw mz mzw n nc nch nd ndh ndr ndw ng ngb ngh ngw nh nj njw nk nkp nkw nn nq ns nt ntw nw ny nz "
  + "p pc ph phl phr pl pn pr prz ps psz pt q r rh rw rz s sc sch schl schm schn schr schw scl scr sf sh shl shm shn shr shw sk skl skr skw sl sm sn sp sph spl spr sq sr st str sv sw sz szc szcz szk szl szp szt t th thr thw tl tr trz ts tsch tsh tsw tw v vl vn vr vs w wb wd wg wh wk wl wm wn wp wr wrz ws wsk wsp wst wsz wt wy wz wzg x xh z zb zbl zd zdr zg zgl zgr zh zl zm zn zr zw");
const closing = list("b bb bbs bs bt c cc ch chs cht chts ck cks ct cts cz d dd dds dg dh ds dst dt dth dz f ff ffs fs ft fth fts g gg ggs gh ghs ght ghts gm gn gns gs h j jd k kh kk ks kst kt l lb lbs lch ld lds lf lfth lg lh lk lks ll lls lm lms ln lp lps ls lsch lst lt lth lts lv lz m mb mbs md mf mm mn mp mph mpf mps mpt mpts ms mst mt n nc nch nct nd nds ng ngs ngst ngth ngths nj nk nks nn nns nq ns nsch nst nt nth nths nts nx nz "
  + "p ph phs phth pp pps ps pst pt pts q r rb rbs rc rch rck rcks rd rds rf rfs rft rg rgh rgs rh rk rks rkt rl rld rlds rls rm rms rmst rmth rn rns rnst rp rps rpt rr rrh rs rsch rsh rst rsts rt rth rths rts rv rw rz s sc sch scht sh sk sks sm sms sp sps ss st sth sts sz szcz t tch th ths thm tk ts tsch tt tts tz tzt v w wk wl wls wn wns wt x xt xth xts z zt zz zn");
const opens = new RegExp(`^(?:${opening})$`), closes = new RegExp(`^(?:${closing})$`), joins = new RegExp(`^(?:${closing})?(?:${opening})?$`);
// Shortened words that business and technical people type in small letters.
const shorthand = new Set("html https http smtp imap sftp mgmt pymt pymts pmts pymnt acct accts appt appts bkng bkngs cstmr cstmrs mgr mgrs mtgs dept depts qty approx govt pkgs pdfs crms kpis sdks vpns blvd plc pvt yrs hrs mths wks msgs txns tkts svcs reqs docs mysql mssql rbac ldap grpc json jsonb xlsx docx pptx xhtml scrum kubectl npm cctv hdmi".split(" "));

/** A word that no one could say aloud in the languages above. One such word proves nothing: names and terms can look like this. */
export function isUnsayable(word: string): boolean {
  const letters = plain(word);
  // Accents, digits and capitals inside a word are signs of a real language, a product or an acronym.
  if (!/^[A-Za-z][a-z]{3,}$/.test(word) || shorthand.has(letters) || isShortened(word)) return false;
  const runs = [...letters.matchAll(/[^aeiouy]+/g)];
  return runs.some(({ 0: run, index }) => run.length === letters.length || !(index === 0 ? opens : index + run.length === letters.length ? closes : joins).test(run));
}

const syllables = /^(\p{L}{1,3})\1{2,}$/u;
/** The same invention with an ending changed: "sdfka sdfkb sdfkc" or "test1 test2 test3". Codes in capitals, such as SKU101 and SKU102, are all different. */
const root = (word: string) => (/\d/.test(word) && word === word.toUpperCase() ? word : plain(word).replace(/(?<=\p{L})\d+$/u, "").slice(0, 5));

/** Nothing but one to three words, typed again: "booking invoice booking invoice". */
function isOnlyRepeated(words: string[]): boolean {
  const all = words.map((word) => word.toLowerCase());
  return [1, 2, 3].some((size) => all.length >= size * 2 && all.length % size === 0 && all.every((word, at) => word === all[at % size]));
}

/** Mostly unsayable words, repeated syllables or words, or one invention typed again and again with small changes. */
export function looksIncoherent(text: string): boolean {
  const words = wordsOf(text);
  const odd = words.filter((word) => isMashed(word) || isKeyRun(word) || syllables.test(plain(word)) || isUnsayable(word)).length;
  if (isOnlyRepeated(words) || (odd >= 2 && odd / words.length > 0.5)) return true;
  const roots = new Set(words.map(root)).size;
  return words.length >= 4 && roots < 30 && roots / words.length < 0.34;
}

const sampleText = /\blorem\s+ipsum\b|\b(?:insert|enter|type|add|your)\s+(?:(?:your|the|some|client|project)\s+)*(?:text|description|details?|content|needs|scope|information)\s+here\b|\b(?:placeholder|dummy|sample)\s+text\b/i;
const pointer = /^(?:please\s+|kindly\s+)?(?:(?:see|check|refer\s+to|as\s+(?:per|in|stated|described|discussed|agreed)|same\s+as|details?\s+(?:are\s+)?in)\s+)+(?:in\s+|with\s+|on\s+)?(?:(?:the|our|my|client'?s?|project|supporting|other|call|previous|needs)\s+)*(?:above|below|attached|attachments?|documents?|files?|brief|emails?|call|notes|before|client|pdf|section|field)(?:\s+(?:above|below|attached|documents?|files?|pdf|brief|notes|for\s+(?:more\s+)?details?|please))*[\s.!]*$/i;
const later = /^(?:(?:to\s+be|will\s+be|not\s+yet|yet\s+to\s+be)\s+(?:confirmed|decided|determined|advised|provided|added|completed|discussed|agreed|known|updated|shared)|coming\s+soon|not\s+(?:applicable|available|provided|specified|sure)|tb[acd]|n\/?a|nil|none|unknown|pending)(?:\s+(?:later|soon|by|with|from|the|client|us|them|after|call|next|week|yet|for|now|on|project))*[\s.!]*$/i;

/** Sample text left in a field. */
export const isSampleText = (text: string) => sampleText.test(text) && wordsOf(text.replace(sampleText, " ")).length < 40;
/** A field that only says "see attached" or "to be confirmed". */
export const isPlaceholder = (text: string) => isSampleText(text) || pointer.test(text.trim()) || later.test(text.trim());
