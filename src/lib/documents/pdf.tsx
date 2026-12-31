import "server-only";
import path from "node:path";
import { Document, Font, Page, renderToBuffer, StyleSheet, Text, View } from "@react-pdf/renderer";
import { visibleSections } from "@/lib/generation/visible";
import { formatDate } from "@/lib/format";

export type ProposalDocument = {
  clientName: string; companyName: string; salespersonName: string; dateOfCall: string;
  sections: Record<string, string>;
};

// A bundled font, because the built-in PDF fonts have no naira sign.
const font = (name: string) => path.join(process.cwd(), "src", "assets", "fonts", name);
let registered = false;
function register() {
  if (registered) return;
  Font.register({ family: "Noto Sans", fonts: [{ src: font("NotoSans-Regular.ttf") }, { src: font("NotoSans-Bold.ttf"), fontWeight: 700 }] });
  // Words are never hyphenated. One too long for a line is broken into pieces.
  Font.registerHyphenationCallback((word) => (word.length > 40 ? word.match(/.{1,20}/gu)! : [word]));
  registered = true;
}

const teal = "#134e4a";
const styles = StyleSheet.create({
  page: { fontFamily: "Noto Sans", fontSize: 10.5, paddingTop: 52, paddingBottom: 56, paddingHorizontal: 56, color: "#1c1917" },
  brand: { fontSize: 10, fontWeight: 700, color: teal, marginBottom: 14 },
  title: { fontSize: 20, fontWeight: 700, color: teal, lineHeight: 1.3 },
  meta: { marginTop: 2, color: "#57534e" },
  heading: { fontSize: 13, fontWeight: 700, color: teal, marginTop: 12, marginBottom: 5, borderBottomWidth: 0.75, borderBottomColor: "#d6d3d1", paddingBottom: 3 },
  subheading: { fontWeight: 700, marginTop: 6, marginBottom: 2 },
  // A line height needs the size beside it, or the library measures it against its own default.
  paragraph: { marginBottom: 5, fontSize: 10.5, lineHeight: 1.45 },
  item: { flexDirection: "row", marginBottom: 3 },
  bullet: { width: 14 },
  itemText: { flex: 1, fontSize: 10.5, lineHeight: 1.45 },
  closing: { marginTop: 14 },
  footer: { position: "absolute", bottom: 28, left: 56, right: 56, flexDirection: "row", justifyContent: "space-between", fontSize: 8.5, color: "#78716c" },
  watermark: { position: "absolute", top: 330, left: 0, right: 0, textAlign: "center", fontSize: 130, fontWeight: 700, color: "#b91c1c", opacity: 0.16, transform: "rotate(-35deg)" },
  draftNote: { position: "absolute", top: 24, left: 56, right: 56, textAlign: "center", fontSize: 9, fontWeight: 700, color: "#b91c1c" },
});

/** Plain text only: paragraphs, and lines starting "- " as list items. Nothing is read as markup. */
function Body({ text }: { text: string }) {
  if (!text.trim()) return <Text style={styles.paragraph}>Not written yet.</Text>;
  return text.split(/\n{2,}/).map((block, index) => {
    const lines = block.split("\n").filter((line) => line.trim());
    if (lines.length > 0 && lines.every((line) => line.startsWith("- "))) {
      return (
        <View key={index} style={styles.paragraph}>
          {lines.map((line, at) => (
            <View key={at} style={styles.item} wrap={false}><Text style={styles.bullet}>•</Text><Text style={styles.itemText}>{line.slice(2)}</Text></View>
          ))}
        </View>
      );
    }
    return <Text key={index} style={styles.paragraph}>{block}</Text>;
  });
}

/** The structure of the supplied proposal template. Internal notes, flags and sources are never included. */
export function renderProposal(proposal: ProposalDocument, { draft }: { draft: boolean }): Promise<Buffer> {
  register();
  const { clientName, companyName, salespersonName, dateOfCall, sections } = proposal;
  return renderToBuffer(
    <Document title={`Proposal for ${clientName}`} author="Koya Talent" creator="Koya Talent">
      <Page size="A4" style={styles.page}>
        {draft && <Text style={styles.watermark} fixed>DRAFT</Text>}
        {draft && <Text style={styles.draftNote} fixed>DRAFT: not approved. Not for sending to a client.</Text>}
        <Text style={styles.brand}>KOYA TALENT</Text>
        <Text style={styles.title}>Proposal for {clientName}</Text>
        <Text style={styles.meta}>{companyName}</Text>
        <Text style={styles.meta}>Prepared by {salespersonName}</Text>
        <Text style={styles.meta}>Date: {dateOfCall ? formatDate(dateOfCall) : "Not recorded"}</Text>
        {visibleSections.map(({ key, title, parts }, index) => (
          /* A short section stays whole, so a heading is never left alone at the foot of a page. */
          <View key={key} wrap={parts.reduce((length, [part]) => length + (sections[part]?.length ?? 0), 0) > 900}>
            <Text style={styles.heading} minPresenceAhead={48}>{index + 1}. {title}</Text>
            {parts.map(([part, name]) => (
              <View key={part}>
                {name && <Text style={styles.subheading} minPresenceAhead={32}>{name === "Project scope" ? "Project Scope" : "Recommended Approach"}</Text>}
                <Body text={sections[part] ?? ""} />
              </View>
            ))}
          </View>
        ))}
        <View style={styles.closing} wrap={false}>
          <Text style={styles.paragraph}>Looking forward to working together.</Text>
          <Text>Warm regards,</Text>
          <Text>{salespersonName}</Text>
          <Text>Koya Talent</Text>
        </View>
        <View style={styles.footer} fixed>
          <Text>Koya Talent. Proposal for {companyName}</Text>
          <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        </View>
      </Page>
    </Document>,
  );
}
