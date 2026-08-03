# FraudShield: Bank-Grade Fraud Detection & Account Auditing Platform

**FraudShield** is a professional, final-year academic project web application that enables financial account monitoring, money transfer auditing, and smart bank statement transaction parsing. It integrates rule-based heuristic filters with machine learning algorithms (Isolation Forest and Random Forest) to evaluate transaction risk in real time.

---

## Key Features

1. **Secure Session Authorization**: Secure authentication with JWT authorization tokens, password complexity checks, and simulated Two-Factor Authentication (2FA) with real-time console verification codes.
2. **Premium Neo-Bank Portfolios**: Manage linked accounts (Checking, Savings, Credit Cards, and Investment portfolios) with credit card card designs, virtual SIM chips, and primary switch parameters.
3. **CSV Statement Risk Analysis**: Imports CSV transactions and flags outliers, duplicates, rapid transfers, blacklisted references, and irregular timing.
4. **Atomic Internal Transfers**: Scores transfers before confirmation, moves funds atomically, and writes matched sender/receiver transaction entries.
5. **Interactive Fraud Center**: Allows auditors to approve or flag transactions. Submitting feedback triggers the ML microservice to retrain model weights, update metrics (Accuracy, Precision, Recall, F1), and record log improvements.
6. **Admin & Messaging**: View-only account/fraud monitoring plus persisted direct user messaging with read status.
7. **Responsive Theme System**: Persisted light/dark themes with a consistent deep-blue accent and theme-aware charts.

---

## Technical Architecture

The platform operates on a modular, three-tier architecture:

```mermaid
graph TD
    A[React.js Frontend client] <-->|Rest API / JSON| B[Node.js Express Backend]
    B <-->|HTTP Proxy| C[FastAPI ML Engine]
    B <-->|Queries| D[SQLite Relational Database]
    C <-->|Reads/Writes| E[Scikit-Learn Pickled Weights]
```

### Stack Detail
- **Client Interface**: React.js (Vite) + Tailwind CSS + Lucide Icons + Recharts
- **Core Server API**: Node.js + Express.js + SQLite3 database
- **Artificial Intelligence Engine**: Python 3.12 + FastAPI + Scikit-Learn + Pandas + Numpy

---

## Directory Map

- `/backend`: Core REST API, JWT middlewares, SQLite schema initializers, and mock data seeder.
- `/ml-engine`: FastAPI endpoints, preprocessing pipelines, model serialization models, and retrain controllers.
- `/frontend`: Responsive dashboard layouts, global AuthContext states, page templates, and template CSV downloads.

---

## Installation & Getting Started

Follow these steps to run all services concurrently:

### Prerequisites
- [Node.js](https://nodejs.org/) (v18+ recommended)
- [Python](https://www.python.org/) (v3.10+ recommended)

---

### Step 1: Initialize the Node.js API Backend
1. Navigate to `/backend`:
   ```bash
   cd ../backend
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Initialize the server (automatically constructs schemas and seeds the SQLite `database.db` on first run):
   ```bash
   npm run start
   ```

---

### Step 2: Initialize the Vite React Frontend
1. Navigate to `/frontend`:
   ```bash
   cd ../frontend
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Start the bundler:
   ```bash
   npm run dev
   ```
4. Access the portal at [http://localhost:5173/](http://localhost:5173/) in your web browser.

Create `backend/.env` from `backend/.env.example` before production use. Never commit secrets or Gmail app passwords.

### Real email OTP and ML scoring

For real OTP delivery, set `EMAIL_USER` to the Gmail address that sends the code and `EMAIL_PASS` to a Gmail App Password in `backend/.env`. Gmail requires 2-Step Verification and an App Password for this SMTP setup; do not use your normal Gmail password. [Nodemailer’s Gmail guide](https://nodemailer.com/guides/using-gmail) documents this setup and notes that OAuth 2.0 is preferable for higher-volume production delivery.

Start the ML service in a third terminal to enable model-assisted transfer scoring:

```bash
cd ml-engine
python -m venv venv
venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Set `REQUIRE_ML_ENGINE=true` in production when transfers must stop if the FastAPI model is unavailable. With it set to `false`, FraudShield retains behavioral scoring during a temporary ML outage.

Newly linked accounts receive a configurable demo-only virtual balance (`DEMO_INITIAL_BALANCE=50000`). It is not connected to a real bank or payment rail.

---

## Demonstration Credentials

Log in using the pre-seeded academic profile:

- **Email Address**: `demo@fraudshield.com`
- **Password**: `Password@123`
- **2FA OTP Code**: Retrieve the 6-digit code printed directly inside your Node.js backend console output upon submitting credentials!

---

## Running Verification Suites

You can execute automated testing scripts in each directory:

- **ML Pipeline verification**: In `/ml-engine`, run `venv\Scripts\python test_ml_pipeline.py`.
- **Database & Seeder verification**: In `/backend`, run `node test_backend.js`.
- **Feature verification**: In `/backend`, run `npm run test:accounts`, `npm run test:admin`, `npm run test:transfers`, `npm run test:statements`, and `npm run test:messages`.
