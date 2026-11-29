# WellCast — Synchronized Facecam & Voiceover Script (`2:48` / `168s`)

> **Recorded Video File:** `d:\Projects\GWDF\demo\WellCast_AWS_Live_Demo_1080p.mp4` (`1920x1080`, `30 fps`, `2 min 48 sec` — safely under the strict `< 3:00` Techfest limit!)  
> **Live AWS Deployment Recorded:** https://d3h5de8dszpl4v.cloudfront.net  
> **Recommended Facecam Placement (OBS / CapCut / Clipchamp / Canva):** **Bottom-Left** circular or rounded-corner webcam bubble (`~260×260 px`) so the right-hand forecast metrics, XAI bars, and top language dropdown remain 100% unobstructed.

---

## Scene-by-Scene Second-Accurate Voiceover Cues

### `0:00 – 0:22` | Scene 1: Problem, Pan-India Scale & 3-Mode Choropleth Map
- **What happens on screen:** Opens directly on the live All-India Groundwater Risk Map (`35` States & UTs, `5,794` sub-districts). The cursor glides over Rajasthan, Punjab/Haryana, Telangana, and Maharashtra showing live tooltips, then switches the map layer pills between **Depth (m)**, **5-Yr Trend**, and **Risk Class**.
- **What you say:**
  > *"Hi! India extracts more groundwater than any nation on Earth, yet farmers and district planners have no local early warning before borewells run dry. We built **WellCast** on AWS — a Pan-India Groundwater Depletion Forecaster covering **35 States and UTs and nearly 5,800 blocks**. Directly on the national map, you can toggle between **Risk Class**, **Predicted Depth**, and **5-Year Depletion Velocity**."*

---

### `0:22 – 0:54` | Scene 2: State Drill-Down, Block Forecast, 20-Year Scorecard & Explainable AI (`XAI`)
- **What happens on screen:** Selects **Maharashtra** (`352` blocks zoom in over MapTiler tiles), searches **Baramati**, highlights the 6-month predicted depth and `80%` conformal `P10–P90` confidence band, then scrolls smoothly to the **20-Year Aquifer Health Scorecard (`Grade A–F`)** and **Explainable AI (`XAI`)** driver bars (`NASA Deep Soil Wetness`, `Peak Heat`, `Elevation`).
- **What you say:**
  > *"Drilling into Maharashtra and searching **Baramati**, our **Stacked Monotone XGBoost, HistGBM, and Conformal Quantile Regression ensemble** — trained on **3.47 million official CGWB and State Ground Water readings plus 21 years of NASA satellite soil moisture** — predicts next-season depth with calibrated 80% bounds, a **20-year Aquifer Health Grade**, and **Explainable AI** showing the exact hydro-climatic stress drivers."*

---

### `0:54 – 1:26` | Scene 3: Drought Slider, `+1.5°C` Heatwave Stress, Borewell & Crop Simulators + WhatsApp Bulletin
- **What happens on screen:** Clicks through **90%**, **80%**, and **70% Severe Drought**, toggles ON **Compound `+1.5°C` Heatwave & `+15%` Pumping Stress**, tests a borewell depth in the **Dry-Out Check**, switches to **Rainwater Recharge Calculator** (*Borewell Recharge Shaft*), filters **High-Risk Crops** in the Crop Matrix, and copies a **Gram Panchayat WhatsApp Bulletin**.
- **What you say:**
  > *"With precomputed S3 scenarios served by AWS Lambda in under 15 milliseconds, farmers can test **10 to 30 percent monsoon deficits** plus a **+1.5°C compound heatwave**, check if their **borewell depth** risks drying out, calculate **harvestable rainwater in lakh litres**, filter **drought-safe crops** vs sugarcane or paddy, and copy a **one-click WhatsApp bulletin** for Gram Panchayats."*

---

### `1:26 – 1:50` | Scene 4: Cross-India 3-Block Aquifer Comparison Studio
- **What happens on screen:** Clicks the **Compare Blocks** tab, compares blocks across **Maharashtra, Punjab, and Rajasthan** side by side, and glides across the multi-decade Recharts groundwater trajectory chart (`2013–2025`).
- **What you say:**
  > *"In our **Cross-India Comparison Studio**, researchers and planners can benchmark up to three blocks across completely different hydrogeological regimes — like hard-rock Maharashtra, alluvial Punjab, and arid Rajasthan — tracking multi-decade drawdown and recovery side by side."*

---

### `1:50 – 2:16` | Scene 5: National & State Planner Priority Dashboard + CSV Export
- **What happens on screen:** Opens **Planner Dashboard**, highlights national Critical/Watch KPIs, clicks **Haryana** on the **State Leaderboard** (revealing `Badhra` at `69.1 m` Critical / `Stress Index 99.5`), downloads the **Priority Rankings CSV**, and clicks **View on Map** on `#1 Badhra` to jump straight to that severe `Grade F` aquifer hotspot.
- **What you say:**
  > *"For district collectors and Jal Shakti planners, the **Planner Dashboard** ranks all **4,140 forecasted blocks** by composite aquifer stress, drills into hotspots like **Haryana's Badhra block at 69 metres depth**, exports actionable **CSV tables** for tanker and check-dam budgets, and jumps straight to any hotspot on the map."*

---

### `2:16 – 2:36` | Scene 6: Inclusive Access Across All 22 Constitutional Indian Languages
- **What happens on screen:** Uses the compact top-right `🌐` dropdown to switch the entire live interface through **Hindi (`हिन्दी`)**, **Marathi (`मराठी`)**, **Tamil (`தமிழ்`)**, **Punjabi (`ਪੰਜਾਬੀ`)**, and back to **English**.
- **What you say:**
  > *"To ensure real grassroots adoption, WellCast localizes the entire interface and farmer advisories across **English and all 22 Constitutional Indian Languages** — including Hindi, Marathi, Tamil, and Punjabi — right from one compact dropdown."*

---

### `2:36 – 2:48` | Scene 7: Zero-Fabricated-Data Provenance, Serverless AWS Cost & Closing
- **What happens on screen:** Opens the **Data Sources & Stacked AI** modal (`+15.61%` Pre-Monsoon holdout skill, zero fabricated data), closes it, and returns to the full **All-India Map** closing shot.
- **What you say:**
  > *"Built 100% serverlessly on **Amazon S3, Athena, Lambda, API Gateway, and CloudFront OAC**, WellCast runs for **under one dollar a month** with zero fabricated data — helping India see groundwater stress before it hits. Thank you!"*
