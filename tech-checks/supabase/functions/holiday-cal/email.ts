// holiday-cal emails: the customer form email and reminder (COS theme, same look as the Christmas 2026 email that
// James approved on 10 Dec), and short plain notes to James. Built here, sent as-is through the Gmail API from
// James's own mailbox, so his signature appears once (in the black footer) and links stay direct.
import { answerLink, dayText, windowText } from "./rules.ts";

export const SENDER = "jmartin@camerasonsite.com";
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const SIGNATURE_TEXT = "Thank you,\nJames Martin\nOperations Manager\nCameras Onsite LLC\n9949 West Sam Houston Pkwy N\nHouston Texas 77064\nCell: (346) 314-9208\nOffice: (281) 517-7600\nhttps://www.camerasonsite.com/";

export type FormMail = { holiday: string; site: string; token: string; start: string; end: string; answerBy: string; reminder: boolean };

export function formEmail(m: FormMail) {
  const link = answerLink(m.token), win = windowText(m.start, m.end), by = dayText(m.answerBy);
  const RED = "#D01A00", BLACK = "#000000", INK = "#1a1a1a", MUTED = "#5f5f5f";
  const LOGO = "https://ci3.googleusercontent.com/mail-sig/AIorK4zpcg81EGG1WwEcbN4iim0qBoytbWSHuPX1ytl58U9YDm7_rrR0sXtn4TmGJxUC1XZ2DHUh23KreIds";
  const font = "font-family:Arial,Helvetica,sans-serif;";
  const option = (title: string, when: string, accent: string) => `
      <tr><td style="padding:0 0 10px 0;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;background:#f6f6f6;">
          <tr><td width="6" style="background:${accent};font-size:0;line-height:0;">&nbsp;</td>
              <td style="padding:12px 16px;${font}">
                <div style="font-size:16px;font-weight:bold;color:${INK};">${title}</div>
                <div style="font-size:14px;color:${MUTED};padding-top:3px;">${when}</div>
              </td></tr>
        </table>
      </td></tr>`;
  const subject = `${m.reminder ? "Reminder: " : ""}${m.holiday} camera monitoring for your site - please choose by ${by.replace(/^\w+, /, "")}`;
  const html = `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"></head>
<body style="margin:0;padding:0;background:#ececec;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#ececec;">
 <tr><td align="center" style="padding:24px 12px;">
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border-collapse:collapse;">
   <tr><td align="center" bgcolor="${BLACK}" style="background:${BLACK};padding:22px 20px;">
     <img src="${LOGO}" width="230" alt="Cameras Onsite" style="display:block;width:230px;max-width:70%;height:auto;border:0;">
   </td></tr>
   <tr><td style="background:${RED};height:6px;font-size:0;line-height:0;">&nbsp;</td></tr>
   <tr><td style="padding:30px 32px 6px 32px;${font}">
     <div style="font-size:13px;font-weight:bold;letter-spacing:2px;color:${RED};text-transform:uppercase;">${m.reminder ? "Reminder &middot; " : ""}${esc(m.holiday)}</div>
     <div style="font-size:28px;font-weight:bold;color:${INK};padding-top:6px;line-height:1.2;">Holiday camera monitoring</div>
     <div style="padding-top:14px;"><span style="display:inline-block;background:${BLACK};color:#ffffff;font-size:14px;font-weight:bold;padding:7px 12px;border-radius:4px;">Site: ${esc(m.site)}</span></div>
   </td></tr>
   <tr><td style="padding:18px 32px 8px 32px;${font}font-size:16px;line-height:1.55;color:${INK};">
     Hello,<br><br>
     ${m.reminder ? `Quick reminder: we have not received your ${esc(m.holiday)} choice for this site yet. <b>Please choose by ${esc(by)}.</b> If we don't hear from you, your site keeps its normal schedule.` : `Cameras Onsite will set your site's camera monitoring for ${esc(m.holiday)} based on your answer. It takes less than a minute: press the red button and pick one option. <b>Please choose by ${esc(by)}.</b>`}
   </td></tr>
   <tr><td style="padding:18px 32px 24px 32px;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto;">
        <tr><td align="center" bgcolor="${RED}" style="background:${RED};border-radius:6px;">
          <a href="${esc(link)}" style="display:inline-block;padding:16px 34px;${font}font-size:18px;font-weight:bold;color:#ffffff;text-decoration:none;letter-spacing:0.5px;">CHOOSE YOUR HOLIDAY MONITORING</a>
        </td></tr>
      </table>
   </td></tr>
   <tr><td style="padding:0 32px 6px 32px;${font}font-size:13px;font-weight:bold;letter-spacing:1px;color:${MUTED};text-transform:uppercase;">Your options</td></tr>
   <tr><td style="padding:6px 32px 8px 32px;">
     <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
      ${option("No change", "Keep your normal schedule", "#9a9a9a")}
      ${option("Closed for " + esc(m.holiday), "24-hour monitoring " + esc(win), RED)}
      ${option("Different days or times", "Pick the day and time you close and the day and time you are back to work. We set it for you.", BLACK)}
     </table>
   </td></tr>
   <tr><td style="padding:10px 32px 8px 32px;${font}font-size:14px;line-height:1.55;color:${MUTED};">
     Your site is already filled in on the page. Times are your site's local time, and your normal schedule comes back on its own after the holiday.
     Questions? Just reply to this email.
   </td></tr>
   <tr><td style="padding:6px 32px 26px 32px;${font}font-size:12px;line-height:1.5;color:${MUTED};">
     Button not working? Open this link: <a href="${esc(link)}" style="color:${RED};word-break:break-all;">${esc(link)}</a>
   </td></tr>
   <tr><td style="background:${RED};height:4px;font-size:0;line-height:0;">&nbsp;</td></tr>
   <tr><td bgcolor="${BLACK}" style="background:${BLACK};padding:22px 32px;${font}color:#ffffff;">
     <div style="font-size:14px;color:#cfcfcf;">Thank you,</div>
     <div style="font-size:18px;font-weight:bold;padding-top:4px;">James Martin</div>
     <div style="font-size:14px;color:#cfcfcf;padding-top:2px;">Operations Manager, Cameras Onsite LLC</div>
     <div style="font-size:14px;color:#cfcfcf;padding-top:10px;line-height:1.6;">
       9949 West Sam Houston Pkwy N, Houston, Texas 77064<br>
       Cell: <a href="tel:+13463149208" style="color:#ffffff;text-decoration:none;">(346) 314-9208</a> &nbsp;|&nbsp; Office: <a href="tel:+12815177600" style="color:#ffffff;text-decoration:none;">(281) 517-7600</a><br>
       <a href="https://www.camerasonsite.com/" style="color:${RED};font-weight:bold;text-decoration:none;">camerasonsite.com</a>
     </div>
   </td></tr>
  </table>
 </td></tr>
</table>
</body></html>`;
  const text = `Hello,

${m.reminder ? `Quick reminder: we have not received your ${m.holiday} choice for this site yet. Please choose by ${by}. If we don't hear from you, your site keeps its normal schedule.` : `Cameras Onsite will set your site's camera monitoring for ${m.holiday} based on your answer. Please choose one option for your site by ${by}.`}

Site: ${m.site}

- No change - keep your normal schedule
- Closed for ${m.holiday} - 24-hour monitoring ${win}
- Different days or times - pick the day and time you close and the day and time you are back to work

Choose here:
${link}

Your site is already filled in on the page. Times are your site's local time, and your normal schedule comes back on its own after the holiday.

If you have questions, just reply to this email.

${SIGNATURE_TEXT}`;
  return { subject, html, text };
}

const b64 = (s: string) => btoa(unescape(encodeURIComponent(s)));
const wrap = (s: string) => s.replace(/.{1,76}/g, "$&\r\n");
/** A MIME message for the Gmail API (base64url). */
export function rawMessage(to: string[], cc: string[], subject: string, html: string | null, text: string) {
  const boundary = "cos-holiday-" + crypto.randomUUID();
  const head = [`From: "James Martin" <${SENDER}>`, `To: ${to.join(", ")}`, ...(cc.length ? [`Cc: ${cc.join(", ")}`] : []),
    `Subject: =?UTF-8?B?${b64(subject.replace(/[\r\n]/g, " "))}?=`, "MIME-Version: 1.0"];
  const mime = html
    ? [...head, `Content-Type: multipart/alternative; boundary="${boundary}"`, "",
       `--${boundary}`, "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", wrap(b64(text.replace(/\r?\n/g, "\r\n"))),
       `--${boundary}`, "Content-Type: text/html; charset=UTF-8", "Content-Transfer-Encoding: base64", "", wrap(b64(html)),
       `--${boundary}--`, ""].join("\r\n")
    : [...head, "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", wrap(b64(text.replace(/\r?\n/g, "\r\n")))].join("\r\n");
  return b64(mime).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
