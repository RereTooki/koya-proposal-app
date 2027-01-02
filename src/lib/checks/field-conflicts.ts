// Compares the call details with each other: client needs, scope, goals and services. Plain rules, no AI.
//
// Files are compared in conflicts.ts. Here both sides were typed by the same person about one project, so the question is
// narrower: can both statements be true? Only a difference that leaves little doubt is reported. More detail, a part of a
// whole, a later phase, a target, or something that only one field mentions is never a contradiction. These rules miss
// contradictions that are worded in other ways, so a model looks as well (see lib/screening/second-look.ts).
import { splitSentences } from "@/lib/generation/support";
import { number, toNumber } from "@/lib/intake/numbers";
import { narrative, type NarrativeField } from "@/lib/intake/quality";
import type { Intake } from "@/lib/intake/validate";
import { plain, wordsOf } from "@/lib/intake/words";
import { around, exclusions, requirement, stem, termsOf, tidy, worksIn } from "./conflicts";
import { placesIn, related } from "./places";
import { agrees } from "./term-conflicts";

export const contradictionKinds = ["quantity", "location", "service", "exclusion", "deliverable"] as const;
export type ContradictionKind = (typeof contradictionKinds)[number];
export type Side = { field: NarrativeField; text: string };
export type Contradiction = { kind: ContradictionKind; a: Side; b: Side; message: string };

type Said = { field: NarrativeField; text: string };
/** Works each answer out once for each key. Without this, a field full of numbers takes minutes instead of milliseconds. */
function once<K, T>(work: (key: K) => T): (key: K) => T {
  const known = new Map<K, T>();
  return (key) => {
    if (!known.has(key)) known.set(key, work(key));
    return known.get(key)!;
  };
}
type Details = Pick<Intake, NarrativeField>;

/** Another stage of the same work, so both can be true. */
const laterStage = /\b(?:later|phase|stage|future|for now|at first|initially|eventually|yet|until|unless|next year|second release|version (?:2|two)|v2|after (?:launch|go-?live)|subsequently|down the line|follow-?on)\b/iu;

// ---------------------------------------------------------------- quantities and deliverables

const branchLike = new Set(["branch", "outlet", "location", "store", "shop", "site"]);
const premises = new Set(["pharmacy", "clinic", "hospital", "restaurant", "school", "salon", "hotel", "supermarket", "bakery", "gym", "church", "boutique", "eatery", "laboratory", "lab", "campus", "depot", "showroom", "station"]);
const vehicleLike = new Set(["vehicle"]);
const vehicles = new Set(["truck", "lorry", "van", "bus", "car", "bike", "motorcycle", "motorbike", "tanker", "tricycle", "keke"]);
const people = new Set(["staff", "employee", "worker", "personnel"]);
const made = new Set(["website", "app", "application", "dashboard", "portal", "page", "screen", "form", "report", "module", "workshop", "session", "video", "design", "logo", "template", "system", "banner", "brochure", "course", "manual", "flyer", "prototype", "landing page"]);
/** Counted so often for other reasons that the same word proves nothing. */
const never = new Set("day week month year hour minute second time step phase stage percent percentage point star kilometre kilometer metre meter kg litre liter naira dollar pound kobo people person thing way reason part half quarter figure digit option type kind case example sales goods customs logistics business process access address news always minus plus less status analysis series across whereas does goes has his this its is was as us yes thus".split(" "));
const stopWords = new Set("of in on at for to from with and or but by per is are was were be been have has had do does did will would should must can could may might need needs want wants so that which who when where while because if than then they we he she it the a an all each every across into over under between about after before during without within via as not no".split(" "));
const generic = new Set("small large big busy major main full whole total active physical retail separate different distinct existing current company client business own local individual registered operational their our registered".split(" "));
const single = (word: string) => {
  const letters = plain(word).replace(/['’]s$/, "");
  if (/(?:ss|us|is)$/.test(letters) || letters === "bus") return letters;
  return letters.replace(/ies$/, "y").replace(/(ch|sh|x|ss|us)es$/, "$1").replace(/s$/, "");
};
const quantity = new RegExp(`(?<![\\p{L}\\d.,:/%₦$£€#-])(?<limit>(?:up to|at least|more than|over|about|around|approximately|nearly|almost|under)\\s+)?(?<value>${number}|single|only one|just one)(?![\\d%]|[.,:/]\\d|(?:st|nd|rd|th|am|pm|k|m|kg|gb|mb)\\b)[ -]+(?<rest>[\\p{L}'’-]+(?:[ ]+[\\p{L}'’-]+){0,3})`, "giu");
/** "All six of the company's branches". */
const allOf = new RegExp(`\\ball (?<value>${number}) of (?:the |their |its |his |her |our |these )?(?:[\\p{L}]+['’]s )?(?<rest>[\\p{L}-]+(?: [\\p{L}-]+){0,2})`, "giu");
/** "40 orders a day", "3 staff per branch". Words further on are about something else. */
const rateAfter = /^ (?:each|every|per|(?:a|an) (?:day|week|month|year|time)|at a time|at once|daily|weekly|monthly|more|last (?:year|month|week))\b/iu;
/** What follows the thing and picks some of them: "twelve buses that do night trips". */
const picked = /^ (?:that|which|who|whose|doing|used|assigned|belonging|along|under|affected|(?:in|at|around) (?!total|all\b|any\b|one\b|the (?:company|business|whole|group))|on the)\b/iu;
/** A number that belongs to one thing among many, to a change, or to a rate. */
const notTheTotal = /\b(?:each|every|per|another|additional|extra|more|remaining|first|pilot|trial|start(?:ing)? with|begin(?:ning)? with|one of|some of|out of|increase\w*|grow\w*|expand\w*|reduc\w*|cut|double|triple|from (?:only )?[\w,]+ (?:\w+ ){0,2}to|target\w*|reach\w*|scale|daily|weekly|monthly|(?:a|an) (?:day|week|month|year|time)|at a time|at once|last (?:year|month|week)|used to|previously|closed|opening|new)\b/iu;

const onlyOne = /(?<![\p{L}])(?:their|its|his|her|our|my|the (?:client|company|owner|business)['’]s) (?:only|sole|one and only) (?:[\p{L}-]+ )?(?<thing>[\p{L}]+)(?! (?:that|which|with|where))/giu;
type Count = { said: Said; thing: string; modifiers: string[]; amount: number; limit: string; total: boolean; text: string; others: number[] };
function countsIn(said: Said): Count[] {
  const numbers = [...said.text.matchAll(new RegExp(`(?<![\\p{L}\\d])${number}(?![\\p{L}\\d])`, "giu"))].map(([value]) => toNumber(value));
  // "The client's only shop" is a count of one.
  const only = [...said.text.matchAll(onlyOne)].flatMap((match): Count[] => {
    const thing = single(match.groups!.thing!);
    return branchLike.has(thing) || premises.has(thing) || thing === "office" || thing === "warehouse" ? [{ said, thing, modifiers: [], amount: 1, limit: "", total: true, text: match[0].trim(), others: [] }] : [];
  });
  const ofThem = [...said.text.matchAll(allOf)].flatMap((match): Count[] => {
    const thing = match.groups!.rest!.split(" ").slice(0, 3).map(single).find((word) => [branchLike, premises, vehicleLike, vehicles, people, made].some((set) => set.has(word)));
    return thing ? [{ said, thing, modifiers: [], amount: toNumber(match.groups!.value!), limit: "", total: true, text: match[0].slice(0, match[0].toLowerCase().indexOf(thing.slice(0, -1)) + thing.length + 2).trim(), others: [] }] : [];
  });
  return [...only, ...ofThem, ...[...said.text.matchAll(quantity)].flatMap((match): Count[] => {
    const { limit = "", value, rest } = match.groups! as { limit?: string; value: string; rest: string };
    const amount = /single|one$/iu.test(value) && !/-| /.test(value.replace(/^(?:only|just) /iu, "")) ? 1 : toNumber(value);
    if (/^\d{4}$/.test(value) && amount >= 1900 && amount <= 2100) return [];
    const following = rest.split(/ +/), modifiers: string[] = [];
    for (const word of following) {
      const thing = single(word), letters = plain(word);
      if (stopWords.has(letters) || /ing$|ed$/.test(letters) && !made.has(thing)) break;
      const known = [branchLike, premises, vehicleLike, vehicles, people, made].some((set) => set.has(thing));
      if (known || (letters !== thing && letters.length > 4 && !never.has(thing) && !never.has(letters))) {
        const before = said.text.slice(0, match.index), after = said.text.slice(match.index + match[0].indexOf(rest) + following.slice(0, modifiers.length + 1).join(" ").length);
        // "From one branch to another", "one branch has no internet": not how many there are.
        if (amount === 1 && !/single|only|just/iu.test(value) && (/\b(?:from|in|at|to|any) $/iu.test(before) || /^ (?:to another|has|have|is|was|can|may|cannot|does|did|sends?|sells?|runs?|dey|no)\b/iu.test(after))) return [];
        const clause = `${before.split(/[,;]/).at(-1)!.slice(-40)}${match[0].slice(0, match[0].indexOf(rest))}${modifiers.join(" ")} ${rateAfter.exec(after)?.[0] ?? ""}`;
        return [{ said, thing, modifiers: [...modifiers.filter((item) => !generic.has(item)), ...(picked.test(after) ? ["(some)"] : [])], amount, limit: limit.trim().toLowerCase(), total: !notTheTotal.test(clause), text: match[0].slice(0, match[0].indexOf(rest)) + following.slice(0, modifiers.length + 1).join(" "), others: numbers }];
      }
      if (never.has(letters) || never.has(thing)) break;
      modifiers.push(letters);
    }
    return [];
  })];
}
/** The same thing by another name: a pharmacy is a branch when nothing else in that field is counted as one. */
function sameThing(a: Count, b: Count, all: Count[]): boolean {
  if (a.thing === b.thing) return true;
  const in2 = (one: Set<string>, two: Set<string>) => (one.has(a.thing) && two.has(b.thing)) || (two.has(a.thing) && one.has(b.thing));
  const alike = in2(branchLike, branchLike) ? [branchLike, premises] : in2(branchLike, premises) ? [branchLike, premises] : in2(vehicleLike, vehicles) ? [vehicleLike, vehicles] : in2(people, people) ? [people] : a.thing.slice(0, 3) === "app" && b.thing.slice(0, 3) === "app" ? [new Set(["app", "application"])] : null;
  return alike !== null && [a, b].every((item) => {
    const others = all.filter((other) => other.said.field === item.said.field && alike.some((set) => set.has(other.thing)));
    return new Set(others.map(({ thing }) => thing)).size === 1 || new Set(others.map(({ amount }) => amount)).size === 1;
  });
}
/** "8 in Lagos and 4 in Abuja" is 12. "Two dashboards, one for sales and one for stock" is still two. */
const sums = new WeakMap<number[], number>();
const addsUp = (a: Count, b: Count) => {
  // The numbers of one sentence are one list, shared by every count in it.
  const whole = sums.get(a.others) ?? a.others.reduce((total, value) => total + value, 0);
  sums.set(a.others, whole);
  const own = a.others.includes(a.amount), others = a.others.length - (own ? 1 : 0), rest = whole - (own ? a.amount : 0);
  return others > 0 && rest !== a.amount && (whole === b.amount || (others > 1 && rest === b.amount));
};

function countConflicts(said: Said[]): Contradiction[] {
  const all = said.flatMap(countsIn), found = new Map<string, Contradiction>(), later = once((item: Said) => laterStage.test(item.text));
  // Both depend only on the two things and the two fields, whichever of their numbers is being compared.
  const sample = new Map(all.map((item) => [`${item.said.field}|${item.thing}`, item]));
  const nameOf = (item: Count) => `${item.said.field}|${item.thing}`;
  const pairOf = (key: string) => key.split("~").map((name) => sample.get(name)!) as [Count, Count];
  const same = once((key: string) => sameThing(...pairOf(key), all));
  const settled = once((key: string) => {
    const [a, b] = pairOf(key);
    const [inA, inB] = [[a, b], [b, a]].map(([item, opposite]) => distinct(all.filter((other) => other.said.field === item!.said.field && same(`${nameOf(other)}~${nameOf(opposite!)}`))));
    return inA!.some((one) => inB!.some((two) => agrees(one, two)));
  });
  // What each thing can be compared with: the same thing in another field, unless they already agree on a number there.
  const comparable = once((name: string) => new Set([...sample].filter(([other, item]) => item.said.field !== sample.get(name)!.said.field && same(`${name}~${other}`) && !settled(`${name}~${other}`)).map(([other]) => other)));
  const open = all.filter((item) => item.total && !later(item.said)).map((item) => ({ item, name: nameOf(item) }));
  for (const [index, { item: a, name }] of open.entries()) for (let next = comparable(name).size > 0 ? index + 1 : open.length; next < open.length && found.size < MOST; next++) {
    const { item: b, name: other } = open[next]!;
    if (!comparable(name).has(other) || found.has(`${a.said.field}|${a.said.text}|${b.said.field}|${b.said.text}`) || addsUp(a, b) || addsUp(b, a)) continue;
    if (a.modifiers.length > 0 && b.modifiers.length > 0 && !a.modifiers.some((word) => b.modifiers.includes(word))) continue;
    // "4 Lagos branches" may be some of "12 branches", but 12 Lagos branches cannot be some of 4.
    if (a.modifiers.length > 0 && b.modifiers.length === 0 && a.amount < b.amount) continue;
    if (b.modifiers.length > 0 && a.modifiers.length === 0 && b.amount < a.amount) continue;
    const deliverable = made.has(a.thing);
    found.set(`${a.said.field}|${a.said.text}|${b.said.field}|${b.said.text}`, { kind: deliverable ? "deliverable" : "quantity", a: side(a.said), b: side(b.said), message: `One says “${a.text.trim()}” and the other says “${b.text.trim()}”.` });
  }
  return [...found.values()];
}
/** One of each amount and limit: the others give the same answer. */
const distinct = (counts: Count[]) => [...new Map(counts.map((item) => [`${item.amount}|${item.limit}`, item])).values()];
const side = ({ field, text }: Said): Side => ({ field, text: around(text) });

// ---------------------------------------------------------------- locations

const anchorWords = "branch(?:es)?|outlets?|locations?|stores?|shops?|offices?|head ?quarters|hq|warehouses?|factor(?:y|ies)|plants?|clinics?|hospitals?|pharmac(?:y|ies)|schools?|restaurants?|hotels?|depots?|showrooms?|supermarkets?|salons?|campus(?:es)?|labs?|laborator(?:y|ies)|farms?|sites?|estates?|training|workshops?|based|located|situated";
const anchored = new RegExp(`\\b(?<anchor>${anchorWords})\\b(?: (?!and\\b|but\\b|for\\b|to\\b|from\\b)[\\p{L}'’-]+){0,3}?,?(?: (?:which|that) (?:is|are))? (?:in|at|around|across|inside|within|for|dey|dey for)(?: (?:the|both|only|all|central|mainland|downtown))* ?$`, "iu");
const anchorAfter = new RegExp(`^(?: state| island)? (?:main |head |only |retail |flagship |regional |business |central )?(?<anchor>${anchorWords})\\b`, "iu");
/** Words beside a place that make it somewhere else on purpose: a move, a customer, a delivery, a plan. */
const moving = /\b(?:expand\w*|expansion|relocat\w*|mov(?:e|es|ing)|new|another|second|open(?:s|ing)?|deliver(?:y|s|ies)? to|ship\w*|suppliers?|import\w*|from|travel\w*|next|also|customers?|clients? (?:in|from)|visitors?|rest of|compet\w*|previous\w*|used to|formerly|closed|then)\b/iu;
const anchorOf = (word: string) => {
  const thing = single(word.replace(/ /g, ""));
  return /^(?:based|located|situated)$/.test(thing) ? "based" : branchLike.has(thing) || premises.has(thing) ? "branch" : /^(?:headquarter|hq)$/.test(thing) ? "office" : thing === "workshop" ? "training" : thing;
};
function placedIn(said: Said): { said: Said; anchor: string; places: string[] }[] {
  if (laterStage.test(said.text)) return [];
  const places = placesIn(said.text).filter(({ start, end }) => !moving.test(said.text.slice(Math.max(0, start - 40), start).replace(/^.*[.;]/u, "")) && !/^ (?:to|customers?|suppliers?|too|as well)\b/iu.test(said.text.slice(end))), groups: { anchor: string; places: string[]; end: number }[] = [];
  for (const place of places) {
    const last = groups.at(-1);
    // "in Ibadan, Ilorin and Akure" is one list.
    if (last && /^(?: (?:state|branch(?:es)?|offices?))?(?:\s*(?:,|and|&|\/|plus|as well as)\s*)+(?:in |at )?$/iu.test(said.text.slice(last.end, place.start))) {
      last.places.push(place.name);
      last.end = place.end;
      continue;
    }
    const before = anchored.exec(said.text.slice(Math.max(0, place.start - 200), place.start))?.groups?.anchor;
    const after = anchorAfter.exec(said.text.slice(place.end))?.groups?.anchor;
    const anchor = before ?? after;
    groups.push({ anchor: anchor ? anchorOf(anchor) : "", places: [place.name], end: place.end });
  }
  return groups.filter(({ anchor }) => anchor !== "").map(({ anchor, places: names }) => ({ said, anchor, places: names }));
}
function placeConflicts(said: Said[]): Contradiction[] {
  const all = said.flatMap(placedIn), found: Contradiction[] = [];
  const of = once((key: string) => [...new Set(all.filter((other) => `${other.said.field}|${other.anchor}` === key).flatMap(({ places }) => places))]);
  // A field that names fewer of the same places gives a part, not another answer.
  const fits = once((key: string) => {
    const [inA, inB] = key.split("~").map(of) as [string[], string[]];
    return inA.every((one) => inB.some((two) => related(one, two))) || inB.every((one) => inA.some((two) => related(one, two)));
  });
  for (const [index, a] of all.entries()) for (let next = index + 1; next < all.length; next++) {
    const b = all[next]!;
    if (a.said.field === b.said.field || a.anchor !== b.anchor || fits(`${a.said.field}|${a.anchor}~${b.said.field}|${b.anchor}`)) continue;
    found.push({ kind: "location", a: side(a.said), b: side(b.said), message: `One says ${list(a.places)} and the other says ${list(b.places)}.` });
  }
  return found;
}
const list = (words: string[]) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);

// ---------------------------------------------------------------- exclusions and services

const plannedFields: NarrativeField[] = ["project_scope", "recommended_services"];
/** In the needs and goals, what is missing today is a problem, not an exclusion. Only a plain wish not to have it counts. */
const notWanted = /\b(?:(?:do|does|did)(?: not|n['’]?t) (?:want|need|require)|no longer (?:wants?|needs?|requires?|required|needed|wanted)|not (?:required|needed|wanted|interested in|in scope|part of)|no need for|out of scope|excluded?|excluding|no \w+(?: \w+){0,3} (?:is |are )?(?:needed|required|wanted))\b/iu;
const today = /\b(?:currently|presently|at the moment|today|existing|now|our current|their current|present (?:system|software|website))\b/iu;
const moreExclusions: RegExp[] = [
  /\bno (?<subject>(?:[\p{L}-]+ ){1,4}?)(?:will|shall|is to|are to|should|must|to) be (?:supplied|provided|produced|delivered|built|made|included|done|bought|installed|created|offered|developed)\b/iu,
  /^\W*(?:there (?:is|are|will be|should be) )?no (?<subject>(?!need\b|longer\b|more than\b)[^.;:]{3,70}?)(?: (?:is|are|will be|should be) (?:needed|required|wanted|included|involved|expected))?[.;]?$/iu,
  /\b(?:but|and|with|,) no (?<subject>(?!need\b|longer\b|more than\b|later\b|issues?\b|problems?\b|downtime\b|extra\b|additional\b)[^.;:,]{3,50}?)(?: (?:is|are|will be) (?:needed|required|wanted|included))?(?=[.;,]|$)/iu,
  /\b(?:leave out|leaving out|except(?:ing)?|without(?: any)?|no need for|minus|not interested in|not (?:to )?(?:build|building|include|including|supply|supplying|provide|providing|covering|cover|handle|handling|do|doing)) (?<subject>[^.;:,]{3,60})/iu,
  /^(?<subject>[^.;:,]{3,70}?) (?:will be|is|are|is being|to be|has been) (?:handled|done|provided|supplied|managed|bought|covered|arranged|built) by (?:the client|themselves|their own|another|a different|a separate|someone else|a third|an? (?:outside|external))/iu,
  /^(?<subject>[^.;:,]{3,70}?) (?:is|are|be) not (?:our responsibility|covered|wanted|included|something)/iu,
];
const peopleWords = new Set("staff customer user client manager employee team people worker driver patient student parent member owner cashier".split(" "));
const emptyWords = new Set("anyth anything something any all kind type sort more else even".split(" "));
type Out = { said: Said; subject: string; terms: string[] };
/** What one sentence says, worked out once. Every exclusion is compared with every sentence. */
const remembered = <T>(work: (said: Said) => T) => {
  const known = new WeakMap<Said, { value: T }>();
  return (said: Said): T => {
    const item = known.get(said) ?? { value: work(said) };
    known.set(said, item);
    return item.value;
  };
};
const wordsIn = remembered((said) => wordsOf(said.text)), stemsIn = remembered((said) => new Set(wordsIn(said).map(stem)));
const asksForWork = remembered((said) => (plannedFields.includes(said.field) || requirement.test(said.text)) && !laterStage.test(said.text));
const excludedIn = remembered((said: Said): Out[] => {
  const planned = plannedFields.includes(said.field);
  if (laterStage.test(said.text) || /\bnot (?:required|needed|necessary) to\b/iu.test(said.text)) return [];
  if (!planned && (!notWanted.test(said.text) || today.test(said.text))) return [];
  const subjects = [
    ...exclusions(said.text).map(({ subject, terms }) => ({ subject, terms: terms.filter((term) => !emptyWords.has(term)) })),
    ...moreExclusions.flatMap((pattern) => pattern.exec(said.text)?.groups?.subject ?? []).flatMap((subject) => subject.split(/,|;|\/|\band\b|\bor\b/iu)).map((part) => ({ subject: part.trim().replace(/^(?:an?|the|any|that)\s+/iu, ""), terms: termsOf(part) })),
  ];
  return subjects.filter(({ terms }) => terms.length > 0 && terms.length <= 4 && terms.some((term) => term.length >= 3) && !terms.every((term) => peopleWords.has(term)))
    .map((item) => ({ said, ...item }));
});
/** Only a mention of something that is already there: "integrate with their CRM". */
const alreadyThere = /\b(?:existing|current(?:ly)?|integrat\w+ with|connect\w* (?:to|with)|link\w* (?:to|with)|works? with|sync\w* with|already (?:have|has|use|uses)|instead of|replac\w+|rather than|no|not|without|stop\w*|remove|don['’]?t)\b[^.,;]{0,30}$/iu;
function asksFor(said: Said, { subject, terms }: Out): boolean {
  if (!asksForWork(said) || excludedIn(said).some((out) => out.terms.every((term) => terms.includes(term)) || terms.every((term) => out.terms.includes(term)))) return false;
  const known = workNamesOf(subject);
  const named = terms.every((term) => stemsIn(said).has(term)) || (known.length > 0 && worksNamedIn(said).some((name) => known.includes(name)));
  if (!named) return false;
  const first = wordsIn(said).find((word) => terms.includes(stem(word)));
  return !first || !alreadyThere.test(said.text.slice(0, said.text.indexOf(first)).slice(-120));
}
function exclusionConflicts(said: Said[]): Contradiction[] {
  // The same exclusion, given again in the same field, has the same answer.
  const answers = new Map<string, Said | undefined>();
  return said.flatMap(excludedIn).flatMap((out) => {
    const key = `${out.said.field}|${out.terms.join(" ")}|${out.subject}`;
    if (!answers.has(key)) answers.set(key, said.find((other) => other.field !== out.said.field && asksFor(other, out)));
    const asked = answers.get(key);
    return asked ? [{ kind: "exclusion" as const, a: side(out.said), b: side(asked), message: `One says that “${out.subject}” is not part of the work, and the other asks for it.` }] : [];
  });
}

/** The kinds of work known to the file comparison, and a few more ways of saying them. */
const moreWorks: [string, RegExp][] = [
  ["online payments", /\b(?:pay(?:ing|s)?|payments?|check ?out) (?:online|(?:by|with|via|using) (?:\w+ )?cards?)\b|\bonline (?:payment|checkout)\b/iu],
  ["equipment", /\b(?:hardware|equipment)\b|\bsuppl(?:y|ying|ied|ies)\b(?: and \w+)?(?: of)?(?: [\p{L}\d-]+){0,4}? (?:terminals?|printers?|scanners?|tablets?|cameras?|laptops?|computers?|devices?|sensors?|routers?|servers?|trackers?|machines?|phones?)\b/iu],
  ["staff training", /\btrain(?:ing)? (?:of |for )?(?:the |all |their )?(?:staff|users?|team|employees|workers)\b/iu],
  ["a mobile application", /\b(?:app for (?:android|ios|iphone|phones?)|(?:play|app) store)\b/iu],
];
const workNames = (text: string) => [...new Set([...worksIn(text), ...moreWorks.filter(([, pattern]) => pattern.test(text)).map(([name]) => name)])];
const worksNamedIn = remembered((said) => workNames(said.text));
/** Subjects are short, and only as many as one comparison finds are kept. */
let subjectNames = new Map<string, string[]>();
const workNamesOf = (subject: string) => {
  if (subjectNames.size > 500) subjectNames = new Map();
  const known = subjectNames.get(subject) ?? workNames(subject);
  subjectNames.set(subject, known);
  return known;
};

const onlyWanted = /\b(?:only|just|nothing (?:else|more)|strictly|solely)\b/iu;
const onlyWish = /\b(?:(?:wants?|needs?|requires?|asked for|interested in|looking for) (?:only|just)|(?:only|just) (?:wants?|needs?|requires?|asked for|interested in)|only (?:is|are) (?:needed|required|wanted)|nothing (?:else|more))\b/iu;
const stays = /(?:^|[.,;] ?|\b(?:the|their|our|its|his|her|present|current|existing) )(?<subject>[\p{L} -]{3,40}?) (?:(?:will|must|should|is to|has to|is going to) (?:stay|remain|be (?:kept|retained|left))|(?:will|must|should|is) not (?:to )?(?:be (?:changed|replaced|touched|rebuilt|removed)|change))\b/iu;
const keeps = /\b(?:keep(?:ing)?|retain(?:ing)?|leave|maintain(?:ing)?|continue (?:using|to use|with)|stay(?:ing)? (?:on|with)|(?:do|does|will|must|should)(?: not|n['’]?t) (?:change|replace|touch|rebuild|remove)) (?:\w+ ){0,3}?(?<subject>[\p{L} -]{3,40})/iu;
const drops = /\b(?:replac(?:e|ing)|replacement of|overhaul(?:ing)?|rebuild(?:ing)?|retir(?:e|ing)|remov(?:e|ing)|scrap(?:ping)?|switch(?:ing)? off|decommission(?:ing)?|phase out|get rid of|do away with|off) (?:\w+ ){0,2}?(?<subject>[\p{L} -]{3,40})/iu;
/** What is kept or replaced, up to the next part of the sentence. */
const object = (match: RegExpExecArray | null) => (match?.groups?.subject ?? "").split(/\b(?:and|with|by|for|so|but|in|on|to|that|which|as|from|at|because|while)\b/iu)[0]!;
const common = new Set("record data file document copy paper present entire whole full complete exactly scratch one system software platform data process old new current existing way thing work client business company team their service".split(" "));

/** Work that a sentence asks for, when it is not about what is there already or what is left out. */
const newWorkIn = remembered((said) => (asksForWork(said) && !/\bno\b|\bnot\b|n['’]t\b|existing|current/iu.test(said.text) ? worksIn(said.text) : []));
const keptIn = remembered((said) => (laterStage.test(said.text) ? [] : termsOf(object(keeps.exec(said.text) ?? stays.exec(said.text))).filter((term) => !common.has(term))));
const goneIn = remembered((said) => (laterStage.test(said.text) ? [] : termsOf(object(drops.exec(said.text))).filter((term) => !common.has(term))));

function serviceConflicts(said: Said[]): Contradiction[] {
  const found: Contradiction[] = [];
  for (const a of said) {
    // "Website only" against a mobile application somewhere else.
    const limited = onlyWanted.test(a.text) && (plannedFields.includes(a.field) ? !/\bonly (?:to|for|when|if|after|by|the|admin\w*|managers?|staff|authori[sz]ed)\b/iu.test(a.text) : onlyWish.test(a.text));
    const listed = limited && !laterStage.test(a.text) ? worksIn(a.text) : [];
    if (listed.length > 0) {
      const other = said.find((b) => b.field !== a.field && newWorkIn(b).some((name) => !listed.includes(name)));
      if (other) found.push({ kind: "service", a: side(a), b: side(other), message: `One limits the work to ${list(listed)}, and the other asks for ${list(worksIn(other.text).filter((name) => !listed.includes(name)))}.` });
    }
    // "Keep the website" against "replace the website".
    const kept = keptIn(a);
    for (const b of kept.length > 0 ? said : []) {
      const gone = b.field === a.field ? [] : goneIn(b);
      if (gone.length > 0 && (gone.every((term) => kept.includes(term)) || kept.every((term) => gone.includes(term)))) {
        if (found.length > 500) return found;
        found.push({ kind: "service", a: side(a), b: side(b), message: `One keeps the ${gone.join(" ")}, and the other replaces or removes it.` });
      }
    }
  }
  return found;
}

const MOST = 8;
/** Every contradiction that the rules find between two different fields. It never says which side is right. */
export function findContradictions(details: Details): Contradiction[] {
  const said = narrative.flatMap((field) => splitSentences(tidy(details[field] ?? "")).flatMap((sentence) => sentence.split(/;\s+/)).map((text): Said => ({ field, text })));
  const seen = new Set<string>();
  return [countConflicts, placeConflicts, exclusionConflicts, serviceConflicts].flatMap((find) => find(said)).filter((item) => {
    const key = `${item.a.field}|${item.a.text}|${item.b.field}|${item.b.text}`;
    return !seen.has(key) && Boolean(seen.add(key));
  }).slice(0, MOST);
}
