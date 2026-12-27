// Reads a dropped email in the browser: .eml (any mail program), .msg (Outlook)
// or pasted text. Returns the parts Rollie needs plus the attachments, so
// drawings attached to the email can be read too. Nothing is uploaded here.

const MAX_ATTACH = 25 * 1024 * 1024;

const nameOf = (a) => [a?.name, a?.address ? `<${a.address}>` : ""].filter(Boolean).join(" ");

function htmlToText(html) {
  const doc = new DOMParser().parseFromString(html || "", "text/html");
  doc.querySelectorAll("style,script,head").forEach((n) => n.remove());
  doc.querySelectorAll("br").forEach((n) => n.replaceWith("\n"));
  doc.querySelectorAll("p,div,tr,li,h1,h2,h3").forEach((n) => n.append("\n"));
  return (doc.body?.textContent || "").replace(/\n{3,}/g, "\n\n").trim();
}

async function readEml(buf) {
  const PostalMime = (await import("postal-mime")).default;
  const m = await PostalMime.parse(buf);
  return {
    subject: m.subject || "",
    from: nameOf(m.from),
    fromAddress: m.from?.address || "",
    to: (m.to || []).map(nameOf).join(", "),
    date: m.date || "",
    text: (m.text || htmlToText(m.html)).trim(),
    attachments: (m.attachments || [])
      .filter((a) => a.filename && a.disposition !== "inline")
      .map((a) => ({ name: a.filename, type: a.mimeType || "", bytes: a.content instanceof ArrayBuffer ? new Uint8Array(a.content) : new TextEncoder().encode(String(a.content || "")) })),
  };
}

async function readMsg(buf) {
  const MsgReader = (await import("@kenjiuno/msgreader")).default;
  const r = new MsgReader(buf);
  const d = r.getFileData();
  return {
    subject: d.subject || "",
    from: [d.senderName, d.senderEmail ? `<${d.senderEmail}>` : ""].filter(Boolean).join(" "),
    fromAddress: d.senderSmtpAddress || d.senderEmail || "",
    to: (d.recipients || []).map((x) => [x.name, x.email ? `<${x.email}>` : ""].filter(Boolean).join(" ")).join(", "),
    date: d.messageDeliveryTime || d.clientSubmitTime || "",
    text: (d.body || "").trim(),
    attachments: (d.attachments || [])
      .filter((a) => !a.innerMsgContent && (a.fileName || a.fileNameShort))
      .map((a) => {
        const x = r.getAttachment(a);
        return { name: x.fileName || a.fileName || a.fileNameShort, type: a.attachMimeTag || "", bytes: x.content };
      }),
  };
}

/** Pasted text: pick out the usual header lines if they were copied too. */
export function fromText(raw) {
  const text = String(raw || "").trim();
  const head = (k) => text.match(new RegExp(`^${k}:\\s*(.+)$`, "im"))?.[1]?.trim() || "";
  const from = head("From");
  return { subject: head("Subject"), from, fromAddress: from.match(/[\w.+-]+@[\w-]+\.[\w.-]+/)?.[0] || "", to: head("To"), date: head("(?:Date|Sent)"), text, attachments: [] };
}

export async function readEmailFile(file) {
  const buf = await file.arrayBuffer();
  const name = file.name.toLowerCase();
  let mail;
  if (name.endsWith(".msg")) mail = await readMsg(buf);
  else if (name.endsWith(".eml") || file.type === "message/rfc822") mail = await readEml(buf);
  else mail = fromText(new TextDecoder().decode(buf));
  mail.attachments = mail.attachments.filter((a) => a.bytes && a.bytes.byteLength <= MAX_ATTACH);
  return mail;
}

export const isPdf = (a) => /\.pdf$/i.test(a.name) || a.type === "application/pdf";
export const isStep = (a) => /\.(step|stp)$/i.test(a.name);
export const isImage = (a) => /\.(png|jpe?g|webp|gif)$/i.test(a.name) || /^image\//.test(a.type);
