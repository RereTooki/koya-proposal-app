# Known limitations

- The real Resend service has not been used yet. Delivery behaviour is tested with a pretend server built from Resend's documentation.
- Webhooks need the deployed app. Until then an email stays Accepted unless a person records what Resend shows.
- The sending-only key cannot look an email up, so unclear sends are settled by an event or by a person.
- A send that failed leaves its unused client link listed; it can be withdrawn.
- A bounced address cannot be corrected without a new version and approval.
- The daily task runs once a day.
- Real Claude has not been run with supporting files (T03, T37, T38).
- PDF creation and file reading have not been run on Vercel.
- No text recognition for scanned documents.
- A client link keeps working after the proposal is edited, until withdrawn.
- An unverified quotation is flagged but does not block submission.
- Accessibility was checked automatically (WCAG 2 A and AA rules) on the main pages; no screen reader or keyboard-only session was done by a person.
- No sign-in throttling beyond Supabase's own.
