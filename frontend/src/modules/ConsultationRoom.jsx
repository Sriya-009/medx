import { useEffect, useRef, useState } from "react";
import {
  getConsultationMessages,
  sendConsultationMessage,
  updateConsultation,
  sendConsultationSignal,
  getConsultationSignals
} from "../services/consultationService";

export default function ConsultationRoom({
  consultationId,
  partnerName = "Participant",
  role = "patient",
  mode = "Video",
  initialNotes = "",
  onClose,
  onConsultationEnded
}) {
  const [messages, setMessages] = useState([]);
  const [draftMessage, setDraftMessage] = useState("");
  const [sessionNotes, setSessionNotes] = useState(initialNotes || "");
  const [callStatus, setCallStatus] = useState("Connecting...");
  const [isAudioMuted, setIsAudioMuted] = useState(false);
  const [isVideoMuted, setIsVideoMuted] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState("");

  const localVideoRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const localStreamRef = useRef(null);
  const peerConnectionRef = useRef(null);
  const lastSignalIdRef = useRef(0);

  // Load chat messages
  useEffect(() => {
    let active = true;
    const fetchMsgs = async () => {
      if (!consultationId) return;
      try {
        const res = await getConsultationMessages(consultationId);
        if (active) setMessages(res.data || []);
      } catch (err) {
        // Safe ignore
      }
    };

    fetchMsgs();
    const interval = setInterval(fetchMsgs, 2500);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [consultationId]);

  // WebRTC Setup
  useEffect(() => {
    let active = true;

    const setupMedia = async () => {
      if (mode !== "Video") {
        setCallStatus("Connected (Secure Messaging Mode)");
        return;
      }

      try {
        setCallStatus("Requesting camera/microphone access...");
        const stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: true
        });

        if (!active) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        localStreamRef.current = stream;
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
        }
        setCameraActive(true);
        setCallStatus("Media connected. Initializing secure peer session...");

        // Setup RTCPeerConnection with STUN
        const pc = new RTCPeerConnection({
          iceServers: [{ urls: "stun:stun.l.google.com:19302" }]
        });
        peerConnectionRef.current = pc;

        stream.getTracks().forEach((track) => {
          pc.addTrack(track, stream);
        });

        pc.ontrack = (event) => {
          if (remoteVideoRef.current && event.streams[0]) {
            remoteVideoRef.current.srcObject = event.streams[0];
            setCallStatus("Connected - Live Consultation Session Active");
          }
        };

        pc.onicecandidate = async (event) => {
          if (event.candidate && consultationId) {
            try {
              await sendConsultationSignal(consultationId, "candidate", event.candidate);
            } catch (e) {}
          }
        };

        // If doctor, initiate WebRTC offer
        if (role === "doctor") {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          await sendConsultationSignal(consultationId, "offer", offer);
        }

        setCallStatus("Consultation room active. Ready for participants.");
      } catch (err) {
        console.warn("Camera/Mic not accessible:", err.message);
        setCameraError("Camera/Microphone is unavailable or permissions were denied. Virtual consultation will continue via live clinical chat.");
        setCallStatus("Active (Chat & Document Mode)");
      }
    };

    setupMedia();

    // Signal polling for WebRTC negotiation
    const signalInterval = setInterval(async () => {
      if (!consultationId || !peerConnectionRef.current) return;
      try {
        const res = await getConsultationSignals(consultationId, lastSignalIdRef.current);
        const signals = res.data || [];
        for (const sig of signals) {
          lastSignalIdRef.current = Math.max(lastSignalIdRef.current, sig.id);
          const pc = peerConnectionRef.current;
          if (!pc) continue;

          if (sig.signal_type === "offer" && pc.signalingState !== "closed") {
            await pc.setRemoteDescription(new RTCSessionDescription(sig.signal_data));
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            await sendConsultationSignal(consultationId, "answer", answer);
            setCallStatus("Peer connected. Live video active.");
          } else if (sig.signal_type === "answer" && pc.signalingState !== "closed") {
            await pc.setRemoteDescription(new RTCSessionDescription(sig.signal_data));
            setCallStatus("Peer connected. Live video active.");
          } else if (sig.signal_type === "candidate" && pc.remoteDescription) {
            await pc.addIceCandidate(new RTCIceCandidate(sig.signal_data));
          }
        }
      } catch (e) {}
    }, 2500);

    return () => {
      active = false;
      clearInterval(signalInterval);
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((track) => track.stop());
      }
      if (peerConnectionRef.current) {
        peerConnectionRef.current.close();
      }
    };
  }, [consultationId, mode, role]);

  const toggleAudio = () => {
    if (localStreamRef.current) {
      const audioTrack = localStreamRef.current.getAudioTracks()[0];
      if (audioTrack) {
        audioTrack.enabled = !audioTrack.enabled;
        setIsAudioMuted(!audioTrack.enabled);
      }
    }
  };

  const toggleVideo = () => {
    if (localStreamRef.current) {
      const videoTrack = localStreamRef.current.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.enabled = !videoTrack.enabled;
        setIsVideoMuted(!videoTrack.enabled);
      }
    }
  };

  const handleSendMessage = async (e) => {
    e.preventDefault();
    if (!draftMessage.trim() || !consultationId) return;

    try {
      const res = await sendConsultationMessage(consultationId, draftMessage.trim());
      setMessages((prev) => [...prev, res.data]);
      setDraftMessage("");
    } catch (err) {
      console.error("Message send failure:", err.message);
    }
  };

  const handleEndSession = async () => {
    try {
      if (consultationId) {
        await updateConsultation(consultationId, {
          status: "CLOSED",
          notes: sessionNotes || "Consultation concluded."
        });
      }
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((track) => track.stop());
      }
      if (onConsultationEnded) onConsultationEnded();
      onClose();
    } catch (err) {
      onClose();
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-card consultation-modal" style={{ maxWidth: "900px", width: "95%" }}>
        <div className="consultation-modal-head">
          <h3>
            {mode} Consultation: {partnerName}
          </h3>
          <span className="status-badge active">{callStatus}</span>
        </div>

        {mode === "Video" && (
          <div style={{ margin: "1rem 0" }}>
            {cameraError ? (
              <div style={{ background: "#fff7ed", border: "1px solid #fdba74", padding: "10px", borderRadius: "6px", color: "#9a3412", fontSize: "14px" }}>
                ℹ️ {cameraError}
              </div>
            ) : (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", background: "#0f172a", borderRadius: "8px", padding: "10px" }}>
                <div style={{ position: "relative", textAlign: "center" }}>
                  <video
                    ref={localVideoRef}
                    autoPlay
                    muted
                    playsInline
                    style={{ width: "100%", maxHeight: "240px", borderRadius: "6px", background: "#1e293b", objectFit: "cover" }}
                  />
                  <span style={{ position: "absolute", bottom: "8px", left: "8px", background: "rgba(0,0,0,0.6)", color: "#fff", padding: "2px 8px", borderRadius: "4px", fontSize: "12px" }}>
                    You ({role})
                  </span>
                </div>
                <div style={{ position: "relative", textAlign: "center" }}>
                  <video
                    ref={remoteVideoRef}
                    autoPlay
                    playsInline
                    style={{ width: "100%", maxHeight: "240px", borderRadius: "6px", background: "#1e293b", objectFit: "cover" }}
                  />
                  <span style={{ position: "absolute", bottom: "8px", left: "8px", background: "rgba(0,0,0,0.6)", color: "#fff", padding: "2px 8px", borderRadius: "4px", fontSize: "12px" }}>
                    {partnerName}
                  </span>
                </div>
              </div>
            )}

            {cameraActive && (
              <div style={{ display: "flex", gap: "10px", justifyContent: "center", marginTop: "10px" }}>
                <button type="button" onClick={toggleAudio} style={{ padding: "6px 12px", borderRadius: "6px", cursor: "pointer" }}>
                  {isAudioMuted ? "🔇 Unmute Mic" : "🎤 Mute Mic"}
                </button>
                <button type="button" onClick={toggleVideo} style={{ padding: "6px 12px", borderRadius: "6px", cursor: "pointer" }}>
                  {isVideoMuted ? "📷 Turn Video On" : "🚫 Turn Video Off"}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Live Chat Messaging Box */}
        <div style={{ border: "1px solid #cbd5e1", borderRadius: "6px", padding: "10px", margin: "1rem 0" }}>
          <h4 style={{ margin: "0 0 8px 0", fontSize: "14px", color: "#475569" }}>In-Session Consultation Messages</h4>
          <div style={{ height: "140px", overflowY: "auto", background: "#f8fafc", borderRadius: "4px", padding: "8px", display: "flex", flexDirection: "column", gap: "6px" }}>
            {messages.length > 0 ? (
              messages.map((m) => (
                <div key={m.id} style={{ fontSize: "13px", padding: "4px 8px", background: "#ffffff", borderRadius: "4px", border: "1px solid #e2e8f0" }}>
                  <strong>{m.sender_name || "User"}:</strong> {m.message}
                </div>
              ))
            ) : (
              <p style={{ color: "#94a3b8", fontSize: "13px", margin: "auto" }}>No messages exchanged yet.</p>
            )}
          </div>
          <form onSubmit={handleSendMessage} style={{ display: "flex", gap: "8px", marginTop: "8px" }}>
            <input
              type="text"
              value={draftMessage}
              onChange={(e) => setDraftMessage(e.target.value)}
              placeholder="Type message to doctor/patient..."
              style={{ flex: 1, padding: "8px", borderRadius: "4px", border: "1px solid #cbd5e1" }}
            />
            <button type="submit" className="erp-primary-btn" style={{ padding: "8px 16px" }}>
              Send
            </button>
          </form>
        </div>

        {/* Clinical notes for doctor */}
        {role === "doctor" && (
          <label className="doctor-notes-label">
            Consultation Clinical Notes
            <textarea
              className="consultation-textarea"
              value={sessionNotes}
              onChange={(e) => setSessionNotes(e.target.value)}
              placeholder="Record clinical impressions, recommendations, or follow-up notes"
              rows={3}
            />
          </label>
        )}

        <div className="modal-actions" style={{ marginTop: "1rem" }}>
          <button type="button" onClick={onClose}>
            Minimize Room
          </button>
          <button type="button" className="danger-solid" onClick={handleEndSession}>
            End Consultation Session
          </button>
        </div>
      </div>
    </div>
  );
}

