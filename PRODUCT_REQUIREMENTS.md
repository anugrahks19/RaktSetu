# RaktSetu product requirements

RaktSetu helps families turn a spoken or forwarded blood request into a reviewed coordination record. Core family and donor access is free. The treating hospital and licensed blood centre retain clinical responsibility.

| Actor | Job |
|---|---|
| Attendant | Speak, upload or type a request, review every critical field, submit, track, share or cancel |
| Hospital coordinator | Compare submitted details with the institutional requisition, verify or reject |
| Blood bank coordinator | Record dated stock observations, invite consenting donors and record units fulfilled |
| Donor | Opt in, set availability, respond and withdraw |
| Volunteer | View permitted coordination summaries |
| Organization admin | Manage institutional roles, settings, reports and plan |
| Platform admin | Review institutions and operational status |

A submitted request requires a selected hospital, blood group, component, unit count and explicit IST deadline. Unknown values remain blank. Conflicting speech triggers a targeted clarification. The family confirms the read-back before submission. A hospital coordinator independently confirms the same requisition before any recruitment or public clinical details.

The sandbox must support an end-to-end demonstration with synthetic data. The major backlog, in order, is (1) persistence, voice intake and review, (2) staff verification, tracking, sharing and fulfillment, (3) donor opt-in, stock, institutional administration and analytics, (4) resilience, localization, automated verification and deployment, (5) authorized production providers and institutional pilot.

Acceptance requires an auditable request, tenant isolation, explicit verification, no over-fulfillment under concurrent retries, link revocation and expiration, real event-based metrics, mobile access at 320px and production build verification. Clinical launch requires separate approval.
