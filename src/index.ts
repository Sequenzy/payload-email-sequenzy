export const DEFAULT_BASE_URL = "https://api.sequenzy.com/api/v1";
export const DEFAULT_TIMEOUT_MS = 15_000;

export type AddressObject = {
  address: string;
  name?: string;
};

export type EmailAddressInput = string | AddressObject | Array<string | AddressObject>;

export type PayloadAttachmentInput = {
  filename?: string;
  content?: string | Buffer | Uint8Array;
  contentType?: string;
  encoding?: string;
  cid?: string;
};

export type PayloadSendEmailOptions = {
  to?: EmailAddressInput;
  from?: string | AddressObject;
  cc?: EmailAddressInput;
  bcc?: EmailAddressInput;
  replyTo?: EmailAddressInput;
  subject?: string;
  html?: string | Buffer;
  text?: string | Buffer;
  headers?: Record<string, string>;
  attachments?: PayloadAttachmentInput[];
};

export type SequenzyResponse = {
  success: true;
  emailSendId: string;
  jobId?: string;
};

export type SequenzyAdapterArgs = {
  apiKey: string;
  defaultFromAddress: string;
  defaultFromName: string;
  /** Optional API base URL override (defaults to https://api.sequenzy.com/api/v1). */
  baseUrl?: string;
  /** Optional HTTP request timeout in milliseconds (defaults to 15000). */
  timeoutMs?: number;
  /** Override all outgoing recipients (useful for staging/testing). */
  overrideRecipientAddress?: string;
  /** Optional custom fetch implementation for testing. */
  fetch?: typeof globalThis.fetch;
};

export type InitializedSequenzyAdapter = {
  name: string;
  defaultFromAddress: string;
  defaultFromName: string;
  sendEmail: (message: PayloadSendEmailOptions) => Promise<SequenzyResponse>;
};

export type SequenzyEmailAdapter = (_args?: { payload?: unknown }) => InitializedSequenzyAdapter;

export class SequenzyEmailError extends Error {
  status: number;
  data?: unknown;

  constructor(message: string, status: number, data?: unknown) {
    super(message);
    this.name = "SequenzyEmailError";
    this.status = status;
    this.data = data;
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatSingleAddress(addr: string | AddressObject): string {
  if (typeof addr === "string") return addr.trim();
  const email = addr.address.trim();
  const rawName = (addr.name || "").replace(/[\r\n\0]+/g, " ").trim();
  if (!rawName) return email;
  if (/[\\"<>,;:()@[\].]/.test(rawName)) {
    const escaped = rawName.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    return `"${escaped}" <${email}>`;
  }
  return `${rawName} <${email}>`;
}

function mapAddresses(input?: EmailAddressInput): string[] | undefined {
  if (!input) return undefined;
  const arr = Array.isArray(input) ? input : [input];
  const mapped = arr.map(formatSingleAddress).filter(Boolean);
  return mapped.length > 0 ? mapped : undefined;
}

function mapAttachments(attachments?: PayloadAttachmentInput[]) {
  if (!attachments || attachments.length === 0) return undefined;
  return attachments.map((att, idx) => {
    const filename = att.filename || `attachment-${idx + 1}`;
    let content: string;
    if (Buffer.isBuffer(att.content)) {
      content = att.content.toString("base64");
    } else if (att.content instanceof Uint8Array) {
      content = Buffer.from(att.content).toString("base64");
    } else if (typeof att.content === "string") {
      content = att.encoding === "base64" ? att.content : Buffer.from(att.content, "utf8").toString("base64");
    } else {
      throw new SequenzyEmailError(`Attachment "${filename}" is missing content`, 400);
    }
    return {
      filename,
      content,
      ...(att.contentType ? { contentType: att.contentType } : {}),
      ...(att.cid ? { contentId: att.cid } : {}),
    };
  });
}

export function sequenzyAdapter(args: SequenzyAdapterArgs): SequenzyEmailAdapter {
  const apiKey = args.apiKey?.trim();
  if (!apiKey) {
    throw new Error("sequenzyAdapter requires a non-empty apiKey");
  }
  const baseUrl = (args.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, "");
  const timeoutMs = args.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const fetchImpl = args.fetch ?? globalThis.fetch;

  return () => ({
    name: "sequenzy-rest",
    defaultFromAddress: args.defaultFromAddress,
    defaultFromName: args.defaultFromName,
    sendEmail: async (message: PayloadSendEmailOptions): Promise<SequenzyResponse> => {
      const to = args.overrideRecipientAddress
        ? [args.overrideRecipientAddress]
        : mapAddresses(message.to);
      if (!to || to.length === 0) {
        throw new SequenzyEmailError("Missing recipient address in message.to", 400);
      }

      const from = message.from
        ? formatSingleAddress(message.from)
        : formatSingleAddress({ name: args.defaultFromName, address: args.defaultFromAddress });

      const htmlStr = message.html ? message.html.toString() : "";
      const textStr = message.text ? message.text.toString() : "";
      const bodyHtml = htmlStr.length > 0 ? htmlStr : textStr.length > 0 ? `<pre>${escapeHtml(textStr)}</pre>` : "<p></p>";

      const cc = mapAddresses(message.cc);
      const bcc = mapAddresses(message.bcc);
      const replyToList = mapAddresses(message.replyTo);
      const attachments = mapAttachments(message.attachments);

      const payload: Record<string, unknown> = {
        from,
        to,
        subject: message.subject || "(no subject)",
        body: bodyHtml,
      };
      if (cc) payload.cc = cc;
      if (bcc) payload.bcc = bcc;
      if (replyToList && replyToList.length > 0) payload.replyTo = replyToList[0];
      if (message.headers && Object.keys(message.headers).length > 0) payload.headers = message.headers;
      if (attachments) payload.attachments = attachments;

      const res = await fetchImpl(`${baseUrl}/transactional/send`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          Accept: "application/json",
          "User-Agent": "@sequenzy/payload-email/1.0.0",
        },
        body: JSON.stringify(payload),
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      });

      const rawBody = await res.text();
      let data: Record<string, unknown> | undefined;
      if (rawBody) {
        try {
          data = JSON.parse(rawBody) as Record<string, unknown>;
        } catch {
          // non-JSON response handled below
        }
      }

      if (!res.ok) {
        const detail =
          (data && typeof (data.error || data.message) === "string" && String(data.error || data.message)) ||
          rawBody ||
          `HTTP ${res.status}`;
        throw new SequenzyEmailError(`Error sending email via Sequenzy: ${detail}`, res.status, data ?? rawBody);
      }

      if (data?.success !== true || typeof data?.emailSendId !== "string" || data.emailSendId.length === 0) {
        throw new SequenzyEmailError(
          "Sequenzy transactional send response missing emailSendId receipt",
          502,
          data ?? rawBody
        );
      }

      return {
        success: true,
        emailSendId: data.emailSendId,
        ...(typeof data.jobId === "string" ? { jobId: data.jobId } : {}),
      };
    },
  });
}
