/**
 * Where Cashfree and PayPal send the payment tab when a subscription is approved, declined or closed.
 * The chat tab shows the result (it asks the backend), so this only closes itself. PayPal comes back
 * with GET; Cashfree does not document whether it uses GET or POST.
 */
const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>IndooChat</title>
<style>body{margin:0;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:20px;padding:24px;box-sizing:border-box;text-align:center;font:16px/1.5 system-ui,sans-serif;background:#116B66;color:#fff}a{color:#116B66;background:#fff;border-radius:24px;padding:12px 24px;font-weight:600;text-decoration:none}</style></head>
<body><p>You can close this tab and go back to IndooChat.</p><a href="/chat">Open IndooChat</a>
<script>if(window.opener)window.close()</script></body></html>`;

const page = () => new Response(PAGE, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });

export const GET = page;
export const POST = page;
