import React, { useEffect, useRef, useState } from "react";
import { Droplets, Volume2, Square, Loader2 } from "lucide-react";
import { fetchNeuralVoiceAdvisory } from "../api/wellcastApi";
import { formatMessage } from "../i18n";

const LANG_BCP47 = {
  en: "en-IN",
  hi: "hi-IN",
  mr: "mr-IN",
  bn: "bn-IN",
  te: "te-IN",
  ta: "ta-IN",
  gu: "gu-IN",
  ur: "ur-IN",
  kn: "kn-IN",
  or: "hi-IN",
  ml: "ml-IN",
  pa: "pa-IN",
  as: "bn-IN",
  ne: "ne-NP",
  sa: "hi-IN",
  kok: "mr-IN",
  mai: "hi-IN",
  doi: "hi-IN",
  brx: "hi-IN",
  mni: "bn-IN",
  sat: "hi-IN",
  ks: "ur-IN",
  sd: "ur-IN",
};

export default function AquiferTankCard({ forecast, lang = "en", t = {} }) {
  const [speaking, setSpeaking] = useState(false);
  const [loadingAudio, setLoadingAudio] = useState(false);
  const [voiceGender, setVoiceGender] = useState("female"); // "female" | "male"
  const [speechNotice, setSpeechNotice] = useState("");
  const audioRef = useRef(null);
  const reqIdRef = useRef(0);

  const tk = t.tankCard || {};

  const stopAllAudio = () => {
    reqIdRef.current += 1;
    if (audioRef.current) {
      try {
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
      } catch {
        // ignore audio stop error
      }
      audioRef.current = null;
    }
    if (typeof window !== "undefined" && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
    setLoadingAudio(false);
    setSpeaking(false);
  };

  useEffect(() => {
    stopAllAudio();
    setSpeechNotice("");
  }, [forecast?.block_id, forecast?.scenario, lang, voiceGender]);

  useEffect(() => {
    return () => {
      stopAllAudio();
    };
  }, []);

  if (!forecast || forecast.risk_class === "Insufficient Data" || forecast.predicted_depth_mbgl == null) {
    return null;
  }

  const pred = Number(forecast.predicted_depth_mbgl);
  const curr = forecast.current_depth_mbgl != null ? Number(forecast.current_depth_mbgl) : pred;
  const low = forecast.lower_bound != null ? Number(forecast.lower_bound) : pred;
  const high = forecast.upper_bound != null ? Number(forecast.upper_bound) : pred;
  const recBest = forecast.record_shallowest_mbgl != null ? Number(forecast.record_shallowest_mbgl) : null;
  const recWorst = forecast.record_deepest_mbgl != null ? Number(forecast.record_deepest_mbgl) : null;

  const maxScaleM = Math.max(20, Math.ceil(Math.max(pred, curr, high, recWorst || 0, 15) * 1.18));
  const yPct = (depthM) => Math.min(96, Math.max(4, (depthM / maxScaleM) * 100));

  const predYPct = yPct(pred);
  const currYPct = yPct(curr);
  const bandTopPct = yPct(Math.min(low, high));
  const bandHeightPct = Math.max(2, yPct(Math.max(low, high)) - bandTopPct);
  const fillPct = Math.round(Math.max(6, Math.min(94, 100 - predYPct)));

  const predFeet = Math.round(pred * 3.28084);
  const spokenFeet = Math.max(3, predFeet);
  const spokenMeters = String(Math.max(1, Math.round(pred)));
  const dugWellDryRisk = pred > 12.0;

  let tankStatus = tk.statusHealthy || "Healthy Reserve — Shallow Dug Wells Recharged";
  let tankColor = "#0284C7";
  if (forecast.risk_class === "Critical" || pred >= 16) {
    tankStatus = tk.statusLow || "Low Aquifer Reserve — Shallow Wells at Risk of Drying";
    tankColor = "#DC2626";
  } else if (forecast.risk_class === "Watch" || pred >= 9) {
    tankStatus = tk.statusModerate || "Moderate Reserve — Ration Summer Borewell Hours";
    tankColor = "#D97706";
  }

  // Build warm, natural conversational Indian speech (tailored per risk class)
  const spokenKey =
    forecast.risk_class === "Critical"
      ? "spokenCritical"
      : forecast.risk_class === "Watch"
      ? "spokenWatch"
      : "spokenSafe";

  const defaultSpokenTemplates = {
    spokenSafe:
      "Hey, Namaste! Hope things are going really well at home and on the farm.||So I just checked the water levels around {block} in {district}, and honestly, it's looking quite reassuring this season — water's sitting comfortably around {feet} feet down, so roughly {meters} metres deep.||Just keep letting monsoon water soak into your farm pond or recharge pit, and mulch around your crops when it gets warm.||Your wells are in good shape to see you right through summer. Take care!",
    spokenWatch:
      "Hey, Namaste! Let's quickly check how the water's looking around {block} in {district}, haan?||So this season, water levels are dipping a bit — sitting around {feet} feet down, roughly {meters} metres deep. Nothing to panic about, we just need to be a little smart with watering.||If you can, use drip lines or sprinklers instead of letting water run open in channels, and don't over-run the borewell in peak afternoon heat.||Manage that much, and your well will stay steady right till the next rains. Take care!",
    spokenCritical:
      "Hey, Namaste! Listen, let's look closely at {block} in {district} together, okay?||Honestly, underground water is quite stretched here right now — it's sitting nearly {feet} feet down, around {meters} metres deep.||So look, my genuine advice? Don't put hard-earned money into drilling a new borewell right now. Switch over to drip pipes instead of open watering, and go with hardy crops like jowar, bajra, or chana.||If we just take that bit of care this season, your existing well won't give up on you when April and May heat arrives. Take care!",
  };

  const chosenSpokenTpl = tk[spokenKey] || defaultSpokenTemplates[spokenKey];
  const speechText = formatMessage(chosenSpokenTpl, {
    block: forecast.block_name,
    district: forecast.district,
    risk: t.riskClasses?.[forecast.risk_class] || forecast.risk_class,
    meters: spokenMeters,
    feet: spokenFeet,
  });

  const fallbackBrowserSpeak = () => {
    if (
      typeof window === "undefined" ||
      !window.speechSynthesis ||
      typeof SpeechSynthesisUtterance === "undefined"
    ) {
      setSpeechNotice(
        tk.voiceUnsupported || "Audio playback is unavailable on this browser."
      );
      return;
    }
    const synth = window.speechSynthesis;
    synth.cancel();
    const utter = new SpeechSynthesisUtterance(speechText.replace(/\s*\|\|\s*/g, " "));
    const targetTag = LANG_BCP47[lang] || "en-IN";
    utter.lang = targetTag;
    const voices = synth.getVoices ? synth.getVoices() : [];
    const prefix = targetTag.split("-")[0].toLowerCase();
    const matched =
      voices.find((v) => v.lang?.toLowerCase() === targetTag.toLowerCase()) ||
      voices.find((v) => v.lang?.toLowerCase().startsWith(prefix)) ||
      null;
    if (matched) {
      utter.voice = matched;
    }
    utter.rate = 0.96;
    utter.onend = () => setSpeaking(false);
    utter.onerror = () => setSpeaking(false);
    setSpeaking(true);
    synth.speak(utter);
  };

  const handleToggleVoice = async () => {
    if (speaking || loadingAudio) {
      stopAllAudio();
      return;
    }
    setSpeechNotice("");
    const myReq = reqIdRef.current + 1;
    reqIdRef.current = myReq;
    setLoadingAudio(true);

    try {
      const { dataUrl } = await fetchNeuralVoiceAdvisory({
        text: speechText,
        lang,
        gender: voiceGender,
      });
      if (reqIdRef.current !== myReq) return;
      const audio = new Audio(dataUrl);
      audioRef.current = audio;
      audio.onended = () => {
        if (reqIdRef.current === myReq) {
          setSpeaking(false);
        }
      };
      audio.onerror = () => {
        if (reqIdRef.current === myReq) {
          setSpeaking(false);
          fallbackBrowserSpeak();
        }
      };
      setLoadingAudio(false);
      setSpeaking(true);
      await audio.play();
    } catch {
      if (reqIdRef.current !== myReq) return;
      setLoadingAudio(false);
      fallbackBrowserSpeak();
    }
  };

  return (
    <div className="card tank-card">
      <div className="section-head-split">
        <div className="scenario-title-row">
          <Droplets size={19} className="accent-icon" />
          <div>
            <h3>{tk.title || "Underground Aquifer Tank View"}</h3>
            <p className="muted-text">
              {tk.subtitle || "Visual water-table cross-section in metres & feet below ground"}
            </p>
          </div>
        </div>

        <div className="voice-controls-group no-print">
          <div
            className="voice-gender-toggle"
            role="group"
            aria-label={tk.voicePersonaAria || "Select Indian voice"}
          >
            <button
              type="button"
              className={`voice-gender-btn ${voiceGender === "female" ? "active" : ""}`}
              onClick={() => setVoiceGender("female")}
              title={tk.voiceFemale || "Didi (Female)"}
            >
              {tk.voiceFemale || "Didi"}
            </button>
            <button
              type="button"
              className={`voice-gender-btn ${voiceGender === "male" ? "active" : ""}`}
              onClick={() => setVoiceGender("male")}
              title={tk.voiceMale || "Dada (Male)"}
            >
              {tk.voiceMale || "Dada"}
            </button>
          </div>

          <button
            type="button"
            className={`btn-voice ${speaking ? "is-speaking" : ""}`}
            onClick={handleToggleVoice}
          >
            {loadingAudio ? (
              <Loader2 size={14} className="spin-icon" />
            ) : speaking ? (
              <Square size={14} />
            ) : (
              <Volume2 size={15} />
            )}
            <span>
              {loadingAudio
                ? tk.loadingVoiceBtn || "Preparing…"
                : speaking
                ? tk.stopVoiceBtn || "Stop Audio"
                : tk.listenVoiceBtn || "Listen Advisory"}
            </span>
          </button>
        </div>
      </div>

      {speechNotice && (
        <p className="muted-text" style={{ marginTop: "0.35rem" }}>
          {speechNotice}
        </p>
      )}

      <div className="tank-layout">
        <div className="tank-visual-wrap" aria-hidden="true">
          <div className="tank-ground-cap">
            <span>{tk.groundSurface || "Ground Surface (0 m / 0 ft)"}</span>
          </div>
          <div className="tank-cylinder">
            {/* P10-P90 uncertainty band */}
            <div
              className="tank-uncertainty-band"
              style={{ top: `${bandTopPct}%`, height: `${bandHeightPct}%` }}
            />
            {/* Current depth reference line */}
            <div className="tank-current-line" style={{ top: `${currYPct}%` }}>
              <span>
                {tk.todayTag || "Latest"}: {curr.toFixed(1)} m
              </span>
            </div>
            {/* Shallow dug-well intake floor (~12 m) */}
            {12 < maxScaleM * 0.92 && (
              <div className="tank-dugwell-line" style={{ top: `${yPct(12)}%` }}>
                <span>{tk.dugWellFloor || "Dug-Well Zone (~12 m / 40 ft)"}</span>
              </div>
            )}
            {/* Animated water column below predicted water table */}
            <div
              className="tank-water-fill"
              style={{
                height: `${fillPct}%`,
                background:
                  forecast.risk_class === "Critical"
                    ? "linear-gradient(180deg, rgba(220,38,38,0.72) 0%, rgba(153,27,27,0.9) 100%)"
                    : forecast.risk_class === "Watch"
                    ? "linear-gradient(180deg, rgba(14,165,233,0.78) 0%, rgba(2,132,199,0.95) 100%)"
                    : "linear-gradient(180deg, rgba(14,165,233,0.85) 0%, rgba(3,105,161,0.96) 100%)",
              }}
            >
              <div className="tank-water-surface-label">
                {tk.forecastTag || "Forecast"}: {pred.toFixed(1)} m ({predFeet} ft)
              </div>
            </div>
          </div>
          <div className="tank-bottom-scale">
            <span>
              {formatMessage(tk.scaleBottom || "Column Depth: {depth} m ({feet} ft)", {
                depth: maxScaleM,
                feet: Math.round(maxScaleM * 3.28084),
              })}
            </span>
          </div>
        </div>

        <div className="tank-readout">
          <div className="tank-status-pill" style={{ borderColor: tankColor, color: tankColor }}>
            <strong>{tankStatus}</strong>
          </div>

          <div className="tank-kv-list">
            <div className="tank-kv">
              <span>{tk.waterDepthLabel || "Forecast Water Depth"}</span>
              <strong>
                {pred.toFixed(2)} m ({predFeet} ft)
              </strong>
            </div>
            <div className="tank-kv">
              <span>{tk.uncertaintyLabel || "P10–P90 Uncertainty Range"}</span>
              <strong>
                {low.toFixed(1)} – {high.toFixed(1)} m ({Math.round(low * 3.28084)}–
                {Math.round(high * 3.28084)} ft)
              </strong>
            </div>
            {recBest != null && recWorst != null && (
              <div className="tank-kv">
                <span>{tk.histSpanLabel || "20-Yr Shallowest / Deepest"}</span>
                <strong>
                  {recBest.toFixed(1)} m / {recWorst.toFixed(1)} m
                </strong>
              </div>
            )}
            <div className="tank-kv">
              <span>{tk.dugWellImpactLabel || "Open Dug-Well Impact"}</span>
              <strong className={dugWellDryRisk ? "delta-bad" : "delta-good"}>
                {dugWellDryRisk
                  ? tk.dugWellRiskYes || "Below 12 m — shallow open wells risk seasonal drying"
                  : tk.dugWellRiskNo || "Within 12 m — shallow dug-well column reachable"}
              </strong>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
