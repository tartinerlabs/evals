The proxy echoes request headers onto the response outside Vercel.

When the app runs outside Vercel (`process.env.VERCEL` unset, e.g. local or self-hosted), `proxy()` in `apps/web/src/proxy.ts` copies every request header it builds onto the response as well as passing it to the app. A server action POST therefore gets its own `content-type`, `next-action` and `accept` headers echoed back on the response, along with the `Content-Security-Policy` and `x-nonce` the proxy adds.

Expected behaviour:

- The headers the proxy builds (including `x-nonce`) are passed to the app as request headers only, in every environment.
- The response does not carry the request's `content-type`, `next-action` or `accept`, nor the `Content-Security-Policy` or `x-nonce` headers.
