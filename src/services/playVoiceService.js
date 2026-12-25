// Play voice (WebRTC Live Chat) orchestration
// (extracted from src/pages/play.jsx in refactor phase SVC4).
//
// No React. Owns the RTCPeerConnection lifecycle, SDP/ICE signalling and the Firebase
// read/write side of the Play "Live Chat" feature:
//
//   getVoicePeerUid(ctx)            -> uid of the other room participant
//   cleanupVoiceListeners(ctx)      -> unsub every voice Firebase listener
//   cleanupVoicePeer(ctx)           -> tear down the RTCPeerConnection + streams + listeners
//   ensureLocalAudioStream(ctx)     -> getUserMedia({ audio }) (throws if unsupported)
//   createVoicePeerConnection(ctx, roomId, role) -> pc (wires onicecandidate/ontrack/...)
//   bindRemoteVoiceCandidates(ctx, roomId, role) -> starts the ICE candidate listener
//   bindVoiceAnswer(ctx, roomId)    -> starts the SDP answer listener
//   endRoomVoiceCall(ctx, opts)     -> teardown + clear room voiceCall (optional notify)
//   startRoomVoiceCall(ctx)         -> caller: create offer, write it, bind listeners
//   acceptRoomVoiceCall(ctx)        -> callee: consume offer, write answer, bind listeners
//   rejectRoomVoiceCall(ctx)        -> clear incoming + room voiceCall
//   toggleVoiceMic(ctx)             -> mute/unmute local audio track
//   listenVoiceCall(ctx)            -> E39 effect body; returns its unsub cleanup
//
// The React-owned state/refs are passed in per call via a single `ctx` object (same pattern as
// src/services/playClockService.js) so nothing is captured from React and the mount-effect
// closure equals today's. Every Firebase `onValue` listener is unsubscribed through
// `voiceUnsubsRef`/`off(ref)` exactly as before, so the cleanup semantics required by
// blueprint §21 are byte-identical.
//
// PRESERVED DEFECT D17: `startRoomVoiceCall` is enabled but inert outside a room (early-returns
// with an alert on `!currentRoom`, no-op on `!user?.uid`) and `toggleVoiceMic` early-returns when
// no stream exists — both preserved verbatim (blueprint §24).

import { ref, set, get, update, onValue, push, serverTimestamp, runTransaction } from "firebase/database";
import { db } from "./firebase";
import { VOICE_RTC_CONFIG } from "../constants/playConstants.js";
import { describeRtcError } from "../utils/playVoiceRtc.js";

export const getVoicePeerUid = (ctx) => {
  if (!ctx.user?.uid) return "";
  const other = ctx.roomParticipants.find((p) => p.uid && p.uid !== ctx.user.uid);
  return other?.uid || "";
};

export const cleanupVoiceListeners = (ctx) => {
  if (!ctx.voiceUnsubsRef.current.length) return;
  ctx.voiceUnsubsRef.current.forEach((unsub) => {
    if (typeof unsub === "function") {
      try { unsub(); } catch {}
    }
  });
  ctx.voiceUnsubsRef.current = [];
};

export const cleanupVoicePeer = (ctx) => {
  cleanupVoiceListeners(ctx);
  if (ctx.voicePeerRef.current) {
    try { ctx.voicePeerRef.current.onicecandidate = null; } catch {}
    try { ctx.voicePeerRef.current.ontrack = null; } catch {}
    try { ctx.voicePeerRef.current.onconnectionstatechange = null; } catch {}
    try { ctx.voicePeerRef.current.close(); } catch {}
    ctx.voicePeerRef.current = null;
  }
  if (ctx.localAudioStreamRef.current) {
    try {
      ctx.localAudioStreamRef.current.getTracks().forEach((track) => track.stop());
    } catch {}
    ctx.localAudioStreamRef.current = null;
  }
  if (ctx.remoteAudioRef.current) {
    try { ctx.remoteAudioRef.current.srcObject = null; } catch {}
  }
  ctx.voiceRoleRef.current = "none";
  ctx.voiceSeenRemoteCandidatesRef.current = new Set();
  ctx.voiceAnswerAppliedRef.current = false;
  ctx.voiceIncomingOfferRef.current = null;
  if (ctx.voiceCallIdRef) ctx.voiceCallIdRef.current = "";
  ctx.setVoiceMicEnabled(true);
};

export const ensureLocalAudioStream = async (ctx) => {
  if (ctx.localAudioStreamRef.current) return ctx.localAudioStreamRef.current;
  if (!navigator?.mediaDevices?.getUserMedia) {
    throw new Error("getUserMedia not supported");
  }
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
  ctx.localAudioStreamRef.current = stream;
  ctx.setVoiceMicEnabled(true);
  return stream;
};

export const createVoicePeerConnection = (ctx, roomId, role, callId = "") => {
  const pc = new RTCPeerConnection(VOICE_RTC_CONFIG);
  ctx.voicePeerRef.current = pc;
  ctx.voiceRoleRef.current = role;
  ctx.voiceSeenRemoteCandidatesRef.current = new Set();
  ctx.voiceAnswerAppliedRef.current = false;
  if (ctx.voiceCallIdRef) ctx.voiceCallIdRef.current = callId || "";

  pc.onicecandidate = (event) => {
    if (!event.candidate) return;
    const branch = role === "caller" ? "callerCandidates" : "calleeCandidates";
    set(push(ref(db, `rooms/${roomId}/voiceCall/${branch}`)), event.candidate.toJSON()).catch(() => {});
  };

  pc.ontrack = (event) => {
    const [stream] = event.streams || [];
    if (!stream || !ctx.remoteAudioRef.current) return;
    ctx.remoteAudioRef.current.srcObject = stream;
    ctx.remoteAudioRef.current.play?.().catch(() => {});
  };

  pc.onconnectionstatechange = () => {
    const state = pc.connectionState;
    if (state === "connected") {
      ctx.setVoiceCallState("connected");
    } else if (state === "connecting") {
      ctx.setVoiceCallState("connecting");
    } else if (state === "disconnected" || state === "failed" || state === "closed") {
      ctx.setVoiceCallState("idle");
      cleanupVoicePeer(ctx);
    }
  };

  return pc;
};

export const bindRemoteVoiceCandidates = (ctx, roomId, role) => {
  const branch = role === "caller" ? "calleeCandidates" : "callerCandidates";
  const candidatesRef = ref(db, `rooms/${roomId}/voiceCall/${branch}`);
  const unsub = onValue(candidatesRef, (snap) => {
    const data = snap.exists() ? snap.val() : {};
    const pc = ctx.voicePeerRef.current;
    if (!pc || !data) return;
    Object.entries(data).forEach(([key, raw]) => {
      if (!raw || ctx.voiceSeenRemoteCandidatesRef.current.has(key)) return;
      ctx.voiceSeenRemoteCandidatesRef.current.add(key);
      pc.addIceCandidate(new RTCIceCandidate(raw)).catch(() => {});
    });
  });
  ctx.voiceUnsubsRef.current.push(unsub);
};

export const bindVoiceAnswer = (ctx, roomId) => {
  const callRef = ref(db, `rooms/${roomId}/voiceCall`);
  const unsub = onValue(callRef, (snap) => {
    const data = snap.exists() ? snap.val() : null;
    const pc = ctx.voicePeerRef.current;
    if (!pc || !data?.answer || ctx.voiceAnswerAppliedRef.current) return;
    if (pc.currentRemoteDescription) {
      ctx.voiceAnswerAppliedRef.current = true;
      return;
    }
    pc.setRemoteDescription(new RTCSessionDescription(data.answer))
      .then(() => {
        ctx.voiceAnswerAppliedRef.current = true;
        ctx.setVoiceCallState("connecting");
      })
      .catch(() => {});
  });
  ctx.voiceUnsubsRef.current.push(unsub);
};

export const endRoomVoiceCall = async (ctx, { notifyRoom = true } = {}) => {
  cleanupVoicePeer(ctx);
  ctx.setVoiceIncomingCaller("");
  ctx.setVoiceCallState("idle");
  ctx.setVoiceError?.("");
  if (notifyRoom && ctx.currentRoomRef.current && ctx.user?.uid) {
    await set(ref(db, `rooms/${ctx.currentRoomRef.current}/voiceCall`), null).catch(() => {});
  }
};

export const startRoomVoiceCall = async (ctx, { silent = false, replaceExisting = false } = {}) => {
  if (!ctx.user?.uid) return;
  if (!ctx.currentRoom) {
    if (!silent) alert("Join or create a Play Online room first, then start a call.");
    return;
  }
  if (!ctx.isParticipant || ctx.spectating) {
    if (!silent) alert("Only room participants can start Live Chat.");
    return;
  }
  const peerUid = getVoicePeerUid(ctx);
  if (!peerUid) {
    if (!silent) alert("No opponent is in this room yet.");
    return;
  }
  if (typeof RTCPeerConnection === "undefined") {
    const message = "Voice calling is not supported on this browser.";
    ctx.setVoiceCallState("error");
    ctx.setVoiceError?.(message);
    if (!silent) alert(message);
    return;
  }

  try {
    ctx.setVoiceError?.("");
    const existingCallSnap = await get(ref(db, `rooms/${ctx.currentRoom}/voiceCall`));
    if (existingCallSnap.exists()) {
      const existing = existingCallSnap.val() || {};
      if (existing?.active) {
        const sessionAwareCall = !!ctx.voiceSessionId && !!ctx.peerVoiceSessionId;
        const expectedCallerSession = existing.callerUid === ctx.user.uid ? ctx.voiceSessionId : ctx.peerVoiceSessionId;
        const expectedCalleeSession = existing.calleeUid === ctx.user.uid ? ctx.voiceSessionId : ctx.peerVoiceSessionId;
        const sessionsAreStale = sessionAwareCall && (
          existing.callerSessionId !== expectedCallerSession || existing.calleeSessionId !== expectedCalleeSession
        );
        if (replaceExisting && (existing.callerUid === ctx.user.uid || sessionsAreStale)) {
          await set(ref(db, `rooms/${ctx.currentRoom}/voiceCall`), null);
        } else {
          if (!silent) alert("A Live Chat is already active for this room.");
          return;
        }
      }
    }
    await endRoomVoiceCall(ctx, { notifyRoom: false });
    ctx.setVoiceCallState("calling");
    const roomId = ctx.currentRoom;
    const callId = `${Date.now()}_${ctx.user.uid}`;
    const stream = await ensureLocalAudioStream(ctx);
    const pc = createVoicePeerConnection(ctx, roomId, "caller", callId);
    stream.getTracks().forEach((track) => pc.addTrack(track, stream));

    const offer = await pc.createOffer({ offerToReceiveAudio: true });
    await set(ref(db, `rooms/${roomId}/voiceCall`), {
      active: true,
      callId,
      callerUid: ctx.user.uid,
      calleeUid: peerUid,
      ...(ctx.voiceSessionId ? { callerSessionId: ctx.voiceSessionId } : {}),
      ...(ctx.peerVoiceSessionId ? { calleeSessionId: ctx.peerVoiceSessionId } : {}),
      offer: null,
      answer: null,
      callerCandidates: {},
      calleeCandidates: {},
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    await pc.setLocalDescription(offer);
    await update(ref(db, `rooms/${roomId}/voiceCall`), {
      offer: { type: offer.type, sdp: offer.sdp },
      updatedAt: serverTimestamp()
    });

    bindVoiceAnswer(ctx, roomId);
    bindRemoteVoiceCandidates(ctx, roomId, "caller");
  } catch (err) {
    console.warn("start voice call failed", err);
    await endRoomVoiceCall(ctx, { notifyRoom: false });
    ctx.setVoiceCallState("error");
    const message = describeRtcError(err, "Please allow microphone access and try again.");
    ctx.setVoiceError?.(message);
    if (!silent) alert(`Could not start Live Chat. ${message}`);
  }
};

export const acceptRoomVoiceCall = async (ctx, { silent = false } = {}) => {
  if (!ctx.currentRoom || !ctx.user?.uid) return;
  if (typeof RTCPeerConnection === "undefined") {
    const message = "Voice calling is not supported on this browser.";
    ctx.setVoiceCallState("error");
    ctx.setVoiceError?.(message);
    if (!silent) alert(message);
    return;
  }

  try {
    ctx.setVoiceError?.("");
    const callSnap = await get(ref(db, `rooms/${ctx.currentRoom}/voiceCall`));
    const liveCall = callSnap.exists() ? (callSnap.val() || {}) : null;
    if (liveCall && !liveCall.answer && Date.now() - Number(liveCall.createdAt || 0) >= 60_000) {
      await runTransaction(ref(db, `rooms/${ctx.currentRoom}/voiceCall`), (current) => {
        if (!current || current.answer || current.callId !== liveCall.callId
          || Date.now() - Number(current.createdAt || 0) < 60_000) return;
        return null;
      }, { applyLocally: false });
      if (!silent) alert("Live Chat invite expired. Ask opponent to start again.");
      return;
    }
    const offer = liveCall?.offer || ctx.voiceIncomingOfferRef.current;
    if (!offer) {
      if (!silent) alert("Live Chat invite expired. Ask opponent to start again.");
      return;
    }
    if (liveCall?.calleeUid && liveCall.calleeUid !== ctx.user.uid) {
      if (!silent) alert("This Live Chat invite is for another player.");
      return;
    }

    await endRoomVoiceCall(ctx, { notifyRoom: false });
    ctx.setVoiceCallState("connecting");
    const roomId = ctx.currentRoom;
    const stream = await ensureLocalAudioStream(ctx);
    const pc = createVoicePeerConnection(ctx, roomId, "callee", liveCall?.callId || "");
    stream.getTracks().forEach((track) => pc.addTrack(track, stream));
    await pc.setRemoteDescription(new RTCSessionDescription(offer));

    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await update(ref(db, `rooms/${roomId}/voiceCall`), {
      active: true,
      calleeUid: ctx.user.uid,
      answer: { type: answer.type, sdp: answer.sdp },
      updatedAt: serverTimestamp()
    });

    bindRemoteVoiceCandidates(ctx, roomId, "callee");
    ctx.setVoiceIncomingCaller("");
    ctx.voiceIncomingOfferRef.current = null;
  } catch (err) {
    console.warn("accept voice call failed", err);
    await endRoomVoiceCall(ctx, { notifyRoom: false });
    ctx.setVoiceCallState("error");
    const message = describeRtcError(err, "Please try again.");
    ctx.setVoiceError?.(message);
    if (!silent) alert(`Could not join Live Chat. ${message}`);
  }
};

export const rejectRoomVoiceCall = async (ctx) => {
  ctx.setVoiceIncomingCaller("");
  ctx.voiceIncomingOfferRef.current = null;
  ctx.setVoiceCallState("idle");
  if (ctx.currentRoom && ctx.user?.uid) {
    await set(ref(db, `rooms/${ctx.currentRoom}/voiceCall`), null).catch(() => {});
  }
};

export const toggleVoiceMic = (ctx) => {
  const stream = ctx.localAudioStreamRef.current;
  if (!stream) return;
  const next = !ctx.voiceMicEnabled;
  stream.getAudioTracks().forEach((track) => {
    track.enabled = next;
  });
  ctx.setVoiceMicEnabled(next);
};

// E39 — the `voiceCall` listener effect body. Returns its `unsub` cleanup so play.jsx can return
// it straight from the effect; all `off(ref)` semantics are preserved because the only subscription
// is the single `onValue`, cleaned up via its returned unsub (no `voiceUnsubsRef` push here — same
// as the original effect).
export const listenVoiceCall = (ctx) => {
  if (!ctx.currentRoom || ctx.aiMode !== "none") {
    endRoomVoiceCall(ctx, { notifyRoom: false }).catch(() => {});
    return () => {};
  }
  if (!ctx.user?.uid) return () => {};

  const callRef = ref(db, `rooms/${ctx.currentRoom}/voiceCall`);
  let expiryTimer = null;
  const unsub = onValue(callRef, (snap) => {
    const data = snap.exists() ? snap.val() : null;
    if (expiryTimer) clearTimeout(expiryTimer);
    expiryTimer = null;
    if (data && !data.answer && Number(data.createdAt) > 0) {
      const expectedCallId = data.callId;
      const expectedCreatedAt = Number(data.createdAt);
      const delay = Math.max(0, 60_000 - (Date.now() - expectedCreatedAt));
      expiryTimer = setTimeout(() => {
        runTransaction(callRef, (current) => {
          if (!current || current.answer || current.callId !== expectedCallId
            || Number(current.createdAt) !== expectedCreatedAt || Date.now() - expectedCreatedAt < 60_000) return;
          return null;
        }, { applyLocally: false }).catch(() => {});
      }, delay);
    }
    if (!data || data.active === false || data.endedAt) {
      if (ctx.voicePeerRef.current) {
        cleanupVoicePeer(ctx);
      }
      ctx.setVoiceIncomingCaller("");
      if (ctx.voiceCallState !== "error") ctx.setVoiceCallState("idle");
      ctx.voiceIncomingOfferRef.current = null;
      ctx.setVoiceError?.("");
      return;
    }

    if (ctx.voicePeerRef.current && ctx.voiceCallIdRef && data.callId && ctx.voiceCallIdRef.current !== data.callId) {
      cleanupVoicePeer(ctx);
    }

    if (
      data.offer &&
      !data.answer &&
      data.callerUid &&
      data.callerUid !== ctx.user.uid &&
      (!data.calleeUid || data.calleeUid === ctx.user.uid) &&
      !ctx.voicePeerRef.current
    ) {
      ctx.voiceIncomingOfferRef.current = data.offer;
      const callerRaw = ctx.roomParticipants.find((p) => p.uid === data.callerUid)?.email
        || ctx.profilesMap?.[data.callerUid]
        || data.callerUid;
      const caller = callerRaw.includes("@") ? callerRaw.split("@")[0] : callerRaw;
      ctx.setVoiceIncomingCaller(caller);
      ctx.setVoiceCallState("incoming");
      return;
    }

    if (ctx.voiceCallState === "calling" && data.answer) {
      ctx.setVoiceCallState("connecting");
    }
  });

  return () => {
    if (expiryTimer) clearTimeout(expiryTimer);
    if (typeof unsub === "function") {
      try { unsub(); } catch {}
    }
  };
};
