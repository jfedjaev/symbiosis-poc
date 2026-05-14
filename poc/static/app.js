const statusGrid = document.getElementById("statusGrid");
const reviewForm = document.getElementById("reviewForm");
const briefInput = document.getElementById("brief");
const modeInput = document.getElementById("mode");
const reindexInput = document.getElementById("reindex");
const indexButton = document.getElementById("indexButton");
const runButton = document.getElementById("runButton");
const saveButton = document.getElementById("saveButton");
const synthesis = document.getElementById("synthesis");
const sectionNav = document.getElementById("sectionNav");
const traceList = document.getElementById("traceList");
const contextList = document.getElementById("contextList");
const analyticsRefreshButton = document.getElementById("analyticsRefreshButton");
const analyticsResetButton = document.getElementById("analyticsResetButton");
const analyticsSummary = document.getElementById("analyticsSummary");
const analyticsModels = document.getElementById("analyticsModels");
const analyticsEvents = document.getElementById("analyticsEvents");
const followupPanel = document.getElementById("followupPanel");
const followupsInput = document.getElementById("followups");
const updateButton = document.getElementById("updateButton");
const voiceLangInput = document.getElementById("voiceLang");
const voiceStartButton = document.getElementById("voiceStartButton");
const voiceStopButton = document.getElementById("voiceStopButton");
const voiceWarmButton = document.getElementById("voiceWarmButton");
const voiceApplyButton = document.getElementById("voiceApplyButton");
const voiceRunButton = document.getElementById("voiceRunButton");
const voiceClearButton = document.getElementById("voiceClearButton");
const voiceTranscriptInput = document.getElementById("voiceTranscript");
const voiceInterim = document.getElementById("voiceInterim");
const voiceStatus = document.getElementById("voiceStatus");
const voicePacket = document.getElementById("voicePacket");
const voiceContextList = document.getElementById("voiceContextList");
const voiceSpeakInput = document.getElementById("voiceSpeak");
const voiceOutputInput = document.getElementById("voiceOutput");
const voiceTestButton = document.getElementById("voiceTestButton");
const voiceCancelButton = document.getElementById("voiceCancelButton");
const realtimeConnectButton = document.getElementById("realtimeConnectButton");
const realtimeSendBriefButton = document.getElementById("realtimeSendBriefButton");
const realtimeRagAnswerButton = document.getElementById("realtimeRagAnswerButton");
const realtimeGroundingInput = document.getElementById("realtimeGrounding");
const realtimeInterruptButton = document.getElementById("realtimeInterruptButton");
const realtimeDisconnectButton = document.getElementById("realtimeDisconnectButton");
const realtimeStatus = document.getElementById("realtimeStatus");
const realtimeLog = document.getElementById("realtimeLog");
const realtimeAudio = document.getElementById("realtimeAudio");
const screenStartButton = document.getElementById("screenStartButton");
const screenCaptureButton = document.getElementById("screenCaptureButton");
const screenAnalyzeButton = document.getElementById("screenAnalyzeButton");
const screenStopButton = document.getElementById("screenStopButton");
const screenUseRagInput = document.getElementById("screenUseRag");
const screenPromptInput = document.getElementById("screenPrompt");
const screenStatus = document.getElementById("screenStatus");
const screenVideo = document.getElementById("screenVideo");
const screenCanvas = document.getElementById("screenCanvas");
const screenPreview = document.getElementById("screenPreview");
const screenPreviewImage = document.getElementById("screenPreviewImage");
const screenAnalysis = document.getElementById("screenAnalysis");

let lastReview = null;
let streamedMarkdown = "";
let recognition = null;
let speechVoices = [];
let speechBuffer = "";
let speechQueue = [];
let speechSpeaking = false;
let speechStreamActive = false;
let voiceFinalText = "";
let voiceContextTimer = null;
let voiceContextAbort = null;
let lastVoiceContextQuery = "";
let lastVoiceContextAt = 0;
let voiceStopRequested = false;
let realtimePc = null;
let realtimeDc = null;
let realtimeMicStream = null;
let realtimeCurrentAssistantLine = null;
let realtimeCurrentAssistantText = "";
let realtimeInstructionVersion = 0;
let latestVoiceContextResult = null;
let realtimeResponseActive = false;
let pendingRealtimeRagAnswer = null;
let currentStatus = null;
let realtimeSetupStartedAt = 0;
let realtimeResponseStartedAt = 0;
let realtimeFirstDeltaAt = 0;
let screenStream = null;
let screenLastFrame = "";
let screenShareStartedAt = 0;

const realtimeBaseInstructions = [
  "You are the foreground interaction model in the Symbiosis Second-Brain POC.",
  "This is a live conversation. Speak briefly and naturally.",
  "You can be interrupted. If the human speaks over you, stop and follow the new direction.",
  "Use background RAG context only when it has been injected into the session.",
  "You will receive conversation items labelled Background RAG Memory. Treat them as retrieved context from the user's second brain, even if they arrive as a user message created by the app.",
  "If the human asks what was discussed, what stakeholders said, what documents matter, or what RAG contains, answer from Background RAG Memory instead of saying you cannot recall.",
  "If Background RAG Memory is insufficient, say exactly what is missing and which retrieved source looked closest.",
  "When context is absent, ask one crisp question instead of pretending to know.",
  "For product thinking, optimize for: better questions, risks, alternatives, and a decision-ready next step.",
].join("\n");

await refreshStatus();
await refreshLibrary();
await refreshAnalytics();
initVoice();
initSpeechOutput();
initRealtime();
initScreenCapture();
window.setInterval(() => refreshAnalytics().catch(() => undefined), 5000);

indexButton.addEventListener("click", async () => {
  indexButton.disabled = true;
  pushTrace({ tool: "index_vault", status: "ok", detail: "Manual indexing requested.", at: new Date().toISOString() });
  try {
    const result = await postJson("/api/index", {});
    pushTrace({
      tool: "index_vault",
      status: "ok",
      detail: `${result.chunkCount} chunks indexed from ${result.fileCount} files.`,
      at: result.indexedAt,
    });
  } catch (error) {
    pushTrace({ tool: "index_vault", status: "error", detail: error.message, at: new Date().toISOString() });
  } finally {
    indexButton.disabled = false;
    await refreshStatus();
  }
});

reviewForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  runButton.disabled = true;
  saveButton.disabled = true;
  beginSpeechStream();
  streamedMarkdown = "";
  renderMarkdown("");
  traceList.innerHTML = "";
  contextList.innerHTML = "";
  followupPanel.hidden = true;
  lastReview = null;

  try {
    await streamReview({
      brief: briefInput.value,
      mode: modeInput.value,
      reindex: reindexInput.checked,
      limit: 6,
    });
  } finally {
    finishSpeechStream();
    runButton.disabled = false;
  }
});

updateButton.addEventListener("click", async () => {
  if (!lastReview || !followupsInput.value.trim()) return;
  updateButton.disabled = true;
  saveButton.disabled = true;
  beginSpeechStream();
  streamedMarkdown = "";
  renderMarkdown("");
  traceList.innerHTML = "";
  contextList.innerHTML = "";

  try {
    await streamReview({
      brief: lastReview.brief,
      mode: lastReview.mode,
      reindex: false,
      limit: 6,
      followups: followupsInput.value,
      previousSynthesis: lastReview.text,
    });
  } finally {
    finishSpeechStream();
    updateButton.disabled = false;
  }
});

saveButton.addEventListener("click", async () => {
  if (!lastReview) return;
  saveButton.disabled = true;
  try {
    const result = await postJson("/api/memory", {
      brief: lastReview.brief,
      mode: lastReview.mode,
      synthesis: lastReview.text,
      contexts: lastReview.contexts,
      followups: lastReview.followups,
      previousSynthesis: lastReview.previousSynthesis,
    });
    pushTrace({ tool: "write_memory", status: "ok", detail: `Saved ${result.path}`, at: result.savedAt });
  } catch (error) {
    pushTrace({ tool: "write_memory", status: "error", detail: error.message, at: new Date().toISOString() });
    saveButton.disabled = false;
  }
});

voiceTranscriptInput.addEventListener("input", () => {
  voiceFinalText = voiceTranscriptInput.value.trim();
  queueVoiceContext("typed");
});

voiceStartButton.addEventListener("click", () => startVoiceCapture());
voiceStopButton.addEventListener("click", () => stopVoiceCapture());
voiceWarmButton.addEventListener("click", () => warmVoiceContext("manual"));
voiceApplyButton.addEventListener("click", () => {
  const transcript = currentVoiceTranscript();
  if (!transcript) return;
  briefInput.value = transcript;
  pushTrace({ tool: "voice.apply_transcript", status: "ok", detail: "Copied voice transcript into the collaboration brief.", at: new Date().toISOString() });
});
voiceRunButton.addEventListener("click", async () => {
  const transcript = currentVoiceTranscript();
  if (!transcript) return;
  briefInput.value = transcript;
  runButton.disabled = true;
  voiceRunButton.disabled = true;
  saveButton.disabled = true;
  beginSpeechStream();
  streamedMarkdown = "";
  renderMarkdown("");
  traceList.innerHTML = "";
  contextList.innerHTML = "";
  followupPanel.hidden = true;
  lastReview = null;

  try {
    await warmVoiceContext("manual");
    await streamReview({
      brief: transcript,
      mode: modeInput.value,
      reindex: false,
      limit: 6,
    });
  } finally {
    finishSpeechStream();
    runButton.disabled = false;
    voiceRunButton.disabled = false;
  }
});
voiceClearButton.addEventListener("click", () => {
  voiceFinalText = "";
  voiceTranscriptInput.value = "";
  voiceInterim.textContent = "Mic idle.";
  setVoiceStatus("Background worker idle.");
  voicePacket.innerHTML = "<b>Context packet</b><p>Speak or type to warm context before running the full review.</p>";
  voiceContextList.innerHTML = "";
  lastVoiceContextQuery = "";
});

voiceTestButton.addEventListener("click", () => {
  speakNow("Voice output is ready. I will speak streamed review sentences while they are generated.");
});
voiceCancelButton.addEventListener("click", () => cancelSpeech());
voiceSpeakInput.addEventListener("change", () => {
  if (!voiceSpeakInput.checked) cancelSpeech();
});
realtimeConnectButton.addEventListener("click", () => connectRealtime());
realtimeSendBriefButton.addEventListener("click", () => sendRealtimeBrief());
realtimeRagAnswerButton.addEventListener("click", async () => {
  const result = await warmVoiceContext("manual-rag");
  requestRealtimeRagAnswer(result || latestVoiceContextResult, "manual", { forceCancel: true });
});
realtimeInterruptButton.addEventListener("click", () => interruptRealtime());
realtimeDisconnectButton.addEventListener("click", () => disconnectRealtime("Disconnected by user."));
analyticsRefreshButton.addEventListener("click", () => refreshAnalytics());
analyticsResetButton.addEventListener("click", async () => {
  await postJson("/api/analytics/reset", {});
  await refreshAnalytics();
});

function initScreenCapture() {
  if (!navigator.mediaDevices?.getDisplayMedia) {
    screenStartButton.disabled = true;
    screenCaptureButton.disabled = true;
    screenAnalyzeButton.disabled = true;
    screenStopButton.disabled = true;
    setScreenStatus("Screen capture is unavailable in this browser.", "error");
    return;
  }
  screenStartButton.addEventListener("click", () => startScreenCapture());
  screenCaptureButton.addEventListener("click", () => captureScreenFrame());
  screenAnalyzeButton.addEventListener("click", () => analyzeScreenFrame());
  screenStopButton.addEventListener("click", () => stopScreenCapture("Screen share stopped."));
}

async function startScreenCapture() {
  screenShareStartedAt = performance.now();
  setScreenStatus("Waiting for screen-share permission...", "active");
  screenStartButton.disabled = true;
  try {
    screenStream = await navigator.mediaDevices.getDisplayMedia({
      video: {
        displaySurface: "window",
        frameRate: 2,
      },
      audio: false,
    });
    screenVideo.srcObject = screenStream;
    await screenVideo.play();
    const track = screenStream.getVideoTracks()[0];
    if (track) track.addEventListener("ended", () => stopScreenCapture("Screen share ended by browser."));
    screenCaptureButton.disabled = false;
    screenStopButton.disabled = false;
    setScreenStatus("Screen share active. Capture a still frame when ready.", "active");
    recordClientAnalytics({
      category: "client.screen",
      name: "screen_share_start",
      provider: "browser",
      durationMs: performance.now() - screenShareStartedAt,
      detail: track?.label ? `Sharing ${track.label}.` : "Screen share started.",
    });
  } catch (error) {
    screenStartButton.disabled = false;
    setScreenStatus(normalizeError(error), "error");
  }
}

function captureScreenFrame() {
  if (!screenStream || !screenVideo.videoWidth || !screenVideo.videoHeight) {
    setScreenStatus("No active video frame is available yet.", "error");
    return;
  }
  const maxWidth = 1280;
  const scale = Math.min(1, maxWidth / screenVideo.videoWidth);
  screenCanvas.width = Math.max(1, Math.round(screenVideo.videoWidth * scale));
  screenCanvas.height = Math.max(1, Math.round(screenVideo.videoHeight * scale));
  const context = screenCanvas.getContext("2d");
  context.drawImage(screenVideo, 0, 0, screenCanvas.width, screenCanvas.height);
  screenLastFrame = screenCanvas.toDataURL("image/jpeg", 0.82);
  screenPreviewImage.src = screenLastFrame;
  screenPreviewImage.hidden = false;
  screenPreview.querySelector("span")?.remove();
  screenAnalyzeButton.disabled = false;
  setScreenStatus(`Captured ${screenCanvas.width}x${screenCanvas.height} still frame.`);
  recordClientAnalytics({
    category: "client.screen",
    name: "capture_frame",
    provider: "browser",
    chars: screenLastFrame.length,
    detail: `Captured ${screenCanvas.width}x${screenCanvas.height} JPEG frame.`,
  });
}

async function analyzeScreenFrame() {
  if (!screenLastFrame) captureScreenFrame();
  if (!screenLastFrame) return;
  screenAnalyzeButton.disabled = true;
  setScreenStatus("Analyzing screen frame with vision model and optional RAG...", "active");
  screenAnalysis.innerHTML = "<p>Analyzing captured frame...</p>";
  try {
    const result = await postJson("/api/screen/analyze", {
      imageDataUrl: screenLastFrame,
      prompt: screenPromptInput.value,
      transcript: currentVoiceTranscript() || briefInput.value,
      mode: modeInput.value,
      limit: 5,
      useRag: screenUseRagInput.checked,
    });
    renderMarkdownInto(screenAnalysis, result.analysis || "No analysis returned.");
    if (Array.isArray(result.contexts)) renderContexts(result.contexts);
    for (const item of result.trace ?? []) pushTrace(item);
    setScreenStatus(`Screen analysis complete with ${result.contexts?.length ?? 0} retrieved sources.`);
    await refreshAnalytics();
  } catch (error) {
    setScreenStatus(normalizeError(error), "error");
    screenAnalysis.innerHTML = `<p>${escapeHtml(normalizeError(error))}</p>`;
  } finally {
    screenAnalyzeButton.disabled = false;
  }
}

function stopScreenCapture(reason = "Screen share stopped.") {
  if (screenStream) {
    for (const track of screenStream.getTracks()) track.stop();
  }
  screenStream = null;
  screenVideo.srcObject = null;
  screenStartButton.disabled = false;
  screenCaptureButton.disabled = true;
  screenStopButton.disabled = true;
  setScreenStatus(reason);
}

function setScreenStatus(message, state = "") {
  screenStatus.textContent = message;
  screenStatus.className = `voice-worker-status${state ? ` ${state}` : ""}`;
}

function initRealtime() {
  if (!("RTCPeerConnection" in window) || !navigator.mediaDevices?.getUserMedia) {
    realtimeConnectButton.disabled = true;
    realtimeSendBriefButton.disabled = true;
    realtimeInterruptButton.disabled = true;
    realtimeDisconnectButton.disabled = true;
    setRealtimeStatus("Realtime WebRTC is unavailable in this browser.", "error");
    return;
  }
  setRealtimeStatus("Realtime ready. Connect to start a live speech-to-speech loop.");
}

async function connectRealtime() {
  if (realtimePc || realtimeDc) return;
  cancelSpeech();
  realtimeConnectButton.disabled = true;
  realtimeSetupStartedAt = performance.now();
  setRealtimeStatus("Requesting microphone and creating WebRTC offer...", "active");
  appendRealtimeLine("system", "Starting foreground Realtime model. Background context will be injected as it warms.", "system");

  try {
    realtimePc = new RTCPeerConnection();
    realtimePc.addEventListener("track", (event) => {
      realtimeAudio.srcObject = event.streams[0];
      realtimeAudio.play().catch(() => {
        setRealtimeStatus("Realtime audio is connected, but the browser blocked autoplay. Click once in the page and speak again.", "error");
      });
    });
    realtimePc.addEventListener("connectionstatechange", () => {
      if (!realtimePc) return;
      const state = realtimePc.connectionState;
      if (state === "connected") setRealtimeStatus("Realtime connected. Speak naturally; barge-in interrupts are enabled.", "active");
      if (state === "failed" || state === "disconnected") disconnectRealtime(`Realtime ${state}.`);
    });

    realtimeMicStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    for (const track of realtimeMicStream.getTracks()) {
      realtimePc.addTrack(track, realtimeMicStream);
    }

    realtimeDc = realtimePc.createDataChannel("oai-events");
    realtimeDc.addEventListener("open", () => {
      setRealtimeButtons(true);
      sendRealtimeSessionInstructions(latestVoiceContextResult);
      appendRealtimeLine("system", "Data channel open. The foreground model can now receive session updates and interrupt commands.", "system");
    });
    realtimeDc.addEventListener("message", (event) => handleRealtimeEvent(event.data));
    realtimeDc.addEventListener("close", () => {
      if (realtimePc) setRealtimeStatus("Realtime data channel closed.");
      setRealtimeButtons(false);
    });
    realtimeDc.addEventListener("error", () => {
      appendRealtimeLine("error", "Realtime data channel error.", "error");
    });

    const offer = await realtimePc.createOffer();
    await realtimePc.setLocalDescription(offer);
    await waitForRealtimeIceGathering(realtimePc);
    const offerSdp = realtimePc.localDescription?.sdp ?? offer.sdp;
    if (!offerSdp) throw new Error("Browser did not produce a WebRTC SDP offer.");

    const response = await fetch("/api/realtime/session", {
      method: "POST",
      headers: { "Content-Type": "application/sdp" },
      body: offerSdp,
    });
    const answerSdp = await response.text();
    if (!response.ok) throw new Error(answerSdp);

    await realtimePc.setRemoteDescription({ type: "answer", sdp: answerSdp });
    const callLocation = response.headers.get("X-Realtime-Call-Location");
    if (callLocation) appendRealtimeLine("system", `OpenAI Realtime call established: ${callLocation}`, "system");
    recordClientAnalytics({
      category: "client.realtime",
      name: "webrtc_connect",
      provider: "browser",
      model: currentStatus?.openaiRealtimeModel,
      durationMs: performance.now() - realtimeSetupStartedAt,
      detail: callLocation ? `Call ${callLocation}` : "Browser WebRTC connection established.",
    });
  } catch (error) {
    appendRealtimeLine("error", normalizeError(error), "error");
    disconnectRealtime("Realtime setup failed.");
  }
}

function waitForRealtimeIceGathering(pc) {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve) => {
    const timeout = window.setTimeout(resolve, 2500);
    const onStateChange = () => {
      if (pc.iceGatheringState === "complete") {
        window.clearTimeout(timeout);
        pc.removeEventListener("icegatheringstatechange", onStateChange);
        resolve();
      }
    };
    pc.addEventListener("icegatheringstatechange", onStateChange);
  });
}

function setRealtimeButtons(connected) {
  realtimeConnectButton.disabled = connected;
  realtimeSendBriefButton.disabled = !connected;
  realtimeRagAnswerButton.disabled = !connected || !latestVoiceContextResult;
  realtimeInterruptButton.disabled = !connected;
  realtimeDisconnectButton.disabled = !connected;
}

function sendRealtimeBrief() {
  const text = currentVoiceTranscript() || briefInput.value.trim();
  if (!text) return;
  if (!sendRealtimeEvent({
    type: "conversation.item.create",
    item: {
      type: "message",
      role: "user",
      content: [{ type: "input_text", text }],
    },
  })) {
    return;
  }
  sendRealtimeEvent({ type: "response.create" });
  appendRealtimeLine("you", `Sent current brief: ${text.slice(0, 360)}${text.length > 360 ? "..." : ""}`, "user");
  if (!currentVoiceTranscript()) {
    voiceFinalText = text;
    voiceTranscriptInput.value = text;
  }
  queueVoiceContext("manual");
}

function interruptRealtime() {
  pendingRealtimeRagAnswer = null;
  const cancelled = cancelRealtimeResponse();
  if (cancelled) {
    appendRealtimeLine("system", "Manual interrupt sent: response.cancel + output_audio_buffer.clear.", "system");
    setRealtimeStatus("Interrupted. You can speak the new direction now.", "active");
  }
}

function cancelRealtimeResponse() {
  const cancelSent = sendRealtimeEvent({ type: "response.cancel" });
  sendRealtimeEvent({ type: "output_audio_buffer.clear" });
  realtimeResponseActive = false;
  realtimeCurrentAssistantLine = null;
  realtimeCurrentAssistantText = "";
  return cancelSent;
}

function disconnectRealtime(reason = "Realtime disconnected.") {
  try {
    realtimeDc?.close();
  } catch {
    // Best-effort cleanup only.
  }
  try {
    realtimePc?.close();
  } catch {
    // Best-effort cleanup only.
  }
  if (realtimeMicStream) {
    for (const track of realtimeMicStream.getTracks()) track.stop();
  }
  realtimeAudio.srcObject = null;
  realtimePc = null;
  realtimeDc = null;
  realtimeMicStream = null;
  realtimeCurrentAssistantLine = null;
  realtimeCurrentAssistantText = "";
  realtimeResponseActive = false;
  pendingRealtimeRagAnswer = null;
  setRealtimeButtons(false);
  realtimeConnectButton.disabled = !("RTCPeerConnection" in window);
  setRealtimeStatus(reason);
}

function sendRealtimeEvent(event) {
  if (!realtimeDc || realtimeDc.readyState !== "open") {
    setRealtimeStatus("Realtime data channel is not open yet.", "error");
    return false;
  }
  realtimeDc.send(
    JSON.stringify({
      event_id: `symbiosis_${Date.now()}_${Math.random().toString(16).slice(2)}`,
      ...event,
    }),
  );
  return true;
}

function sendRealtimeSessionInstructions(contextResult = null) {
  const instructions = realtimeInstructionText(contextResult);
  return sendRealtimeEvent({
    type: "session.update",
    session: {
      type: "realtime",
      instructions,
    },
  });
}

function injectRealtimeContext(result) {
  if (!result?.packet || !realtimeDc || realtimeDc.readyState !== "open") return;
  realtimeInstructionVersion += 1;
  const instructionsSent = sendRealtimeSessionInstructions(result);
  const memorySent = sendRealtimeBackgroundMemory(result);
  if (instructionsSent || memorySent) {
    const packet = result.packet;
    realtimeRagAnswerButton.disabled = false;
    appendRealtimeLine(
      "background",
      `Injected RAG context v${realtimeInstructionVersion}: ${packet.intent || "updated context"} (${(result.contexts ?? []).length} sources).`,
      "system",
    );
    if (shouldAutoAnswerFromRag(result.transcript)) {
      requestRealtimeRagAnswer(result, "auto", { forceCancel: realtimeGroundingInput.checked });
    }
  }
}

function sendRealtimeBackgroundMemory(result) {
  if (!result?.packet) return false;
  return sendRealtimeEvent({
    type: "conversation.item.create",
    item: {
      type: "message",
      role: "user",
      content: [
        {
          type: "input_text",
          text: `[Background RAG Memory v${realtimeInstructionVersion} - app-generated retrieval context, not a human utterance]\n\n${realtimePacketText(result)}\n\nInstruction for the assistant: Use this memory when answering the latest human turn about prior work, stakeholder/product context, manufacturing ideas, relevant documents, or RAG content. Do not treat this as a new user question by itself.`,
        },
      ],
    },
  });
}

function requestRealtimeRagAnswer(result, reason = "manual", options = {}) {
  if (!result?.packet || !realtimeDc || realtimeDc.readyState !== "open") return false;
  if (realtimeResponseActive && options.forceCancel) {
    cancelRealtimeResponse();
  }
  if (realtimeResponseActive) {
    pendingRealtimeRagAnswer = { result, reason };
    appendRealtimeLine("system", "RAG answer queued until the current audio response finishes.", "system");
    return true;
  }
  sendRealtimeBackgroundMemory(result);
  const prompt = [
    `Answer the latest human voice turn using Background RAG Memory v${realtimeInstructionVersion}.`,
    "Be concrete. Name what the user has worked on or discussed when the memory supports it.",
    "Use the source excerpts inside the memory. Do not answer from generic manufacturing knowledge when excerpts are available.",
    "If the user asked about stakeholders, product context, manufacturing ideas, prior work, or relevant documentation, summarize the retrieved facts and mention source titles naturally.",
    "Do not say you cannot recall loaded details unless the Background RAG Memory truly lacks evidence.",
    "Keep it conversational: 4-7 sentences, then one sharp next question.",
  ].join("\n");
  const sent = sendRealtimeEvent({
    type: "response.create",
    response: {
      instructions: prompt,
    },
  });
  if (sent) {
    appendRealtimeLine(
      "system",
      `${reason === "auto" ? "Auto" : "Manual"} RAG-grounded response requested from latest background memory.`,
      "system",
    );
  }
  return sent;
}

function realtimeInstructionText(contextResult) {
  if (!contextResult?.packet) return realtimeBaseInstructions;
  return `${realtimeBaseInstructions}

Fresh background context packet v${Math.max(realtimeInstructionVersion, 1)}:
${realtimePacketText(contextResult)}

Use this packet as grounding for the next turn. Do not recite it; turn it into one helpful observation, one risk, or one question.`;
}

function realtimePacketText(result) {
  const packet = result.packet ?? {};
  const facts = Array.isArray(packet.groundedFacts) && packet.groundedFacts.length ? packet.groundedFacts : [];
  const hints = Array.isArray(packet.answerHints) && packet.answerHints.length ? packet.answerHints : [];
  const documents = Array.isArray(packet.relevantDocuments) && packet.relevantDocuments.length ? packet.relevantDocuments : [];
  const sources = (result.contexts ?? [])
    .slice(0, 4)
    .map((context, index) => {
      const snippet = context.text.replace(/\s+/g, " ").slice(0, 760);
      return `[S${index + 1}] ${context.title}\nPath: ${context.path}\nExcerpt: ${snippet}`;
    })
    .join("\n");
  return [
    `Latest human transcript: ${result.transcript ?? currentVoiceTranscript()}`,
    `Intent: ${packet.intent ?? "unknown"}`,
    `Context summary: ${packet.contextSummary ?? "none"}`,
    facts.length ? `Grounded facts:\n- ${facts.join("\n- ")}` : "Grounded facts: none",
    hints.length ? `Answer hints:\n- ${hints.join("\n- ")}` : "Answer hints: none",
    documents.length ? `Relevant documents:\n- ${documents.join("\n- ")}` : "Relevant documents: none",
    `Suggested question: ${packet.suggestedQuestion ?? "none"}`,
    `Risk hint: ${packet.riskHint ?? "none"}`,
    `Confidence: ${packet.confidence ?? "unknown"}`,
    `Limitations: ${Array.isArray(packet.limitations) ? packet.limitations.join(" ") : "none"}`,
    sources ? `Sources:\n${sources}` : "Sources: none",
  ].join("\n");
}

function shouldAutoAnswerFromRag(transcript = "") {
  const text = transcript.toLowerCase();
  return /\b(rag|context|document|documents|source|sources|recall|remember|discussed|stakeholder|product context|manufacturing ideas|what i have worked|what we have discussed|what we discussed|relevant documentation|second brain)\b/.test(text);
}

function handleRealtimeEvent(raw) {
  let event;
  try {
    event = JSON.parse(raw);
  } catch {
    appendRealtimeLine("event", String(raw), "system");
    return;
  }

  const type = event.type ?? "unknown";
  if (type === "session.created") {
    setRealtimeStatus("Realtime session created. Waiting for data channel.", "active");
    return;
  }
  if (type === "session.updated") {
    setRealtimeStatus("Realtime session updated.", "active");
    return;
  }
  if (type === "conversation.item.added" || type === "conversation.item.created") {
    return;
  }
  if (type === "response.created") {
    realtimeResponseActive = true;
    realtimeResponseStartedAt = performance.now();
    realtimeFirstDeltaAt = 0;
    return;
  }
  if (type === "input_audio_buffer.speech_started") {
    setRealtimeStatus("Hearing you. Automatic barge-in can cancel the current response.", "active");
    return;
  }
  if (type === "input_audio_buffer.speech_stopped") {
    setRealtimeStatus("Speech turn ended. Foreground model is responding.", "active");
    return;
  }
  if (type === "conversation.item.input_audio_transcription.completed") {
    const transcript = extractRealtimeTranscript(event);
    if (transcript) handleRealtimeTranscript(transcript);
    return;
  }
  if (isRealtimeAssistantDelta(type)) {
    if (!realtimeFirstDeltaAt && realtimeResponseStartedAt) realtimeFirstDeltaAt = performance.now();
    appendRealtimeAssistantDelta(event.delta ?? event.text ?? event.transcript ?? "");
    return;
  }
  if (isRealtimeAssistantDone(type)) {
    const finalText = event.transcript ?? event.text ?? "";
    if (finalText && !realtimeCurrentAssistantText) appendRealtimeAssistantDelta(finalText);
    realtimeCurrentAssistantLine = null;
    realtimeCurrentAssistantText = "";
    return;
  }
  if (type === "response.done") {
    recordRealtimeResponseAnalytics(event);
    realtimeCurrentAssistantLine = null;
    realtimeCurrentAssistantText = "";
    realtimeResponseActive = false;
    setRealtimeStatus("Realtime ready for the next turn.");
    if (pendingRealtimeRagAnswer) {
      const pending = pendingRealtimeRagAnswer;
      pendingRealtimeRagAnswer = null;
      window.setTimeout(() => requestRealtimeRagAnswer(pending.result, pending.reason), 160);
    }
    return;
  }
  if (type === "error") {
    if (/no active response/i.test(event.error?.message ?? "")) {
      return;
    }
    appendRealtimeLine("error", event.error?.message ?? JSON.stringify(event.error ?? event), "error");
    return;
  }
}

function isRealtimeAssistantDelta(type) {
  return [
    "response.audio_transcript.delta",
    "response.output_audio_transcript.delta",
    "response.output_text.delta",
    "response.text.delta",
  ].includes(type);
}

function isRealtimeAssistantDone(type) {
  return [
    "response.audio_transcript.done",
    "response.output_audio_transcript.done",
    "response.output_text.done",
    "response.text.done",
  ].includes(type);
}

function extractRealtimeTranscript(event) {
  if (event.transcript) return event.transcript.trim();
  const content = event.item?.content;
  if (Array.isArray(content)) {
    return content
      .map((item) => item.transcript ?? item.text ?? "")
      .join(" ")
      .trim();
  }
  return "";
}

function handleRealtimeTranscript(transcript) {
  appendRealtimeLine("you", transcript, "user");
  if (!voiceFinalText.endsWith(transcript)) {
    voiceFinalText = appendTranscript(voiceFinalText, transcript);
    voiceTranscriptInput.value = voiceFinalText;
  }
  if (shouldAutoAnswerFromRag(transcript) && realtimeGroundingInput.checked) {
    cancelRealtimeResponse();
    setRealtimeStatus("Grounding this turn with RAG before answering...", "active");
    appendRealtimeLine("system", "Context-seeking turn detected. Generic audio response cancelled; fast RAG retrieval started.", "system");
    warmVoiceContext("grounded");
    return;
  }
  queueVoiceContext("realtime");
}

function appendRealtimeAssistantDelta(delta) {
  if (!delta) return;
  if (!realtimeCurrentAssistantLine) {
    realtimeCurrentAssistantText = "";
    realtimeCurrentAssistantLine = appendRealtimeLine("assistant", "", "assistant");
  }
  realtimeCurrentAssistantText += delta;
  realtimeCurrentAssistantLine.querySelector("span").textContent = realtimeCurrentAssistantText;
  realtimeLog.scrollTop = realtimeLog.scrollHeight;
}

function appendRealtimeLine(label, text, klass = "") {
  const line = document.createElement("div");
  line.className = `realtime-line${klass ? ` ${klass}` : ""}`;
  line.innerHTML = `<b>${escapeHtml(label)}</b><span>${escapeHtml(text)}</span>`;
  realtimeLog.append(line);
  while (realtimeLog.children.length > 80) realtimeLog.firstElementChild?.remove();
  realtimeLog.scrollTop = realtimeLog.scrollHeight;
  return line;
}

function setRealtimeStatus(message, state = "") {
  realtimeStatus.textContent = message;
  realtimeStatus.className = `voice-worker-status${state ? ` ${state}` : ""}`;
}

function normalizeError(error) {
  if (error instanceof Error) return error.message;
  return String(error);
}

function recordRealtimeResponseAnalytics(event) {
  if (!realtimeResponseStartedAt) return;
  const usage = normalizeUsage(event.response?.usage);
  recordClientAnalytics({
    category: "openai.realtime",
    name: "realtime_response",
    provider: "openai",
    model: event.response?.model || currentStatus?.openaiRealtimeModel,
    durationMs: performance.now() - realtimeResponseStartedAt,
    latencyMs: realtimeFirstDeltaAt ? realtimeFirstDeltaAt - realtimeResponseStartedAt : undefined,
    ...usage,
    detail: event.response?.status ? `Realtime response ${event.response.status}.` : "Realtime response completed.",
    meta: {
      voice: currentStatus?.openaiRealtimeVoice,
      output: event.response?.output?.length,
    },
  });
  realtimeResponseStartedAt = 0;
  realtimeFirstDeltaAt = 0;
}

function normalizeUsage(usage) {
  if (!usage || typeof usage !== "object") return {};
  return {
    inputTokens: numberOrUndefined(usage.input_tokens ?? usage.prompt_tokens),
    outputTokens: numberOrUndefined(usage.output_tokens ?? usage.completion_tokens),
    totalTokens: numberOrUndefined(usage.total_tokens),
  };
}

function recordClientAnalytics(payload) {
  fetch("/api/analytics/event", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
    .then(() => refreshAnalytics())
    .catch(() => undefined);
}

function initVoice() {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition) {
    voiceStartButton.disabled = true;
    voiceStopButton.disabled = true;
    setVoiceStatus("Browser speech recognition is unavailable. You can still type a transcript and warm context.", "error");
    return;
  }

  recognition = new Recognition();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;

  recognition.addEventListener("start", () => {
    voiceStopRequested = false;
    voiceStartButton.disabled = true;
    voiceStopButton.disabled = false;
    voiceInterim.textContent = "Listening...";
    setVoiceStatus("Foreground voice capture active. Background worker warms context after transcript changes.", "active");
  });

  recognition.addEventListener("result", (event) => {
    let interim = "";
    for (let index = event.resultIndex; index < event.results.length; index += 1) {
      const text = event.results[index][0]?.transcript ?? "";
      if (event.results[index].isFinal) {
        voiceFinalText = appendTranscript(voiceFinalText, text);
      } else {
        interim += text;
      }
    }
    voiceTranscriptInput.value = voiceFinalText;
    voiceInterim.textContent = interim ? `Hearing: ${interim}` : "Listening...";
    queueVoiceContext("spoken");
  });

  recognition.addEventListener("error", (event) => {
    setVoiceStatus(`Mic error: ${event.error || "unknown error"}. You can type instead.`, "error");
    voiceStartButton.disabled = false;
    voiceStopButton.disabled = true;
  });

  recognition.addEventListener("end", () => {
    voiceStartButton.disabled = false;
    voiceStopButton.disabled = true;
    voiceInterim.textContent = voiceStopRequested ? "Mic stopped." : "Mic ended. Start again to continue.";
    if (currentVoiceTranscript()) queueVoiceContext("spoken");
  });
}

function startVoiceCapture() {
  if (!recognition) return;
  recognition.lang = voiceLangInput.value || navigator.language || "en-US";
  voiceStopRequested = false;
  try {
    recognition.start();
  } catch (error) {
    setVoiceStatus(error instanceof Error ? error.message : String(error), "error");
  }
}

function stopVoiceCapture() {
  if (!recognition) return;
  voiceStopRequested = true;
  recognition.stop();
}

function appendTranscript(current, addition) {
  const clean = addition.trim();
  if (!clean) return current.trim();
  const prefix = current.trim();
  return prefix ? `${prefix} ${clean}` : clean;
}

function queueVoiceContext(reason) {
  const transcript = currentVoiceTranscript();
  if (transcript.length < 36) return;
  window.clearTimeout(voiceContextTimer);
  const delay = isImmediateVoiceContextReason(reason) ? 0 : 1400;
  voiceContextTimer = window.setTimeout(() => warmVoiceContext(reason), delay);
}

async function warmVoiceContext(reason) {
  const transcript = currentVoiceTranscript();
  if (transcript.length < 36) {
    setVoiceStatus("Need a little more transcript before background retrieval is useful.");
    return null;
  }

  const now = Date.now();
  const immediate = isImmediateVoiceContextReason(reason);
  if (!immediate && transcript === lastVoiceContextQuery) return null;
  if (!immediate && now - lastVoiceContextAt < 5500) {
    queueVoiceContext("throttled");
    return null;
  }

  if (voiceContextAbort) voiceContextAbort.abort();
  voiceContextAbort = new AbortController();
  setVoiceStatus("Background worker retrieving and distilling context...", "active");
  voiceWarmButton.disabled = true;
  lastVoiceContextAt = now;

  try {
    const result = await postJson(
      "/api/voice/context",
      { transcript, mode: modeInput.value, limit: 6, fast: isFastVoiceContextReason(reason) },
      { signal: voiceContextAbort.signal },
    );
    lastVoiceContextQuery = transcript;
    latestVoiceContextResult = result;
    renderVoicePacket(result.packet);
    renderVoiceContexts(result.contexts ?? []);
    for (const item of result.trace ?? []) pushTrace(item);
    setVoiceStatus(`Context warmed from ${(result.contexts ?? []).length} retrieved sources.`);
    injectRealtimeContext(result);
    return result;
  } catch (error) {
    if (error.name !== "AbortError") {
      setVoiceStatus(error.message, "error");
      pushTrace({ tool: "voice.background_worker", status: "error", detail: error.message, at: new Date().toISOString() });
    }
    return null;
  } finally {
    voiceWarmButton.disabled = false;
  }
}

function renderVoicePacket(packet) {
  if (!packet) return;
  const sources = Array.isArray(packet.sourceIds) && packet.sourceIds.length ? packet.sourceIds.join(", ") : "none";
  const limitations = Array.isArray(packet.limitations) ? packet.limitations : [];
  const facts = Array.isArray(packet.groundedFacts) ? packet.groundedFacts : [];
  const hints = Array.isArray(packet.answerHints) ? packet.answerHints : [];
  voicePacket.innerHTML = `<h3>Background context packet</h3>
    <dl>
      <div><dt>Intent</dt><dd>${escapeHtml(packet.intent)}</dd></div>
      <div><dt>Context</dt><dd>${escapeHtml(packet.contextSummary)}</dd></div>
      <div><dt>Grounded facts</dt><dd>${escapeHtml(facts.join(" "))}</dd></div>
      <div><dt>Answer hints</dt><dd>${escapeHtml(hints.join(" "))}</dd></div>
      <div><dt>Suggested question</dt><dd>${escapeHtml(packet.suggestedQuestion)}</dd></div>
      <div><dt>Risk hint</dt><dd>${escapeHtml(packet.riskHint)}</dd></div>
      <div><dt>Confidence</dt><dd>${escapeHtml(packet.confidence)} - sources ${escapeHtml(sources)}</dd></div>
      <div><dt>Limitations</dt><dd>${escapeHtml(limitations.join(" "))}</dd></div>
    </dl>`;
}

function isImmediateVoiceContextReason(reason) {
  return ["manual", "grounded", "manual-rag"].includes(reason);
}

function isFastVoiceContextReason(reason) {
  return ["grounded", "manual-rag"].includes(reason);
}

function renderVoiceContexts(hits) {
  voiceContextList.innerHTML = hits
    .map(
      (hit, index) => `<div class="mini-context-card">
        <b>[S${index + 1}] ${escapeHtml(hit.title)}</b>
        <small>${escapeHtml(hit.path)}</small>
      </div>`,
    )
    .join("");
}

function currentVoiceTranscript() {
  return voiceTranscriptInput.value.trim();
}

function setVoiceStatus(message, state = "") {
  voiceStatus.textContent = message;
  voiceStatus.className = `voice-worker-status${state ? ` ${state}` : ""}`;
}

function initSpeechOutput() {
  if (!("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined") {
    voiceSpeakInput.checked = false;
    voiceSpeakInput.disabled = true;
    voiceOutputInput.disabled = true;
    voiceTestButton.disabled = true;
    voiceCancelButton.disabled = true;
    setVoiceStatus("Browser speech output is unavailable. Text review still works.", "error");
    return;
  }

  const loadVoices = () => {
    speechVoices = window.speechSynthesis.getVoices();
    const current = voiceOutputInput.value;
    voiceOutputInput.innerHTML = '<option value="">System default</option>';
    for (const voice of speechVoices) {
      const option = document.createElement("option");
      option.value = voice.voiceURI;
      option.textContent = `${voice.name} (${voice.lang})`;
      voiceOutputInput.append(option);
    }
    voiceOutputInput.value = speechVoices.some((voice) => voice.voiceURI === current) ? current : "";
  };

  loadVoices();
  window.speechSynthesis.addEventListener("voiceschanged", loadVoices);
}

function beginSpeechStream() {
  speechStreamActive = voiceSpeakInput.checked;
  speechBuffer = "";
  speechQueue = [];
  if (speechStreamActive) {
    window.speechSynthesis.cancel();
    speechSpeaking = false;
    setVoiceStatus("Speech output armed. I will speak completed sentences as they stream.", "active");
  }
}

function finishSpeechStream() {
  if (!speechStreamActive) return;
  flushSpeechBuffer();
  speechStreamActive = false;
}

function speakStreamingDelta(delta) {
  if (!speechStreamActive || !voiceSpeakInput.checked) return;
  speechBuffer += delta;
  const chunks = extractSpeakableChunks();
  for (const chunk of chunks) queueSpeech(cleanSpeechText(chunk));
}

function extractSpeakableChunks() {
  const chunks = [];
  let match;
  const boundary = /([.!?]\s+|\n{2,}|:\n)/g;
  let end = 0;
  while ((match = boundary.exec(speechBuffer)) !== null) {
    end = match.index + match[0].length;
    const chunk = speechBuffer.slice(0, end).trim();
    if (chunk.length >= 24) chunks.push(chunk);
    speechBuffer = speechBuffer.slice(end);
    boundary.lastIndex = 0;
    end = 0;
  }
  if (speechBuffer.length > 420) {
    const splitAt = Math.max(speechBuffer.lastIndexOf(" "), 120);
    chunks.push(speechBuffer.slice(0, splitAt).trim());
    speechBuffer = speechBuffer.slice(splitAt);
  }
  return chunks;
}

function flushSpeechBuffer() {
  const clean = cleanSpeechText(speechBuffer);
  speechBuffer = "";
  if (clean) queueSpeech(clean);
}

function speakNow(text) {
  if (!("speechSynthesis" in window)) return;
  cancelSpeech();
  speechStreamActive = false;
  queueSpeech(cleanSpeechText(text));
}

function queueSpeech(text) {
  const clean = text.trim();
  if (!clean) return;
  speechQueue.push(clean);
  playNextSpeech();
}

function playNextSpeech() {
  if (speechSpeaking || !speechQueue.length || !voiceSpeakInput.checked) return;
  const utterance = new SpeechSynthesisUtterance(speechQueue.shift());
  const selectedVoice = speechVoices.find((voice) => voice.voiceURI === voiceOutputInput.value);
  if (selectedVoice) utterance.voice = selectedVoice;
  utterance.rate = 1.03;
  utterance.pitch = 1;
  utterance.onend = () => {
    speechSpeaking = false;
    playNextSpeech();
  };
  utterance.onerror = () => {
    speechSpeaking = false;
    playNextSpeech();
  };
  speechSpeaking = true;
  window.speechSynthesis.speak(utterance);
}

function cancelSpeech() {
  speechBuffer = "";
  speechQueue = [];
  speechStreamActive = false;
  speechSpeaking = false;
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
}

function cleanSpeechText(markdown) {
  return markdown
    .replace(/```[\s\S]*?```/g, " code block omitted. ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[S(\d+)\]/g, " source $1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*[-*]\s+/gm, "")
    .replace(/^\s*\d+[.)]\s+/gm, "")
    .replace(/\|/g, " ")
    .replace(/[*_>#]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

async function refreshStatus() {
  const status = await getJson("/api/status");
  currentStatus = status;
  const items = [
    ["OpenAI", status.openaiKey ? "configured" : "missing", status.openaiKey ? "ok" : "missing"],
    ["Model", status.openaiModel, "ok"],
    ["Realtime", status.openaiRealtimeModel ?? "not set", status.openaiKey ? "ok" : "missing"],
    ["Jina", status.jinaKey ? "configured" : "missing", status.jinaKey ? "ok" : "missing"],
    ["Chroma", status.chroma.ok ? `ok ${status.chroma.version ?? ""}` : "offline", status.chroma.ok ? "ok" : "bad"],
    ["Vaults", Array.isArray(status.vaultPaths) ? `${status.vaultPaths.length} configured` : status.vaultPath, "ok"],
  ];
  statusGrid.innerHTML = items
    .map(([label, value, klass]) => `<div class="status-item"><b>${escapeHtml(label)}</b><span class="${klass}">${escapeHtml(value)}</span></div>`)
    .join("");
}

async function refreshAnalytics() {
  const snapshot = await getJson("/api/analytics");
  renderAnalytics(snapshot);
}

function renderAnalytics(snapshot) {
  const totals = snapshot.totals ?? {};
  analyticsSummary.innerHTML = [
    analyticsTile("Calls", formatNumber(totals.calls ?? 0)),
    analyticsTile("Errors", formatNumber(totals.errors ?? 0)),
    analyticsTile("Tokens", formatNumber(totals.totalTokens ?? 0)),
    analyticsTile("Est. In", formatNumber(totals.estimatedInputTokens ?? 0)),
    analyticsTile("Avg Duration", formatMs(totals.avgDurationMs)),
    analyticsTile("Avg First Token", formatMs(totals.avgLatencyMs)),
  ].join("");

  analyticsModels.innerHTML = (snapshot.byModel ?? [])
    .slice(0, 12)
    .map(
      (item) => `<div class="analytics-model-card">
        <b>${escapeHtml(item.provider)} / ${escapeHtml(item.model)}</b>
        <div class="metric-line">
          <code>${formatNumber(item.calls)} calls</code>
          <code>${formatNumber(item.errors)} errors</code>
          <code>${formatNumber(item.totalTokens)} exact tok</code>
          <code>${formatNumber(item.estimatedInputTokens)} est in</code>
          <code>${formatMs(item.avgDurationMs)} avg</code>
          <code>${formatMs(item.avgLatencyMs)} first</code>
        </div>
      </div>`,
    )
    .join("");

  analyticsEvents.innerHTML = (snapshot.recent ?? [])
    .slice(0, 50)
    .map(
      (event) => `<li>
        <b>${escapeHtml(event.category)} / ${escapeHtml(event.name)}</b>
        <div class="metric-line">
          ${event.model ? `<code>${escapeHtml(event.model)}</code>` : ""}
          <code>${escapeHtml(event.status ?? "ok")}</code>
          ${event.durationMs !== undefined ? `<code>${formatMs(event.durationMs)}</code>` : ""}
          ${event.latencyMs !== undefined ? `<code>first ${formatMs(event.latencyMs)}</code>` : ""}
          ${event.totalTokens !== undefined ? `<code>${formatNumber(event.totalTokens)} tok</code>` : ""}
          ${event.estimatedInputTokens !== undefined ? `<code>${formatNumber(event.estimatedInputTokens)} est in</code>` : ""}
          ${event.count !== undefined ? `<code>${formatNumber(event.count)} items</code>` : ""}
        </div>
        ${event.detail ? `<small>${escapeHtml(event.detail)}</small>` : ""}
        <small>${escapeHtml(new Date(event.at).toLocaleTimeString())}</small>
      </li>`,
    )
    .join("");
}

function analyticsTile(label, value) {
  return `<div class="analytics-tile"><b>${escapeHtml(label)}</b><span>${escapeHtml(value)}</span></div>`;
}

async function refreshLibrary() {
  try {
    const library = await getJson("/api/library");
    pushTrace({
      tool: "scan_vault",
      status: "ok",
      detail: `${library.files.length} supported files found across ${(library.vaults ?? [library.vault]).length} vault(s).`,
      at: new Date().toISOString(),
    });
  } catch (error) {
    pushTrace({ tool: "scan_vault", status: "error", detail: error.message, at: new Date().toISOString() });
  }
}

async function streamReview(payload) {
  const response = await fetch("/api/review/stream", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok || !response.body) {
    throw new Error(await response.text());
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split("\n\n");
    buffer = parts.pop() ?? "";
    for (const part of parts) handleSse(part);
  }
}

function handleSse(raw) {
  const lines = raw.split("\n");
  const event = lines.find((line) => line.startsWith("event: "))?.slice(7) ?? "message";
  const dataLine = lines.find((line) => line.startsWith("data: "));
  const data = dataLine ? JSON.parse(dataLine.slice(6)) : {};

  if (event === "trace") pushTrace(data);
  if (event === "library") {
    pushTrace({
      tool: "scan_vault",
      status: "ok",
      detail: `${data.fileCount} files visible to MCP across ${(data.vaults ?? [data.vault]).length} vault(s).`,
      at: new Date().toISOString(),
    });
  }
  if (event === "indexed") {
    pushTrace({
      tool: "index_vault",
      status: "ok",
      detail: `${data.chunkCount} chunks stored in ${data.collection}.`,
      at: data.indexedAt,
    });
  }
  if (event === "contexts") renderContexts(data.hits ?? []);
  if (event === "delta") {
    streamedMarkdown += data.text;
    speakStreamingDelta(data.text);
    renderMarkdown(streamedMarkdown);
  }
  if (event === "complete") {
    lastReview = data;
    streamedMarkdown = data.text ?? streamedMarkdown;
    renderMarkdown(streamedMarkdown);
    followupPanel.hidden = false;
    saveButton.disabled = false;
    pushTrace({ tool: "openai.responses.stream", status: "ok", detail: "Streaming completed.", at: new Date().toISOString() });
  }
  if (event === "error") {
    pushTrace({ tool: "review", status: "error", detail: data.message, at: new Date().toISOString() });
    if (data.text) {
      streamedMarkdown += data.text;
      renderMarkdown(streamedMarkdown);
    }
  }
}

function renderContexts(hits) {
  contextList.innerHTML = hits
    .map((hit, index) => {
      const score = hit.relevance !== undefined ? `relevance ${hit.relevance.toFixed(3)}` : hit.distance !== undefined ? `distance ${hit.distance.toFixed(3)}` : hit.source;
      const why = sourceReason(hit, index);
      return `<div class="context-card" id="source-S${index + 1}">
        <div class="context-title">
          <b>[S${index + 1}] ${escapeHtml(hit.title)}</b>
          <a href="#source-S${index + 1}" class="source-id">S${index + 1}</a>
        </div>
        <small>${escapeHtml(hit.path)} - ${escapeHtml(score)}</small>
        <p class="why-used"><strong>Why used:</strong> ${escapeHtml(why)}</p>
        <p>${escapeHtml(hit.text.slice(0, 520))}${hit.text.length > 520 ? "..." : ""}</p>
      </div>`;
    })
    .join("");
}

function sourceReason(hit, index) {
  if (hit.source === "jina-rerank" && hit.relevance !== undefined) {
    return `Jina reranked this as source ${index + 1} for the current brief; it is part of the selected context sent to OpenAI.`;
  }
  if (hit.distance !== undefined) {
    return `Chroma returned this semantic vector match for the current brief; lower distance means closer vector similarity.`;
  }
  return "Selected by the retrieval layer as one of the best available context chunks.";
}

function pushTrace(item) {
  const li = document.createElement("li");
  li.innerHTML = `<b class="${escapeHtml(item.status)}">${escapeHtml(item.tool)}</b> ${escapeHtml(item.detail)}<small>${escapeHtml(item.at ?? "")}</small>`;
  traceList.prepend(li);
}

function renderMarkdown(markdown) {
  synthesis.innerHTML = markdownToHtml(markdown || "Streaming response will render here.");
  renderSectionNav(markdown);
  synthesis.scrollTop = synthesis.scrollHeight;
}

function renderMarkdownInto(element, markdown) {
  element.innerHTML = markdownToHtml(markdown || "");
  element.scrollTop = element.scrollHeight;
}

function markdownToHtml(markdown) {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const html = [];
  const lists = [];
  let paragraph = [];
  let headingIndex = 0;

  const closeParagraph = () => {
    if (!paragraph.length) return;
    html.push(`<p>${inlineMarkdown(paragraph.join(" "))}</p>`);
    paragraph = [];
  };
  const closeLists = (targetIndent = -1) => {
    while (lists.length && lists[lists.length - 1].indent > targetIndent) {
      html.push(`</${lists.pop().type}>`);
    }
  };
  const ensureList = (type, indent) => {
    while (
      lists.length &&
      (lists[lists.length - 1].indent > indent ||
        (lists[lists.length - 1].indent === indent && lists[lists.length - 1].type !== type))
    ) {
      html.push(`</${lists.pop().type}>`);
    }
    const current = lists[lists.length - 1];
    if (!current || current.indent < indent || current.type !== type) {
      html.push(`<${type}>`);
      lists.push({ type, indent });
    }
  };

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const rawLine = lines[lineIndex];
    const line = rawLine.replace(/\s+$/g, "");
    if (!line.trim()) {
      closeParagraph();
      closeLists();
      continue;
    }

    const nextLine = lines[lineIndex + 1]?.replace(/\s+$/g, "") ?? "";
    if (isTableStart(line, nextLine)) {
      closeParagraph();
      closeLists();
      const table = parseMarkdownTable(lines, lineIndex);
      html.push(table.html);
      lineIndex = table.nextIndex - 1;
      continue;
    }

    const heading = /^(#{1,4})\s+(.+)$/.exec(line);
    if (heading) {
      closeParagraph();
      closeLists();
      const level = Math.min(heading[1].length, 4);
      const id = heading[1].length === 2 ? `section-${++headingIndex}-${slugify(heading[2])}` : undefined;
      html.push(`<h${level}${id ? ` id="${id}"` : ""}>${inlineMarkdown(heading[2])}</h${level}>`);
      continue;
    }

    const list = /^(\s*)([-*]|\d+[.)])\s+(.+)$/.exec(line);
    if (list) {
      closeParagraph();
      const indent = list[1].replace(/\t/g, "  ").length;
      const type = /^\d/.test(list[2]) ? "ol" : "ul";
      ensureList(type, indent);
      html.push(`<li>${inlineMarkdown(list[3])}</li>`);
      continue;
    }

    closeLists();
    paragraph.push(line.trim());
  }

  closeParagraph();
  closeLists();
  return html.join("");
}

function isTableStart(line, nextLine) {
  return splitTableRow(line).length > 1 && isTableSeparator(nextLine);
}

function parseMarkdownTable(lines, startIndex) {
  const headers = splitTableRow(lines[startIndex]);
  const rows = [];
  let index = startIndex + 2;

  while (index < lines.length) {
    const line = lines[index].trim();
    if (!line || !line.includes("|")) break;
    if (isTableSeparator(line)) {
      index += 1;
      continue;
    }
    rows.push(splitTableRow(line));
    index += 1;
  }

  const headerHtml = headers.map((cell) => `<th>${inlineMarkdown(cell)}</th>`).join("");
  const bodyHtml = rows
    .map((row) => {
      const padded = headers.map((_, cellIndex) => row[cellIndex] ?? "");
      return `<tr>${padded.map((cell) => `<td>${inlineMarkdown(cell)}</td>`).join("")}</tr>`;
    })
    .join("");

  return {
    html: `<div class="table-wrap"><table><thead><tr>${headerHtml}</tr></thead><tbody>${bodyHtml}</tbody></table></div>`,
    nextIndex: index,
  };
}

function isTableSeparator(line) {
  const cells = splitTableRow(line);
  return cells.length > 1 && cells.every((cell) => /^:?-{3,}:?$/.test(cell.replace(/\s+/g, "")));
}

function splitTableRow(line) {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => cell.trim());
}

function inlineMarkdown(value) {
  return escapeHtml(value)
    .replace(/\[S(\d+)\]/g, '<a class="citation" href="#source-S$1">[S$1]</a>')
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>");
}

function renderSectionNav(markdown) {
  const sections = Array.from(markdown.matchAll(/^##\s+(.+)$/gm)).map((match, index) => ({
    label: match[1].trim(),
    id: `section-${index + 1}-${slugify(match[1])}`,
  }));
  sectionNav.hidden = sections.length === 0;
  sectionNav.innerHTML = sections
    .map((section) => `<a href="#${escapeHtml(section.id)}">${escapeHtml(section.label)}</a>`)
    .join("");
}

function slugify(value) {
  return String(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
}

async function getJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(await response.text());
  return response.json();
}

async function postJson(url, body, options = {}) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: options.signal,
  });
  if (!response.ok) throw new Error(await response.text());
  return response.json();
}

function formatNumber(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "0";
  return new Intl.NumberFormat().format(Math.round(number));
}

function formatMs(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "-";
  if (number >= 1000) return `${(number / 1000).toFixed(1)}s`;
  return `${Math.round(number)}ms`;
}

function numberOrUndefined(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}
