import { LEAD_ID } from "./sampleCrew.ts";

/** What each mate says on a call, in turn, until the call panel reaches LiveKit. */
export const CALL_LINES: Record<string, string[]> = {
  [LEAD_ID]: ["Hey! What can I do for you?", "Sure. I'll move it to Thursday and tell Kwesi.", "Done. Anything else before your 2pm?", "I'll remind you an hour before."],
  esi: ["I found three hostels that fit.", "Bomso Heights is the closest, four minutes' walk.", "Want me to send the page to your phone?"],
  abena: ["Thursday 10:30 is free at East Legon Dental.", "I can book it now if you like."],
  yaw: ["The fix is in. Tests pass.", "I'll open the PR when you say go."],
  akua: ["You're under budget this month.", "Packaging came to GH¢1,840."],
};

/** Your side of the call, for the sample. */
export const YOUR_LINES = ["Can you move my supplier call?", "Perfect, thanks.", "Yes please.", "That's all for now."];
