// Surface the first account-scoped incoming Play invitation as a prompt.
import { useEffect } from "react";

export function usePlayChallengePrompt(deps) {
  const { incomingChallenges, profilesMap, setPendingChallengePrompt } = deps;

  useEffect(() => {
    const invite = incomingChallenges[0];
    if (!invite) {
      setPendingChallengePrompt(null);
      return;
    }

    const rawName = invite.senderEmail || profilesMap?.[invite.senderUid] || invite.senderUid || "A player";
    const requesterName = rawName.includes("@") ? rawName.split("@")[0] : rawName;
    setPendingChallengePrompt({
      id: invite.inviteId || invite.id,
      requesterName,
      gameConfig: invite.gameConfig || null
    });
  }, [incomingChallenges, profilesMap, setPendingChallengePrompt]);
}
