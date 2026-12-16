import { describe, expect, test } from "bun:test";
import { sequenzyAdapter } from "../src/index.js";

describe("@sequenzy/payload-email", () => {
  test("sends HTML email with defaultFrom, attachments, and receipt verification", async () => {
    let captured: { url: string; init: RequestInit; body: Record<string, unknown> } | undefined;
    const mockFetch = (async (url: string | URL | Request, init?: RequestInit) => {
      captured = { url: String(url), init: init!, body: JSON.parse(String(init?.body)) };
      return new Response(JSON.stringify({ success: true, emailSendId: "send_payload_1" }), { status: 200 });
    }) as typeof fetch;

    const adapter = sequenzyAdapter({
      apiKey: "sq_test_key",
      defaultFromAddress: "noreply@example.com",
      defaultFromName: "Acme, Inc.",
      fetch: mockFetch,
    })();

    expect(adapter.name).toBe("sequenzy-rest");
    const result = await adapter.sendEmail({
      to: [{ name: "Ada", address: "ada@example.com" }],
      subject: "Reset password",
      html: "<p>Click here</p>",
      replyTo: "support@example.com",
      attachments: [{ filename: "doc.txt", content: Buffer.from("abc"), contentType: "text/plain" }],
    });

    expect(result.emailSendId).toBe("send_payload_1");
    expect(captured?.url).toBe("https://api.sequenzy.com/api/v1/transactional/send");
    expect(captured?.init.redirect).toBe("error");
    expect(captured?.body).toEqual({
      from: '"Acme, Inc." <noreply@example.com>',
      to: ["Ada <ada@example.com>"],
      subject: "Reset password",
      body: "<p>Click here</p>",
      replyTo: "support@example.com",
      attachments: [{ filename: "doc.txt", content: "YWJj", contentType: "text/plain" }],
    });
  });

  test("supports overrideRecipientAddress, escaped plain text fallback, and rejects missing receipt", async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const mockFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    }) as typeof fetch;

    const adapter = sequenzyAdapter({
      apiKey: "sq_test_key",
      defaultFromAddress: "noreply@example.com",
      defaultFromName: "Acme",
      overrideRecipientAddress: "staging@example.com",
      fetch: mockFetch,
    })();

    await expect(
      adapter.sendEmail({ to: "real@example.com", subject: "Test", text: "Hello <world>" })
    ).rejects.toThrow(/missing emailSendId/);

    expect(bodies[0]?.to).toEqual(["staging@example.com"]);
    expect(bodies[0]?.body).toBe("<pre>Hello &lt;world&gt;</pre>");
  });
});
