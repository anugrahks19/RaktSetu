
# Hackathon demonstration

## Public website and APK

1. Open RaktSetu. Select **Dictate with Wispr Flow** below the microphone, focus **Request transcript** and activate the Flow bubble on Android or your desktop shortcut.
2. Dictate “We need two units of B positive packed red cells tomorrow morning.” Select **Check details**. RaktGuard displays B+, the component and two units, and asks for the exact deadline.
3. Select **Demo**. The preloaded request, hospital, blood centre, donor profiles and history are labelled as synthetic.
4. Follow verification, availability, donor outreach, acceptance and both unit confirmations. The request reaches **Fulfilled**, and the invitations close.
5. Select **Reset demo** to return to the start or **Exit demo** to return to the empty public intake.

[Wispr Flow setup guide](https://docs.wisprflow.ai/articles/3152211871-setup-guide)

## Internal sandbox

Open the localhost app with synthetic data. In **Demo roles**, select **Patient attendant**, then open **Request blood**.

1. Select **Try a demo voice request**. This feeds a synthetic Malayalam-English transcript: “Ente achanu B positive blood randu unit venam. Anvaya Hospitalil aanu. Naale ravile surgery.” For live browser dictation, use the microphone and consent before speaking the same sentence.
2. RaktGuard identifies B+, two units and Anvaya Hospital. The blood component is the first clarification. Use the microphone to say “Packed red cells,” or select it from the requisition fields.
3. Say or enter the exact future deadline in IST, including the day, month, year and time. The relative phrase stays unresolved. Use **Read details aloud** if browser speech synthesis is available, confirm against the synthetic requisition and submit.
4. Create a share link from the request. Copy the link to a separate tab or browser. It shows the current status and withholds clinical fields while verification is pending.
5. Switch to **Hospital coordinator**, open the same request and verify it with reference DEMO-REQ-001. Select **Start availability check**. Reopen the share link to see verified details.
6. Switch to **Blood bank coordinator**. Inspect the timestamped synthetic stock observation and open the request from the dashboard. Select **Invite opted-in donors**.
7. Switch to **Blood donor** and open the invitations. Accept the invitation. The number of institution-confirmed units stays at zero.
8. Switch back to **Blood bank coordinator**. Confirm one unit with an outcome reference unique to this institution, such as the suggested reference followed by -1. Refresh the share page to see one outstanding unit.
9. Confirm the remaining unit with a second unique reference ending in -2. Recruitment closes, and the live page displays Fulfilled with zero units outstanding.
10. Open the staff dashboard and inspect the metrics generated from these operations. Return to the attendant role if you want to revoke the share link.
11. For a failure case, open **Forward a voice note**, paste “B negative aanu. Sorry, B positive. Two units at Anvaya Hospital. 2020-10-10T04:00Z”, and select **Check details**. RaktGuard asks for the exact blood group and holds the expired deadline.

Demo accounts share the same synthetic workspace. If previous invitations exhausted the rolling cap, use a fresh demo database directory. Use a unique outcome reference within each institution. Browser voice input and playback depend on the installed browser and available voices.
