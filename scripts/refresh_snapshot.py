"""Build the deploy fallback from the public, read-only native Google Sheet."""

import csv
import io
import json
import re
from pathlib import Path
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
CSV_URL = (
    "https://docs.google.com/spreadsheets/d/"
    "1D_03f8j1U21FRCpFgJbQkB7FyZrievAlFmNCp0t8La0/"
    "export?format=csv&gid=499210690"
)
TARGET = ROOT / "data/snapshot.json"

request = Request(CSV_URL, headers={"User-Agent": "InfluencerMap/1.0"})
with urlopen(request, timeout=25) as response:
    if response.status != 200 or "csv" not in response.headers.get("content-type", ""):
        raise RuntimeError("Google Sheet did not return public CSV")
    content = response.read().decode("utf-8-sig")

parsed = list(csv.reader(io.StringIO(content)))
if len(parsed) < 2 or len(parsed[0]) != 20 or parsed[0][0] != "식당명":
    raise RuntimeError("Unexpected Sheet header")
rows = [row + [""] * (20 - len(row)) for row in parsed[1:] if any(cell.strip() for cell in row)]
for index, row in enumerate(rows, 2):
    if len(row) != 20:
        raise RuntimeError(f"Wrong column count at Sheet row {index}")
    lat, lng = float(row[13]), float(row[14])
    if not (37.42 < lat < 37.59 and 126.9 < lng < 127.18):
        raise RuntimeError(f"Coordinate outside supported Seoul envelope at row {index}")
    if not re.fullmatch(r"https://www.youtube.com/watch\?v=[A-Za-z0-9_-]{11}", row[16]):
        raise RuntimeError(f"Missing video URL at row {index}")
    if not all(row[column].startswith("https://") for column in (17, 18, 19)):
        raise RuntimeError(f"Missing raw map URL at row {index}")

TARGET.parent.mkdir(parents=True, exist_ok=True)
TARGET.write_text(json.dumps({"rows": rows}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
unique = {(r[0], r[4]) for r in rows}
print(json.dumps({"rows": len(rows), "unique_places": len(unique), "snapshot_bytes": TARGET.stat().st_size}, ensure_ascii=True))
