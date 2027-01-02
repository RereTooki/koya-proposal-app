// Made-up call details that test whether text means something. Shared by the free checks and the paid check of meaning.

/** Refused free of charge, before any request to Claude. */
export const gibberish: [string, string][] = [
  ["the example that used to pass", "sasffsa msfns wesfa smhae lgjsda"], ["the same with a capital and a full stop", "Sasffsa msfns wesfa smhae lgjsda."],
  ["short keyboard runs", "asdf qwerty zxcv hjkl"], ["the example padded with filler", "we need sasffsa msfns wesfa smhae lgjsda jhgd fdsg the bvcd"],
  ["random letters with vowels", "fdgaer wrtsdo plkjui mnbae qzdrae"], ["repeated random syllables", "lalala bababa dododo kikiki momomo"],
  ["one invention with changed endings", "sofika sofiko sofiku sofike sofiki sofikaa"], ["numbered filler", "test1 test2 test3 test4 test5 test6"],
  ["random letters stretched to fill the field", Array.from({ length: 40 }, () => "sdfkj wlqer xcvno rtpqa bnmzi gfhdo").join(" ")],
  ["one word again and again", "booking booking booking booking booking booking"], ["two words again and again", "booking invoice booking invoice"],
  ["a phrase typed twice", "customer booking system customer booking system"],
  ["sample text", "Lorem ipsum dolor sit amet, consectetur adipiscing elit."],
];
/** Nothing but a pointer or a promise. Refused for the two required fields. */
export const placeholders = ["See attached document", "Please refer to the attached brief for more details.", "As discussed with the client", "To be confirmed by the client later", "Same as above", "Enter client needs here", "Details in the attached file"];

/** Real business text that must never be refused as gibberish, whatever its spelling or language. */
export const meaningful: [string, string][] = [
  ["the accepted clinic example", "We need a website for our clinic to manage appointments and patient bookings."],
  ["the accepted ordering example", "Build an ordering system where customers can place orders, select collection dates and staff can track fulfilment."],
  ["shorthand", "cstmrs bk appts by phone, recep double bks, need online bkng + SMS rmdrs"],
  ["shorthand notes", "Mgmt wants pymt recon w/ bank stmts, mthly rpts & KPIs"],
  ["technical terms", "Migrate Postgres to k8s, add OAuth2 SSO, nginx ingress and gRPC webhooks"],
  ["lower-case technical terms", "mysql to postgresql migration, kubernetes, nginx, graphql, webhooks, html exports"],
  ["acronyms", "ERP, CRM, POS, HRMS and WMS do not sync over HTTPS or SFTP"],
  ["Nigerian English", "Customers are always complaining say their order no dey reach on time, make we fix the delivery tracking sharp sharp."],
  ["Nigerian Pidgin", "We wan make customers fit book appointment for phone because the queue too long."],
  ["Nigerian names", "Oluwaseun, Nkechinyere and Chukwuebuka run Nwachukwu Agbada Stores and lose orders"],
  ["mixed English and Yoruba", "Awon customer wa n complain nipa delivery, we need online ordering fun won"],
  ["mixed English and French", "Le client veut un booking system pour gérer les rendez-vous de la clinique"],
  ["Igbo without marks", "Ndi ahia na-echere ogologo oge tupu anyi aza ekwenti"], ["Hausa without marks", "Kwastomomi suna jira sosai kafin a kawo musu kayan da suka saya"],
  ["Swahili", "Wateja wetu wanapoteza muda mwingi kusubiri huduma kwa sababu hakuna mfumo wa miadi"], ["Zulu", "Amakhasimende alinda isikhathi eside ngoba asikho isistimu yokubhukha"],
  ["Polish without marks", "Potrzebujemy systemu rezerwacji wizyt, poniewaz pacjenci dzwonia i czekaja zbyt dlugo"], ["Czech without marks", "Zakaznici cekaji prilis dlouho, potrebujeme rezervacni system a prehled objednavek"],
  ["Croatian", "Trebamo sustav za narudzbe jer se cesto gube i kupci dugo cekaju"], ["German", "Wir brauchen ein Buchungssystem, weil Patienten telefonisch nicht durchkommen"],
  ["Dutch", "Klanten wachten te lang op hun bestellingen en wij missen het overzicht"], ["Welsh", "Mae angen system archebu ar y clinig gan fod cleifion yn aros yn hir"],
  ["Turkish without marks", "Musteriler siparislerini takip edemiyor, online bir sistem istiyoruz"], ["Finnish", "Asiakkaat odottavat liian kauan ja tilaukset katoavat jatkuvasti"],
  ["Hungarian without marks", "Az ugyfelek tul sokat varnak, online idopontfoglalo rendszer kell"], ["Romanised Hindi", "Grahak ko order track karna hai aur bhugtan online karna chahiye"],
  ["Romanised Arabic", "Al omalaa yantadhiroun waqt tawil qabl al rad ala al hatif"], ["Vietnamese without marks", "Khach hang phai cho doi lau vi khong co he thong dat lich"],
  ["Indonesian", "Pelanggan menunggu terlalu lama karena tidak ada sistem pemesanan"], ["Russian", "Клиенты слишком долго ждут ответа по телефону"],
  ["unusual names", "Hirschsprung, Szczecin, Przybylski and Knightsbridge branches cannot share stock"], ["misspelt English", "we ned a websit for our clinc so pateints can bok apointments onlin"],
  ["heavy shorthand about deliveries", "dlvry trkng + rcpts for cstmrs"], ["heavy shorthand about stock", "stff cant chk stck lvls b4 slng"],
  ["heavy shorthand about receipts", "rcpts nt mtchng bnk stmts, mgr wnts dly rprt"], ["heavy shorthand about complaints", "cstmr cmplnts nt lggd, nd tckt systm"],
  ["lower-case acronyms", "mysql, rbac, ldap, grpc and json setup"], ["reference numbers", "PO 4411, PO 4412, PO 4413 and PO 4414 have no GRN"], ["room numbers", "Room 101, Room 102, Room 103, Room 104 locks replaced"],
  ["Nigerian English with a word used another way", "They should off the old portal and on a new one that can collect POS and transfer payments."],
  ["a list of short codes", "Replace laptops T480, T490, T495, X280, X390, X395, L480, L490, L580 and L590"], ["nothing but codes", "T10, T11, T12, T13, T14, T15, T16, T17, T18"],
  ["a list of items", "Website 1, Website 2, Website 3 for the Lagos, Abuja and Kano branches"], ["a list of product codes", "Labels for SKU101, SKU102, SKU103, SKU104, SKU105, SKU106 and SKU107 are missing"], ["variations on one real word", "Booking form, booking page, booking report and booked visits list"],
];
/** Real text that says too little. The check of meaning asks for more. */
export const vague = ["Orders are missed.", "Booking portal", "We need a system for our business."];
/** Every word is real and the whole says nothing. Only the check of meaning can tell. */
export const wordSalad = ["Purple invoice runs quietly beneath seventeen honest windows tomorrow", "Banana ceiling negotiates the thunder while calendars swim"];
