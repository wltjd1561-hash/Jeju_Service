CREATE TABLE tourism_arrivals (
  cadence TEXT NOT NULL CHECK (cadence IN ('daily','monthly')),
  period TEXT NOT NULL,
  domestic INTEGER NOT NULL CHECK (domestic >= 0),
  international INTEGER NOT NULL CHECK (international >= 0),
  total INTEGER NOT NULL CHECK (total = domestic + international),
  PRIMARY KEY (cadence, period)
);
CREATE TABLE tourism_arrival_refresh (
  cadence TEXT PRIMARY KEY CHECK (cadence IN ('daily','monthly')),
  method TEXT CHECK (method IN ('snapshot','csv')),
  verified_at TEXT,
  attempted_at TEXT,
  failed INTEGER NOT NULL CHECK (failed IN (0,1)),
  checksum TEXT
);
