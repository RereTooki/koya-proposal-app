// Place names that can be compared, and what each one is part of. A place that is not listed is never compared by the
// rules, because "Ikeja" and "Lagos" would look like two places to anything that does not know the map.

const within: Record<string, string> = {
  // Nigerian states and their larger towns and districts.
  Lagos: "Ikeja, Lekki, Victoria Island, VI, Surulere, Yaba, Ajah, Ikorodu, Apapa, Badagry, Epe, Oshodi, Festac, Ikoyi, Mushin, Agege, Maryland, Gbagada, Alimosho, Ojota, Magodo, Lagos Island, Alaba, Computer Village, Ojo, Isolo, Egbeda",
  Abuja: "Wuse, Garki, Maitama, Gwarinpa, Kubwa, Asokoro, Jabi, Utako, Lugbe, Gwagwalada, Nyanya, Central Area",
  "Oyo State": "Ibadan, Ogbomoso, Bodija, Oyo", "Ogun State": "Abeokuta, Ijebu Ode, Ijebu-Ode, Sagamu, Ota, Sango Ota", "Osun State": "Osogbo, Ile-Ife, Ife, Ilesa", "Ondo State": "Akure, Ondo", "Ekiti State": "Ado Ekiti, Ado-Ekiti",
  "Rivers State": "Port Harcourt, Portharcourt, Bonny, Obio-Akpor", "Delta State": "Warri, Asaba, Sapele, Ughelli", "Edo State": "Benin City, Auchi, Ekpoma", "Bayelsa State": "Yenagoa", "Akwa Ibom": "Uyo, Eket", "Cross River": "Calabar",
  "Enugu State": "Enugu, Nsukka", "Anambra State": "Onitsha, Awka, Nnewi", "Abia State": "Aba, Umuahia", "Imo State": "Owerri, Orlu", "Ebonyi State": "Abakaliki",
  "Kano State": "Kano", "Kaduna State": "Kaduna, Zaria", "Plateau State": "Jos, Bukuru", "Kwara State": "Ilorin, Offa", "Kogi State": "Lokoja, Okene", "Benue State": "Makurdi, Gboko", "Niger State": "Minna, Suleja, Bida", "Nasarawa State": "Lafia, Keffi, Mararaba",
  "Sokoto State": "Sokoto", "Katsina State": "Katsina, Funtua", "Borno State": "Maiduguri", "Bauchi State": "Bauchi", "Gombe State": "Gombe", "Adamawa State": "Yola", "Taraba State": "Jalingo", "Zamfara State": "Gusau", "Kebbi State": "Birnin Kebbi", "Jigawa State": "Dutse", "Yobe State": "Damaturu",
};
const countries: Record<string, string> = {
  Nigeria: Object.keys(within).join(", "), Ghana: "Accra, Kumasi, Tema, Takoradi", Kenya: "Nairobi, Mombasa, Kisumu", "South Africa": "Johannesburg, Cape Town, Durban, Pretoria", "United Kingdom": "UK, England, Scotland, London, Manchester, Birmingham, Leeds, Glasgow",
  "United States": "USA, New York, Houston, Atlanta, Texas, California, Chicago", Benin: "Cotonou", Togo: "Lome", Cameroon: "Douala, Yaounde", Rwanda: "Kigali", Uganda: "Kampala", Tanzania: "Dar es Salaam", Senegal: "Dakar", "United Arab Emirates": "UAE, Dubai, Abu Dhabi", Canada: "Toronto", Ethiopia: "Addis Ababa", Egypt: "Cairo",
};
const parent = new Map<string, string>();
for (const table of [countries, within]) for (const [whole, parts] of Object.entries(table)) for (const part of parts.split(", ")) parent.set(part.toLowerCase(), whole.toLowerCase());
const names = [...new Set([...parent.keys(), ...Object.keys(countries).map((name) => name.toLowerCase())])];
/** Short or everyday words count only with a capital letter. */
const needsCapital = new Set(["vi", "epe", "ojo", "ife", "aba", "jos", "ota", "oyo", "ondo", "uyo", "offa", "bida", "uk", "usa", "uae", "texas", "benin", "yola", "minna", "maryland", "central area", "bonny", "owerri"]);

const pattern = new RegExp(`(?<![\\p{L}\\p{N}])(?:${names.toSorted((a, b) => b.length - a.length).map((name) => name.replace(/[ -]/g, "[ -]")).join("|")})(?![\\p{L}\\p{N}])`, "giu");

export type Place = { name: string; start: number; end: number };
export const placesIn = (text: string): Place[] => [...text.matchAll(pattern)].filter(([name]) => !needsCapital.has(name.toLowerCase()) || /^\p{Lu}/u.test(name)).map((match) => ({ name: match[0], start: match.index, end: match.index + match[0].length }));

const chain = (name: string): string[] => {
  const key = name.toLowerCase(), next = parent.get(key);
  return next && next !== key ? [key, ...chain(next)] : [key];
};
const aliases: Record<string, string> = { portharcourt: "port harcourt", "ijebu-ode": "ijebu ode", "ado-ekiti": "ado ekiti", vi: "victoria island", ife: "ile-ife", uk: "united kingdom", usa: "united states", uae: "united arab emirates" };
const same = (name: string) => aliases[name.toLowerCase()] ?? name.toLowerCase();
/** The same place, or one inside the other. */
export const related = (a: string, b: string): boolean => chain(same(a)).includes(same(b)) || chain(same(b)).includes(same(a));
