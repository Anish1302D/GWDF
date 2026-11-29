# WellCast Pan-India v4: First-Time AWS Browser Deployment Guide (Zero CLI Required)

This guide walks through deploying **WellCast Pan-India v4** from scratch using **only your web browser** (no AWS CLI and no CloudShell needed). Every deployment file is already pre-built on your Windows PC.

---

## Pre-Built Files Ready on Your PC

1. **`d:\Projects\GWDF\infra\s3_data_bucket_upload\`** (`479` files, `126.8 MB`) — contains the complete Pan-India Data Lake (`raw/`, `curated/`, `forecasts/`, `models/`) and fast state-sharded `api/` JSON bundles (`35` States/UTs, `5,794` blocks, `4` drought scenarios).
2. **`d:\Projects\GWDF\infra\build\lambda_api.zip`** (`5.6 KB`) — ready-to-upload Python serverless API package.
3. **`d:\Projects\GWDF\frontend\dist\`** — compiled React + MapTiler production web app.

*(To refresh these bundles at any time: `.\.venv\Scripts\python.exe infra\package_for_console_upload.py`)*

---

## Step 0: Starting From Your "You don't have any projects yet" Screen (2 min)

1. Choose which AWS account you want to deploy in:
   - **To deploy in this account (`Madhura`):** Click **`Create your first project`** -> name it **`WellCast`** -> choose region **`Asia Pacific (Mumbai) ap-south-1`** (or keep the default region if locked) -> finish creating the project so you land inside the **AWS Management Console**.
   - **Or to switch to your earlier account (`Anish`, `$314` credits):** Click **`Add session`** (or click **`Madhura ▾`** top-right) and sign in to that account, then open your **`WellCast`** project.
2. Once inside the **AWS Management Console**, look at the **top-right bar** and note two things:
   - **Your Region** (e.g., `Mumbai (ap-south-1)` or `Sydney (ap-southeast-2)`). **Keep this exact same region selected for every step below!** *(Exception: IAM and CloudFront automatically say `Global` — that is normal.)*
   - **Your 12-digit Account ID:** Click your account name in the top-right corner -> copy the 12-digit number (without hyphens), e.g., `123456789012`. Anywhere below you see `<ACCOUNT_ID>` or `<REGION>`, substitute yours.
3. **Set a Free Cost Alert / Spend Limit (`$10`–`$20`):**
   - If using AWS Projects (`settings.aws.com/billing`), set the project spend limit to **`$20.00`**.
   - Or search **`Budgets`** in the top search bar -> **Create budget -> Use a template -> Monthly cost budget** -> set **`$5.00`** -> enter your email -> **Create budget**.

---

## Step 1: Create 2 Private S3 Buckets & Upload Data (5 min)

1. In the top AWS search bar, type **`S3`** and open **Amazon S3**.
2. **Create Bucket #1 (Data Lake & Forecast Bundles):**
   - Click the orange **`Create bucket`** button.
   - **Bucket name:** `wellcast-data-<ACCOUNT_ID>` *(all lowercase, e.g., `wellcast-data-123456789012`)*.
   - **Block Public Access settings:** Leave **`Block all public access` CHECKED (ON)**.
   - Scroll to the bottom and click **`Create bucket`**.
3. **Create Bucket #2 (Frontend Website Files):**
   - Click **`Create bucket`** again.
   - **Bucket name:** `wellcast-web-<ACCOUNT_ID>`.
   - Leave **`Block all public access` CHECKED (ON)** -> click **`Create bucket`**.
4. **Drag-and-Drop Your Data Into Bucket #1:**
   - Click on **`wellcast-data-<ACCOUNT_ID>`** -> click **`Upload`**.
   - Open **Windows File Explorer** on your PC and go to:
     ```text
     d:\Projects\GWDF\infra\s3_data_bucket_upload
     ```
   - Select **all 5 folders inside it** (`api`, `curated`, `forecasts`, `models`, `raw`) and **drag-and-drop them** into the AWS S3 Upload box in your browser.
   - Scroll to the bottom and click **`Upload`**. Wait ~30–60 seconds until the bar turns green (**Upload succeeded**), then click **`Close`**.

---

## Step 2: Set Up Amazon Athena Serverless SQL Over S3 (4 min)

1. In the top AWS search bar, type **`Athena`** -> open **Amazon Athena** -> click **`Launch query editor`** (if prompted, choose *Query your data with Trino SQL*).
2. **Set Query Result Location & 100 MB Safety Cap:**
   - In the left sidebar of Athena, click **`Workgroups`** -> click **`Create workgroup`**:
     - **Workgroup name:** `wellcast-wg`
     - Scroll to **Query result configuration** -> **Location of query result:** `s3://wellcast-data-<ACCOUNT_ID>/athena-results/`
     - Expand **Data usage controls -> Per-query data usage control** -> enter **`100`** MB -> click **`Create workgroup`**.
   - Go back to **`Query editor`** (left sidebar) and change the **Workgroup** dropdown (top-right) to **`wellcast-wg`** (click *Acknowledge* if asked).
3. Paste and click **`Run`** on each SQL block below **one at a time** (replace `<ACCOUNT_ID>` with your 12 digits):

```sql
CREATE DATABASE IF NOT EXISTS wellcast;
```

```sql
CREATE EXTERNAL TABLE IF NOT EXISTS wellcast.block (
  block_id STRING, state_code STRING, state STRING, district STRING, block_name STRING,
  extraction_stage STRING, extraction_stage_code INT, lat DOUBLE, lon DOUBLE, elev_m DOUBLE, granularity STRING
)
STORED AS PARQUET
LOCATION 's3://wellcast-data-<ACCOUNT_ID>/raw/block/';
```

```sql
CREATE EXTERNAL TABLE IF NOT EXISTS wellcast.forecasts (
  block_id STRING, state_code STRING, state STRING, district STRING, block_name STRING, scenario STRING,
  rainfall_pct_of_normal INT, forecast_season STRING, current_depth_mbgl DOUBLE,
  predicted_depth_mbgl DOUBLE, lower_bound DOUBLE, upper_bound DOUBLE,
  predicted_yoy_change_mbgl DOUBLE, depth_trend_5yr DOUBLE, risk_class STRING, risk_score DOUBLE,
  resilience_grade STRING, model_version STRING, generated_at TIMESTAMP
)
STORED AS PARQUET
LOCATION 's3://wellcast-data-<ACCOUNT_ID>/forecasts/';
```

```sql
SELECT block_id, state, district, block_name, predicted_depth_mbgl, risk_class, risk_score, resilience_grade
FROM wellcast.forecasts
WHERE scenario = 'normal' AND risk_class <> 'Insufficient Data'
ORDER BY risk_score DESC
LIMIT 10;
```
*(Take a screenshot of that Top-10 All-India query result for your hackathon demo!)*

---

## Step 3: Deploy the Serverless Backend (IAM + AWS Lambda + API Gateway) (6 min)

### 3A. Create the IAM Permission Role for Lambda
1. Search **`IAM`** in the top AWS search bar -> left menu **`Roles`** -> click **`Create role`**.
2. **Trusted entity type:** `AWS service` -> **Service or use case:** select **`Lambda`** -> click **`Next`**.
3. On *Add permissions*, search for **`AWSLambdaBasicExecutionRole`**, check its box -> click **`Next`**.
4. **Role name:** `wellcast-lambda-role` -> click **`Create role`**.
5. Click on the newly created **`wellcast-lambda-role`** -> **`Add permissions` -> `Create inline policy`** -> switch tab at top-right to **`JSON`** -> paste (replacing `<ACCOUNT_ID>`):
   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Effect": "Allow",
         "Action": ["s3:GetObject"],
         "Resource": "arn:aws:s3:::wellcast-data-<ACCOUNT_ID>/api/*"
       }
     ]
   }
   ```
   Click **`Next`** -> **Policy name:** `WellCastReadApiJson` -> **`Create policy`**.

### 3B. Create the AWS Lambda Function
1. Search **`Lambda`** in the top AWS search bar -> click **`Create function`** (make sure your top-right region matches your S3 bucket region!).
2. Choose **`Author from scratch`**:
   - **Function name:** `wellcast-api`
   - **Runtime:** `Python 3.12`
   - Expand **`Change default execution role`** -> choose **`Use an existing role`** -> select **`wellcast-lambda-role`** -> click **`Create function`**.
3. **Upload Code:**
   - Under the **`Code`** tab -> click **`Upload from` -> `.zip file`** -> choose:
     ```text
     d:\Projects\GWDF\infra\build\lambda_api.zip
     ```
     Click **`Save`**.
4. **Set the Handler Name (Important!):**
   - Stay on the **`Code`** tab, scroll down to **`Runtime settings`**, and click **`Edit`**.
   - Change **Handler** from `lambda_function.lambda_handler` to:
     ```text
     lambda_handler.handler
     ```
   - Click **`Save`**.
5. **Set Memory, Timeout & Environment Variables:**
   - Click the **`Configuration`** tab -> **`General configuration`** -> **`Edit`**:
     - **Memory:** `256` MB · **Timeout:** `0` min `10` sec -> **`Save`**.
   - Click **`Environment variables`** (left side under Configuration) -> **`Edit`** -> **`Add environment variable`**:
     - Key: `FORECAST_BUCKET` · Value: `wellcast-data-<ACCOUNT_ID>`
     - Key: `ALLOWED_ORIGIN` · Value: `*`
     - Key: `CACHE_TTL_SECONDS` · Value: `300`
     - Click **`Save`**.

### 3C. Connect Public HTTPS URL via API Gateway
1. Search **`API Gateway`** in the top search bar -> click **`Create API`** -> find **`HTTP API`** (NOT REST API) and click **`Build`**.
2. **Step 1 (Create API):**
   - Click **`Add integration`** -> choose **`Lambda`** -> select **`wellcast-api`**.
   - **API name:** `wellcast-http-api` -> click **`Next`**.
3. **Step 2 (Configure routes):**
   - Set **Method** = `ANY`, **Resource path** = `/{proxy+}`, **Integration target** = `wellcast-api` *(if another default route is listed, change its path to `/{proxy+}`)* -> click **`Next`**.
4. **Step 3 (Define stages):** Leave Stage name as **`$default`** with **Auto-deploy = ON** -> click **`Next`** -> click **`Create`**.
5. **Enable CORS:**
   - In the left menu under *Develop*, click **`CORS`** -> click **`Configure`**:
     - **Access-Control-Allow-Origin:** type `*` and click **Add**
     - **Access-Control-Allow-Methods:** select `GET` and `OPTIONS`
     - **Access-Control-Allow-Headers:** type `content-type` and click **Add**
     - Click **`Save`**.
6. **Test Your Live Backend!**
   - Click **`Stages`** (or **`API: wellcast-http-api`**) in the left menu and copy the **`Invoke URL`** (looks like `https://abc123xyz.execute-api.<region>.amazonaws.com`).
   - Open a new browser tab and visit `<YOUR_INVOKE_URL>/health` — you should see JSON showing `"status": "ok"`, `"states_indexed": 35`, `"blocks_forecasted": 4140`!

---

## Step 4: Build & Host the Live React App on CloudFront HTTPS (6 min)

1. **Rebuild Frontend With Your Live API Gateway URL:**
   - Paste your `<YOUR_INVOKE_URL>` to me in chat (and I will build it for you in 5 seconds!), **OR** run this in PowerShell on your PC:
     ```powershell
     Set-Content -Path "d:\Projects\GWDF\frontend\.env.production" -Value "VITE_API_BASE_URL=https://YOUR_API_ID.execute-api.YOUR_REGION.amazonaws.com"
     cd d:\Projects\GWDF\frontend
     npm run build
     ```
2. **Upload Website Files to Bucket #2 (`wellcast-web-<ACCOUNT_ID>`):**
   - Open **S3 -> `wellcast-web-<ACCOUNT_ID>` -> `Upload`**.
   - Open Windows File Explorer to `d:\Projects\GWDF\frontend\dist`.
   - Drag **`index.html`**, the **`assets`** folder, and the **`geo`** folder into S3 -> click **`Upload`**.
3. **Create Your Public HTTPS CloudFront Website:**
   - Search **`CloudFront`** in the top AWS search bar -> click **`Create a CloudFront distribution`**.
   - **Origin domain:** Click the box and pick `wellcast-web-<ACCOUNT_ID>.s3.<region>.amazonaws.com`.
   - **Origin access:** Select **`Origin access control settings (recommended)`** -> click **`Create new OAC`** -> click **`Create`** in the popup.
   - Scroll down to **Viewer protocol policy:** select **`Redirect HTTP to HTTPS`**.
   - **Web Application Firewall (WAF):** select **`Do not enable security protections`** *(avoids fixed monthly WAF charges!)*.
   - Scroll down to **Settings -> Default root object:** type **`index.html`** *(do not add a leading slash)*.
   - Click **`Create distribution`**.
4. **Paste the Auto-Generated S3 Bucket Policy (Crucial 30-Second Step!):**
   - Right after creating the distribution, a yellow/blue banner appears at the top saying *"The S3 bucket policy needs to be updated"* with a **`Copy policy`** button.
   - Click **`Copy policy`** -> open **S3 -> `wellcast-web-<ACCOUNT_ID>` -> `Permissions` tab** -> scroll to **`Bucket policy` -> `Edit`** -> paste the copied JSON -> click **`Save changes`**.
5. **Open Your Live App!**
   - Back in CloudFront, wait ~2–3 minutes until *Last modified* changes from `Deploying` to a timestamp.
   - Copy the **`Distribution domain name`** (e.g., `https://d1234abcd.cloudfront.net`) and open it in your browser — your Pan-India WellCast v4 app is now **live on AWS**!

---

## Optional Step 5: Run a 2-Minute SageMaker Training Job for Extra AWS Credit Points

If you want a completed **Amazon SageMaker** job in your AWS Console for screenshots/judges, see `Docs/AWS_INFRA_AND_SECURITY.md` or ask in chat once Steps 1–4 are live — `sourcedir.tar.gz` and `curated/ml_train/` are already uploaded in `wellcast-data-<ACCOUNT_ID>`!
