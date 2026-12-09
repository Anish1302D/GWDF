import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ClipboardEdit, CheckCircle2, AlertCircle, ShieldAlert } from "lucide-react";
import { fetchCommunityWellReports, submitCommunityWellReport } from "../api/wellcastApi";
import { formatMessage } from "../i18n";

const WELL_TYPE_IDS = ["dug_well", "borewell", "handpump", "piezometer"];

const DEFAULT_WELL_LABELS = {
  dug_well: "Dug Well (Open Well)",
  borewell: "Borewell / Tubewell",
  handpump: "Drinking-Water Handpump",
  piezometer: "Panchayat Piezometer",
};

export default function CommunityWellReportCard({ forecast, t = {} }) {
  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const [observedDate, setObservedDate] = useState(todayIso);
  const [depthValue, setDepthValue] = useState("");
  const [unit, setUnit] = useState("ft");
  const [wellType, setWellType] = useState("dug_well");
  const [note, setNote] = useState("");

  const [reports, setReports] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [statusMsg, setStatusMsg] = useState(null);

  const blockId = forecast?.block_id || "";
  const ct = t.communityReport || {};

  const loadReports = useCallback(async () => {
    if (!blockId) return;
    const list = await fetchCommunityWellReports(blockId);
    setReports(list);
  }, [blockId]);

  useEffect(() => {
    setStatusMsg(null);
    loadReports();
  }, [loadReports]);

  const convertedPreviewM = useMemo(() => {
    const num = Number(depthValue);
    if (!depthValue || Number.isNaN(num) || num <= 0) return null;
    return unit === "ft" ? Number((num * 0.3048).toFixed(2)) : Number(num.toFixed(2));
  }, [depthValue, unit]);

  if (!forecast) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setStatusMsg(null);
    const num = Number(depthValue);
    if (!num || num <= 0) {
      setStatusMsg({
        type: "error",
        text: ct.errDepth || "Please enter a valid positive water-level depth.",
      });
      return;
    }
    const mbgl = unit === "ft" ? num * 0.3048 : num;
    if (mbgl < 0.1 || mbgl > 250) {
      setStatusMsg({
        type: "error",
        text: ct.errRange || "Converted depth must be between 0.1 m and 250 m below ground level.",
      });
      return;
    }
    if (observedDate > todayIso) {
      setStatusMsg({
        type: "error",
        text: ct.errFuture || "Observation date cannot be in the future.",
      });
      return;
    }

    setSubmitting(true);
    try {
      const res = await submitCommunityWellReport(blockId, {
        observed_date: observedDate,
        depth_value: num,
        unit,
        well_type: wellType,
        note: note.trim(),
      });
      setDepthValue("");
      setNote("");
      setReports(res.reports || []);
      setStatusMsg({
        type: "ok",
        text:
          res.storageMode === "local_demo_fallback"
            ? ct.savedLocal ||
              "Saved as Community Reported (stored in local demo log; official AI model unchanged)."
            : ct.savedApi ||
              "Saved as Community Reported via WellCast API (official AI model unchanged).",
      });
    } catch (err) {
      setStatusMsg({ type: "error", text: err.message || "Could not record observation." });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="card community-report-card no-print" dir="auto">
      <div className="section-head-split">
        <div className="scenario-title-row">
          <ClipboardEdit size={19} className="accent-icon" aria-hidden="true" />
          <div>
            <h3>{ct.title || "Report Today's Well Level"}</h3>
            <p className="muted-text">
              {formatMessage(
                ct.subtitle || "Anonymous field check-in for {block} ({district})",
                {
                  block: forecast.block_name,
                  district: forecast.district,
                }
              )}
            </p>
          </div>
        </div>
        <span className="community-pill">{ct.badge || "Community Reported"}</span>
      </div>

      <div className="community-guardrail-note">
        <ShieldAlert size={15} className="community-guard-icon" aria-hidden="true" />
        <span>
          {ct.guardrail ||
            "Logged separately as Community Reported (Unverified). Single field submissions never retrain or silently alter official CGWB/NASA forecasts."}
        </span>
      </div>

      <form className="community-form" onSubmit={handleSubmit}>
        <div className="community-form-grid">
          <div className="selector-field">
            <label htmlFor="cr-date">{ct.dateLabel || "Observation Date"}</label>
            <input
              id="cr-date"
              type="date"
              max={todayIso}
              value={observedDate}
              onChange={(e) => setObservedDate(e.target.value)}
              required
            />
          </div>

          <div className="selector-field">
            <label htmlFor="cr-depth">
              {ct.depthLabel || "Water-Table Depth"}
              {convertedPreviewM != null ? ` (=${convertedPreviewM} m)` : ""}
            </label>
            <input
              id="cr-depth"
              type="number"
              step="0.1"
              min="0.2"
              max="820"
              placeholder={unit === "ft" ? "38" : "11.5"}
              value={depthValue}
              onChange={(e) => setDepthValue(e.target.value)}
              required
            />
          </div>

          <div className="selector-field">
            <label htmlFor="cr-unit">{ct.unitLabel || "Unit"}</label>
            <select id="cr-unit" value={unit} onChange={(e) => setUnit(e.target.value)}>
              <option value="ft">{ct.unitFt || "Feet below ground (ft)"}</option>
              <option value="m">{ct.unitM || "Metres below ground (m)"}</option>
            </select>
          </div>

          <div className="selector-field">
            <label htmlFor="cr-welltype">{ct.wellTypeLabel || "Well Type"}</label>
            <select id="cr-welltype" value={wellType} onChange={(e) => setWellType(e.target.value)}>
              {WELL_TYPE_IDS.map((id) => (
                <option key={id} value={id}>
                  {ct.wellTypes?.[id] || DEFAULT_WELL_LABELS[id]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="community-note-row">
          <div className="selector-field" style={{ flex: 1 }}>
            <label htmlFor="cr-note">{ct.noteLabel || "Optional Field Note"}</label>
            <input
              id="cr-note"
              type="text"
              maxLength={240}
              placeholder={
                ct.notePlaceholder ||
                "e.g. Measured at dawn before pump start, near Gram Panchayat office"
              }
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          <button type="submit" className="btn-primary" disabled={submitting}>
            <span>
              {submitting
                ? ct.submitting || "Submitting…"
                : ct.submitBtn || "Submit Community Reading"}
            </span>
          </button>
        </div>
      </form>

      {statusMsg && (
        <div
          className={`community-status-banner ${
            statusMsg.type === "ok" ? "status-ok" : "status-err"
          }`}
          role="status"
        >
          {statusMsg.type === "ok" ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
          <span>{statusMsg.text}</span>
        </div>
      )}

      {reports.length > 0 && (
        <div className="community-list-box">
          <div className="community-list-head">
            <strong>
              {formatMessage(ct.recentTitle || "Recent Community-Reported Readings ({count})", {
                count: reports.length,
              })}
            </strong>
            {forecast.current_depth_mbgl != null && (
              <span className="sub-code">
                {formatMessage(ct.officialMedian || "Official CGWB/State Median: {depth} m bgl", {
                  depth: forecast.current_depth_mbgl.toFixed(2),
                })}
              </span>
            )}
          </div>
          <div className="community-items">
            {reports.slice(0, 5).map((r) => {
              const wtLabel =
                ct.wellTypes?.[r.well_type] || DEFAULT_WELL_LABELS[r.well_type] || r.well_type;
              return (
                <div key={r.report_id} className="community-item-row">
                  <div>
                    <strong>{Number(r.depth_mbgl).toFixed(2)} m</strong>{" "}
                    <span className="sub-code">
                      ({r.depth_input} {r.input_unit} · {wtLabel} · {r.observed_date})
                    </span>
                    {r.note && <div className="community-item-note">“{r.note}”</div>}
                  </div>
                  <span className="community-pill-sm">{ct.badge || "Community Reported"}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
