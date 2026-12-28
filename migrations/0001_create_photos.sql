CREATE TABLE photos (
  -- the photo's ID in the iCloud album
  id TEXT PRIMARY KEY CHECK (id <> ''),
  -- changes whenever the photo is edited, and names its files in storage. Apple's
  -- version can contain "/" and "+", so it's converted to be safe in an address
  fingerprint TEXT NOT NULL
    CHECK (fingerprint <> '' AND fingerprint NOT GLOB '*[^A-Za-z0-9_-]*'),
  -- the size of the original, the right way up
  width INTEGER NOT NULL CHECK (width > 0),
  height INTEGER NOT NULL CHECK (height > 0),
  -- times are in milliseconds
  taken_at INTEGER NOT NULL,
  synced_at INTEGER NOT NULL,
  -- when the photo left the album. its details are kept for 30 days after that
  removed_at INTEGER,
  -- a photo stays hidden until it has alt text
  alt_text TEXT CHECK (trim(alt_text) <> ''),
  -- the part of the photo to keep in view when it's cropped, in percent
  focal_x REAL NOT NULL DEFAULT 50 CHECK (focal_x BETWEEN 0 AND 100),
  focal_y REAL NOT NULL DEFAULT 50 CHECK (focal_y BETWEEN 0 AND 100),
  focal_needs_review INTEGER NOT NULL DEFAULT 0 CHECK (focal_needs_review IN (0, 1))
) STRICT;

CREATE INDEX photos_by_date ON photos (taken_at DESC);
