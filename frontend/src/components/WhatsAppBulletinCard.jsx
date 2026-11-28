import React, { useMemo, useState } from "react";
import { Share2, Check, Copy } from "lucide-react";

export default function WhatsAppBulletinCard({ forecast, lang }) {
  const [copied, setCopied] = useState(false);

  const message = useMemo(() => {
    if (!forecast || forecast.risk_class === "Insufficient Data") return "";
    const adv = forecast.advice?.[lang] || forecast.advice?.en || "";
    const rainNote =
      forecast.rainfall_pct_of_normal < 100
        ? ` (${forecast.rainfall_pct_of_normal}% Drought Scenario)`
        : "";
    return [
      `💧 *WellCast Groundwater Early-Warning Bulletin*`,
      `📍 *Block:* ${forecast.block_name}, ${forecast.district} (${forecast.state})`,
      `📅 *Target Season:* ${forecast.forecast_season}${rainNote}`,
      `⚠️ *Risk Level:* ${forecast.risk_class} (Grade ${forecast.resilience_grade || "-"})`,
      `📉 *Forecast Depth:* ${forecast.predicted_depth_mbgl?.toFixed(1)} m bgl (80% Range: ${forecast.lower_bound?.toFixed(1)}–${forecast.upper_bound?.toFixed(1)} m)`,
      `🌾 *Advisory:* ${adv}`,
      `🔗 _Data: CGWB, State GW Depts & NASA Satellite Soil Moisture_`,
    ].join("\n");
  }, [forecast, lang]);

  if (!message) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const waHref = `https://wa.me/?text=${encodeURIComponent(message)}`;

  return (
    <div className="card bulletin-card no-print">
      <div className="section-head-split">
        <div className="scenario-title-row">
          <Share2 size={18} className="accent-icon" />
          <div>
            <h3>Gram Panchayat / KVK WhatsApp Bulletin</h3>
            <p className="muted-text">Share localized early-warning &amp; crop advisory with farmer groups</p>
          </div>
        </div>
        <div className="bulletin-btns">
          <button type="button" className="btn-action-compact" onClick={handleCopy}>
            {copied ? <Check size={14} /> : <Copy size={14} />}
            <span>{copied ? "Copied!" : "Copy Text"}</span>
          </button>
          <a
            href={waHref}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-wa"
          >
            Share on WhatsApp
          </a>
        </div>
      </div>
      <pre className="bulletin-preview">{message}</pre>
    </div>
  );
}
