# Kickoff Meeting Checklist — SOW 00/11/01/01

Ask Lotus AI Works LLC for these items from **Who supplies what** (p. 14) before starting the 6-hour clock:

1. **Provisioned Git Repository (`00/11/01`)**
   - Repo URL & branch at the accepted version of SOW `00/11/01` (contains `GATEWAY_GUIDE.md`, OpenTofu bring-up scripts, Gateway Lambda/authorizer, Gateway API Template, and tests `A01`–`A10`).
   - `NOTICE.txt` and the repository preamble listing approved open-source components (name, version, license).

2. **Existing Services Integration Details (remember: never paste secrets/keys into AI tools)**
   - **Amazon Cognito:** User Pool ID / Issuer URL, App Client ID, and Region.
   - **Safi Meeting Forest Chat:** Verification endpoint URL, HTTP method, request payload/headers, auth mechanism (e.g., IAM / API key / Cognito token), and response schema for checking whether a caller is currently verified.
   - **Becoming verified:** Exact steps a caller/agent takes after Cognito sign-in to become verified in Meeting Forest (for `GATEWAY_GUIDE.md`).

3. **Test Callers & Revocation (for Tests A01–A10)**
   - Two working test callers before the clock starts:
     1. One **signed-in and verified** caller.
     2. One **signed-in but not verified** caller.
   - How to **end a test caller's verification** mid-run (for test `A03`).

4. **AWS Bring-up & Handover Details**
   - Confirmation of the target AWS Region and how to make Meeting Forest temporarily unreachable from the Gateway for fail-closed test `A05` (e.g., security group / endpoint config / timeout).
   - Where to deliver the frozen Git version, temporary Gateway URL, live test output, `GATEWAY_GUIDE.md`, and `AI_LOG.md`.
