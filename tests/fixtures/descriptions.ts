// Call details used to test the check that runs before any paid request. All of it is made up.

const filler = ["Orders arrive by phone and are copied into a spreadsheet by hand.", "Some are missed, and the warehouse finds out only when a customer complains.",
  "Stock levels are checked once each morning, so popular items are promised twice.", "Drivers receive paper lists that change after they have left.",
  "The finance team retypes every invoice and corrects mistakes at the end of each month."];
/** Ordinary sentences, exactly this long. */
export const sentences = (length: number) => {
  const text = Array.from({ length: Math.ceil(length / 300) + 1 }, () => filler.join(" ")).join(" ");
  return text.slice(0, length - 1).trimEnd().padEnd(length, ".");
};

/** Refused for the client needs and for the scope. */
export const unusable: [string, string][] = [
  ["empty", ""], ["only spaces", " \n\u200B "], ["one word", "website"], ["two words", "Need website"], ["keyboard runs", "asdfghjkl qwerty"],
  ["short keyboard runs", "asdf qwer zxcv hjkl asdf"], ["one word repeated", "project project project project"], ["punctuation", "!!!! ???? ...."],
  ["one key held down", "xxxxxxxxxxxxxxxxxxxx"], ["5,000 of one letter", "x".repeat(5000)], ["a repeated pattern", "abababababab hahahahahaha"],
  ["two words repeated many times", "booking portal ".repeat(40)], ["one sentence repeated many times", "We need booking help now please. ".repeat(30)],
  ["random letters", "sdkjfhg wqrtplk xcvbnmz bvcrtq kjhgfds"], ["random letters and digits", "x7k2p9q8 w3z1b5n6 m4t8r2y7"], ["only digits", "12345 67890 11111 22222 33333"],
  ["only filler words", "we need a good project for our business"], ["symbols and emoji", "😀😀😀 --- *** ///"],
];

/** Accepted for the client needs. */
export const usableNeeds: [string, string][] = [
  ["short but meaningful", "Clinic loses bookings because phones are busy."], ["five words", "Orders are tracked by hand."],
  ["acronyms", "Their ERP, CRM and POS do not share stock levels."], ["acronyms without vowels", "HTTPS, MSSQL and GDPR gaps worry them."],
  ["unfamiliar names", "Zyntrix and Kwolabs cannot reconcile Flutterwave payouts nightly."], ["product codes", "The SW1A1AA scanner drops RS-232 and A1B2C3 labels."],
  ["Yoruba", "Àwọn aláìsàn ń dúró pẹ́ ní ilé ìwòsàn nítorí pé fóònù máa ń dí."], ["Yoruba without marks", "Awon alaisan n duro pe ni ile iwosan"],
  ["Hausa", "Abokan ciniki suna jira sosai kafin a amsa waya."], ["Igbo", "Ndị ahịa na-echere ogologo oge tupu aza ekwentị."],
  ["French", "Les commandes sont perdues entre le téléphone et l'entrepôt."], ["German", "Der Wert der Bestellungen wird täglich falsch erfasst."],
  ["Arabic", "العملاء ينتظرون وقتا طويلا قبل الرد على الهاتف"], ["Chinese", "客户经常打不通诊所的电话，因此失去很多预约"],
  ["numbers inside", "They lose ₦2,000,000 monthly because 340 orders arrive by WhatsApp."], ["normal detail", sentences(600)], ["5,000 characters", sentences(5000)],
];
export const usableScopes: [string, string][] = [
  ["four words", "An order tracking portal."], ["with an acronym", "CRM data migration"], ["three words", "New booking system"], ["a list", "- Website\n- Reception dashboard\n- Staff training"],
  ["a product name", "Xero and Shopify integration"], ["Yoruba", "Ohun èlò ìforúkọsílẹ̀ aláìsàn"], ["Chinese", "在线预约网站和前台系统"],
];
