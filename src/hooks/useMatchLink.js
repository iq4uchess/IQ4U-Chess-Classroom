import { useState } from "react";
import { createMatchRoom } from "../services/matchRoomService.js";

export function useMatchLink({ user }) {
  const [matchLinks, setMatchLinks] = useState(null);
  const [matchLinkExpiry, setMatchLinkExpiry] = useState(0);
  const [creatingMatchLink, setCreatingMatchLink] = useState(false);
  const [matchClockMinutes, setMatchClockMinutes] = useState("10");

  const createMatchLink = async () => {
    if (!user?.uid || creatingMatchLink) return;
    setCreatingMatchLink(true);
    try {
      const { whiteUrl, blackUrl, expiresAt } = await createMatchRoom({ user, clockMinutes: matchClockMinutes });
      setMatchLinks({ white: whiteUrl, black: blackUrl });
      setMatchLinkExpiry(expiresAt);
      try {
        await navigator.clipboard.writeText(`White: ${whiteUrl}\nBlack: ${blackUrl}`);
      } catch {}
    } finally {
      setCreatingMatchLink(false);
    }
  };

  return {
    matchLinks,
    setMatchLinks,
    matchLinkExpiry,
    setMatchLinkExpiry,
    matchClockMinutes,
    setMatchClockMinutes,
    creatingMatchLink,
    setCreatingMatchLink,
    createMatchLink
  };
}
