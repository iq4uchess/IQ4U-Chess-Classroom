// Play voice state + refs (extracted from src/pages/play.jsx in refactor phase H5).
//
// Declares the three voice `useState` and the eight voice `useRef`, and returns them as a single
// object that `Play()` destructures. No logic, no behavior change — every initial value and ref
// factory is byte-identical to the originals (src/pages/play.jsx:190-200). The WebRTC lifecycle
// itself lives in src/services/playVoiceService.js (SVC4); this hook only owns the local state and
// ref objects the service reads/writes through the render-closure values passed into it.
import { useRef, useState } from "react";

export function usePlayVoiceState() {
  const [voiceCallState, setVoiceCallState] = useState("idle"); // idle | incoming | calling | connecting | connected | error
  const [voiceMicEnabled, setVoiceMicEnabled] = useState(true);
  const [voiceIncomingCaller, setVoiceIncomingCaller] = useState("");
  const remoteAudioRef = useRef(null);
  const localAudioStreamRef = useRef(null);
  const voicePeerRef = useRef(null);
  const voiceRoleRef = useRef("none");
  const voiceUnsubsRef = useRef([]);
  const voiceSeenRemoteCandidatesRef = useRef(new Set());
  const voiceAnswerAppliedRef = useRef(false);
  const voiceIncomingOfferRef = useRef(null);
  return {
    voiceCallState,
    setVoiceCallState,
    voiceMicEnabled,
    setVoiceMicEnabled,
    voiceIncomingCaller,
    setVoiceIncomingCaller,
    remoteAudioRef,
    localAudioStreamRef,
    voicePeerRef,
    voiceRoleRef,
    voiceUnsubsRef,
    voiceSeenRemoteCandidatesRef,
    voiceAnswerAppliedRef,
    voiceIncomingOfferRef
  };
}
