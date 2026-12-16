# @sequenzy/payload-email

Official [Sequenzy](https://sequenzy.com) transactional email adapter for Payload CMS v3. Zero runtime dependencies (uses native `fetch`).

## Installation

```bash
npm install @sequenzy/payload-email
```

Or install directly from GitHub until published to npm:

```bash
npm install github:Sequenzy/payload-email-sequenzy
```

## Configuration

In `payload.config.ts`:

```ts
import { buildConfig } from "payload";
import { sequenzyAdapter } from "@sequenzy/payload-email";

export default buildConfig({
  email: sequenzyAdapter({
    apiKey: process.env.SEQUENZY_API_KEY || "",
    defaultFromAddress: "no-reply@example.com",
    defaultFromName: "Your App",
  }),
});
```

## Features

- Direct HTTP REST delivery (`POST https://api.sequenzy.com/api/v1/transactional/send`) — serverless and Edge friendly
- RFC 5322 display-name escaping, `cc`, `bcc`, `replyTo`, custom `headers`, and Base64/Buffer `attachments`
- Escaped plain-text fallback when `html` is omitted
- `overrideRecipientAddress` option for staging environments
- Blocks redirects (`redirect: "error"`) and validates `success === true && emailSendId`

## License

MIT
