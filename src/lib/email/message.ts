// The wording of the supplied client email template. Built here, not stored with the provider.
const PLACE = "{link}";

export const subjectFor = (companyName: string) => `Proposal for ${companyName}`.replace(/[\r\n]+/g, " ").slice(0, 300);

export function bodyTemplate(clientName: string, salespersonName: string, attached: boolean): string {
  // Braces typed into a name must not look like the place for the link.
  const plain = (value: string) => value.replace(/[{}\r\n]+/g, " ").trim();
  return `Hi ${plain(clientName)},

Thanks again for taking the time to speak with us. Based on our conversation, we have put together a customized proposal for your review.

You can view the proposal here: ${PLACE}

${attached ? "A copy is also attached as a PDF. " : ""}This document outlines the project scope, timeline, pricing details, and recommended approach.

If you have any questions or would like to make adjustments, feel free to reach out. We are happy to iterate with you.

Looking forward to hearing your thoughts.

Best regards,

${plain(salespersonName)}

Koya Talent`;
}

const escape = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The plain and HTML forms of the same words. The same input always gives the same output. */
export function fillBody(template: string, link: string) {
  const text = template.replace(PLACE, () => link);
  const html = template.split(/\n{2,}/).map((paragraph) =>
    `<p>${escape(paragraph).replace(PLACE, () => `<a href="${escape(link)}">${escape(link)}</a>`).replace(/\n/g, "<br>")}</p>`).join("\n");
  return { text, html };
}
