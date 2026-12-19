# G03-L0 isolated Browser observation

- Date: 2026-12-03 (Asia/Hong_Kong)
- Route: `http://ns-g03-l0-preflight-20261203b.localhost:15457/`
- Browser: existing Chrome window; opened a new tab and used the isolated route.
- Visual result: North Star loaded the blank synthetic plan (`我的計劃`) and its default new conversation. The UI displayed the local-only storage badge and no imported financial data.
- Reload result: navigating back to the same root URL after an intentional direct navigation to `/api/health` returned to the application successfully. The direct API navigation itself returned the expected session error because the browser address-bar request did not carry `X-Northstar-Session`; it did not alter plan data.
- Same-instance correlation: the UI route hostname and port exactly match the Portless route recorded by `provider-preflight-readonly-02.json`; that same route returned the recorded HTTP health fingerprint, process PID, plan list and empty finance reads. The browser page and HTTP reads therefore use the same served route and isolated data root.
- No buttons that change consent, connect an account, create data, or send an inference were activated.
- Evidence type: direct visual observation via Windows Browser UI; the screenshot is visible in the Codex work session but is not separately stored as a file.
