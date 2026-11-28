import React, { useMemo, useState } from "react";
import { Share2, Check, Copy } from "lucide-react";
import { formatMessage } from "../i18n";

export default function WhatsAppBulletinCard({ forecast, lang, t = {} }) {
  const [copied, setCopied] = useState(false);
  const bt = t.bulletin || {};

  const message = useMemo(() => {
    if (!forecast || forecast.risk_class === "Insufficient Data") return "";
    const adv =
      forecast.advice?.[lang] ||
      t.advice?.messages?.[forecast.risk_class] ||
      forecast.advice?.en ||
      "";
    const rainNote =
      forecast.rainfall_pct_of_normal < 100
        ? ` (${formatMessage(bt.msgDrought || "{pct}% Drought Scenario", {
            pct: forecast.rainfall_pct_of_normal,
          })})`
        : "";
    const riskLabel = t.riskClasses?.[forecast.risk_class] || forecast.risk_class;
    return [
      `💧 *${bt.msgHeader || "WellCast Groundwater Early-Warning Bulletin"}*`,
      `📍 *${bt.msgBlock || "Block"}:* ${forecast.block_name}, ${forecast.district} (${forecast.state})`,
      `📅 *${bt.msgSeason || "Target Season"}:* ${forecast.forecast_season}${rainNote}`,
      `⚠️ *${bt.msgRisk || "Risk Level"}:* ${riskLabel} (${bt.msgGrade || "Grade"} ${forecast.resilience_grade || "-"})`,
      `📉 *${bt.msgForecast || "Forecast Depth"}:* ${forecast.predicted_depth_mbgl?.toFixed(1)} m bgl (${bt.msgRange || "80% Range"}: ${forecast.lower_bound?.toFixed(1)}–${forecast.upper_bound?.toFixed(1)} m)`,
      `🌾 *${bt.msgAdvisory || "Advisory"}:* ${adv}`,
      `🔗 _${bt.msgSource || "Data: CGWB, State GW Depts & NASA Satellite Soil Moisture"}_`,
    ].join("\n");
  }, [forecast, lang, t, bt]);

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
            <h3>{bt.title || "Gram Panchayat / KVK WhatsApp Bulletin"}</h3>
            <p className="muted-text">
              {bt.subtitle || "Share localized early-warning & crop advisory with farmer groups"}
            </p>
          </div>
        </div>
        <div className="bulletin-btns">
          <button type="button" className="btn-action-compact" onClick={handleCopy}>
            {copied ? <Check size={14} /> : <Copy size={14} />}
            <span>{copied ? bt.copied || "Copied!" : bt.copy || "Copy Text"}</span>
          </button>
          <a
            href={waHref}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-wa"
          >
            {bt.shareWa || "Share on WhatsApp"}
          </a>
        </div>
      </div>
      <pre className="bulletin-preview" dir="auto">{message}</pre>
    </div>
  );
}
