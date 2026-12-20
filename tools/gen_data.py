"""Generate a fictional, floor-aware indoor dataset for a Jakarta hospital,
following the ArcGIS Indoors information model (Facilities, Levels, Units)
plus an Assets layer and a Work Orders table."""
import json, math, random, os, datetime as dt

random.seed(42)
OUT = os.path.join(os.path.dirname(__file__), "..", "data")
os.makedirs(OUT, exist_ok=True)

LON0, LAT0 = 106.82700, -6.23500           # SW corner of footprint (demo location, Jakarta Selatan)
ROT = math.radians(12)                      # small rotation so it doesn't look axis-perfect
M_LAT = 110574.0
M_LON = 111320.0 * math.cos(math.radians(LAT0))
NOW = dt.datetime(2026, 12, 20, 22, 0, tzinfo=dt.timezone(dt.timedelta(hours=7)))

def ll(x, y):
    xr = x * math.cos(ROT) - y * math.sin(ROT)
    yr = x * math.sin(ROT) + y * math.cos(ROT)
    return [round(LON0 + xr / M_LON, 8), round(LAT0 + yr / M_LAT, 8)]

def rect(x0, y0, x1, y1):
    return [[ll(x0, y0), ll(x1, y0), ll(x1, y1), ll(x0, y1), ll(x0, y0)]]

FAC_ID, FAC_NAME = "KGH", "Kenanga General Hospital"
LEVELS = [
    ("KGH.L1", "Lantai 1", "L1", 1, 0),
    ("KGH.L2", "Lantai 2", "L2", 2, 1),
    ("KGH.L3", "Lantai 3", "L3", 3, 2),
]
# (code, name, use_type, x0, y0, x1, y1) in local metres; building is 120 x 60, corridor y 26-34
CORE = [("LIFT", "Lift", "Elevator", 56, 34, 64, 46), ("STR", "Tangga", "Stairs", 56, 46, 64, 60),
        ("WC", "Toilet", "Restroom", 56, 0, 64, 26), ("COR", "Koridor", "Corridor", 0, 26, 120, 34)]
ROOMS = {
    "KGH.L1": [("LOB", "Lobi & Pendaftaran", "Lobby", 0, 34, 24, 60), ("IGD", "IGD", "Emergency", 24, 34, 56, 60),
               ("RAD", "Radiologi", "Imaging", 64, 34, 92, 60), ("FAR", "Farmasi", "Pharmacy", 92, 34, 120, 60),
               ("RES", "IGD Resusitasi", "Emergency", 0, 0, 20, 26), ("OBS", "IGD Observasi", "Emergency", 20, 0, 40, 26),
               ("GAM", "Gudang Alat Medis", "Equipment Store", 40, 0, 56, 26), ("POA", "Poliklinik A", "Clinic", 64, 0, 84, 26),
               ("POB", "Poliklinik B", "Clinic", 84, 0, 104, 26), ("LAB", "Laboratorium", "Laboratory", 104, 0, 120, 26)],
    "KGH.L2": [("ICU", "ICU", "Intensive Care", 0, 34, 32, 60), ("HCU", "HCU", "Intensive Care", 32, 34, 56, 60),
               ("MEL", "Rawat Inap Melati", "Ward", 64, 34, 92, 60), ("ANG", "Rawat Inap Anggrek", "Ward", 92, 34, 120, 60),
               ("NSI", "Nurse Station ICU", "Nurse Station", 0, 0, 14, 26), ("RAL", "Ruang Alat L2", "Equipment Store", 14, 0, 30, 26),
               ("ISO", "Ruang Isolasi", "Ward", 30, 0, 56, 26), ("NSW", "Nurse Station Rawat Inap", "Nurse Station", 64, 0, 78, 26),
               ("MAW", "Rawat Inap Mawar", "Ward", 78, 0, 120, 26)],
    "KGH.L3": [("OK1", "Kamar Operasi 1", "Operating Room", 0, 34, 18, 60), ("OK2", "Kamar Operasi 2", "Operating Room", 18, 34, 36, 60),
               ("OK3", "Kamar Operasi 3", "Operating Room", 36, 34, 56, 60), ("REC", "Ruang Pemulihan", "Recovery", 64, 34, 92, 60),
               ("CSD", "CSSD (Sterilisasi)", "Sterilization", 92, 34, 120, 60), ("PRE", "Ruang Persiapan", "Prep", 0, 0, 20, 26),
               ("ANS", "Gudang Anestesi", "Equipment Store", 20, 0, 40, 26), ("GA3", "Gudang Alat L3", "Equipment Store", 40, 0, 56, 26),
               ("IPS", "Bengkel Elektromedis (IPSRS)", "Biomedical Workshop", 64, 0, 96, 26), ("ADM", "Administrasi", "Office", 96, 0, 120, 26)],
}

facilities = {"type": "FeatureCollection", "features": [{"type": "Feature", "geometry": {"type": "Polygon", "coordinates": rect(0, 0, 120, 60)},
              "properties": {"FACILITY_ID": FAC_ID, "NAME": FAC_NAME, "NAME_LONG": FAC_NAME + " (fictional demo)",
                             "SITE_ID": "KGH.SITE", "ADDRESS": "Jakarta Selatan, DKI Jakarta (demo location)", "HEIGHT_RELATIVE": 13.5}}]}
levels = {"type": "FeatureCollection", "features": []}
units = {"type": "FeatureCollection", "features": []}
unit_index = {}
for lid, name, short, num, vo in LEVELS:
    levels["features"].append({"type": "Feature", "geometry": {"type": "Polygon", "coordinates": rect(0, 0, 120, 60)},
        "properties": {"LEVEL_ID": lid, "FACILITY_ID": FAC_ID, "NAME": name, "NAME_SHORT": short,
                       "LEVEL_NUMBER": num, "VERTICAL_ORDER": vo, "ELEVATION_RELATIVE": vo * 4.5, "HEIGHT_RELATIVE": 4.5}})
    for code, uname, use, x0, y0, x1, y1 in ROOMS[lid] + CORE:
        uid = f"{lid}.{code}"
        door_y = 26 if y1 <= 26 else (34 if y0 >= 34 else 30)
        unit_index[uid] = dict(level=lid, name=uname, use=use, box=(x0, y0, x1, y1), door=((x0 + x1) / 2, door_y))
        units["features"].append({"type": "Feature", "geometry": {"type": "Polygon", "coordinates": rect(x0, y0, x1, y1)},
            "properties": {"UNIT_ID": uid, "NAME": uname, "USE_TYPE": use, "LEVEL_ID": lid, "FACILITY_ID": FAC_ID,
                           "AREA_M2": (x1 - x0) * (y1 - y0), "DOOR_X": (x0 + x1) / 2, "DOOR_Y": door_y}})

# ---- assets -------------------------------------------------------------
TYPES = [  # code, label, ASPAK-style group, count, where in use, store units, calib interval (months)
    ("INF", "Infusion Pump", "Alat Kesehatan Elektromedik", 16, ["ICU", "HCU", "MEL", "ANG", "MAW", "ISO", "IGD", "OBS"], ["GAM", "RAL"], 12),
    ("SYR", "Syringe Pump", "Alat Kesehatan Elektromedik", 10, ["ICU", "HCU", "OK1", "OK2", "REC"], ["RAL", "ANS"], 12),
    ("VEN", "Ventilator", "Alat Kesehatan Elektromedik", 8, ["ICU", "HCU", "RES", "OK1", "OK2", "OK3"], ["RAL", "GA3"], 6),
    ("MON", "Patient Monitor", "Alat Kesehatan Elektromedik", 12, ["ICU", "HCU", "REC", "RES", "OBS", "ISO"], ["GAM", "GA3"], 12),
    ("DEF", "Defibrillator", "Alat Kesehatan Elektromedik", 6, ["IGD", "RES", "ICU", "NSW", "REC", "OK3"], ["GAM"], 6),
    ("USG", "Portable Ultrasound", "Alat Kesehatan Radiologi", 3, ["IGD", "OBS", "ICU", "POA"], ["RAD"], 12),
    ("XRY", "Mobile X-Ray", "Alat Kesehatan Radiologi", 2, ["ICU", "IGD", "RAD"], ["RAD"], 12),
    ("SUC", "Suction Pump", "Alat Kesehatan Non-Elektromedik", 6, ["OK1", "OK2", "OK3", "ICU", "RES"], ["ANS", "GA3"], 12),
    ("WCH", "Wheelchair", "Alat Kesehatan Non-Elektromedik", 10, ["LOB", "IGD", "POA", "POB", "MEL", "MAW"], ["LOB", "GAM"], 0),
    ("BRK", "Stretcher", "Alat Kesehatan Non-Elektromedik", 7, ["IGD", "OBS", "RES", "REC", "PRE"], ["GAM", "COR"], 0),
]
def unit_by_code(code):
    for uid, u in unit_index.items():
        if uid.endswith("." + code):
            return uid
    raise KeyError(code)

def pt_in(uid, margin=1.6):
    x0, y0, x1, y1 = unit_index[uid]["box"]
    return (random.uniform(x0 + margin, x1 - margin), random.uniform(y0 + margin, y1 - margin))

assets = {"type": "FeatureCollection", "features": []}
workorders = []
wo_n = 1
TECH = ["Teknisi Elektromedis 1", "Teknisi Elektromedis 2", "Vendor Kalibrasi", "Kepala IPSRS"]
for code, label, aspak, n, use_units, store_units, cal_m in TYPES:
    for i in range(1, n + 1):
        r = random.random()
        home = unit_by_code(random.choice(store_units))
        if r < 0.50:
            status, uid = "In Use", unit_by_code(random.choice(use_units))
        elif r < 0.80:
            status, uid = "Available", home
        elif r < 0.92:
            status, uid = "Maintenance", unit_by_code("IPS")
        else:
            status, uid = "Out of Service", unit_by_code("IPS") if random.random() < .5 else home
        # a few "missing" assets: available but parked somewhere unexpected
        misplaced = status == "Available" and random.random() < 0.18
        if misplaced:
            uid = unit_by_code(random.choice(["COR", "LOB", "REC", "NSW", "PRE", "ADM"]))
        x, y = pt_in(uid, 1.0 if uid.endswith("COR") else 1.6)
        if uid.endswith("COR"):
            y = random.uniform(27.2, 32.8)
        last_cal = NOW - dt.timedelta(days=random.randint(20, 420)) if cal_m else None
        next_cal = (last_cal + dt.timedelta(days=int(cal_m * 30.4))) if cal_m else None
        tag = f"BLE-{random.randint(0x1000, 0xFFFF):04X}"
        batt = random.choice([random.randint(55, 100)] * 8 + [random.randint(5, 19)])
        seen = NOW - dt.timedelta(minutes=random.choice([random.randint(0, 4)] * 9 + [random.randint(90, 2000)]))
        aid = f"KGH-{code}-{i:03d}"
        props = {"ASSET_ID": aid, "NAME": f"{label} #{i:02d}", "ASSET_TYPE": label, "ASPAK_GROUP": aspak,
                 "STATUS": status, "LEVEL_ID": unit_index[uid]["level"], "UNIT_ID": uid, "UNIT_NAME": unit_index[uid]["name"],
                 "HOME_UNIT_ID": home, "HOME_UNIT_NAME": unit_index[home]["name"], "TAG_ID": tag, "BATTERY_PCT": batt,
                 "LAST_SEEN": seen.isoformat(), "LAST_CALIBRATION": last_cal.date().isoformat() if last_cal else None,
                 "NEXT_CALIBRATION": next_cal.date().isoformat() if next_cal else None,
                 "SERIAL_NO": f"SN{random.randint(100000, 999999)}", "YEAR_ACQUIRED": random.randint(2015, 2025),
                 "X_LOCAL": round(x, 2), "Y_LOCAL": round(y, 2)}
        assets["features"].append({"type": "Feature", "geometry": {"type": "Point", "coordinates": ll(x, y)}, "properties": props})
        def add_wo(kind, prio, st, desc):
            global wo_n
            workorders.append({"WO_ID": f"WO-2612-{wo_n:04d}", "ASSET_ID": aid, "WO_TYPE": kind, "PRIORITY": prio, "STATUS": st,
                               "CREATED": (NOW - dt.timedelta(hours=random.randint(2, 200))).isoformat(),
                               "ASSIGNED_TO": random.choice(TECH), "DESCRIPTION": desc})
            wo_n += 1
        if status == "Maintenance":
            add_wo("Corrective", "High", "In Progress", f"{label} error alarm reported by ward; under repair at IPSRS")
        if status == "Out of Service":
            add_wo("Corrective", "Critical", "Open", f"{label} failed function test; awaiting spare part")
        if next_cal and next_cal < NOW + dt.timedelta(days=30):
            add_wo("Calibration", "Medium" if next_cal > NOW else "High", "Open",
                   f"Calibration {'overdue' if next_cal < NOW else 'due'} on {next_cal.date().isoformat()}")

graph = {k: {"level": v["level"], "door": v["door"], "box": v["box"]} for k, v in unit_index.items()}
meta = {"facility": FAC_ID, "facility_name": FAC_NAME, "origin": [LON0, LAT0], "rotation_deg": 12,
        "m_per_deg": [M_LON, M_LAT], "now": NOW.isoformat(), "corridor_y": 30, "lift_x": 60,
        "levels": [{"id": l[0], "name": l[1], "short": l[2], "order": l[4]} for l in LEVELS], "units": graph}

for name, obj in [("facilities", facilities), ("levels", levels), ("units", units), ("assets", assets)]:
    json.dump(obj, open(os.path.join(OUT, f"{name}.geojson"), "w"), ensure_ascii=False)
json.dump(workorders, open(os.path.join(OUT, "workorders.json"), "w"), ensure_ascii=False, indent=1)
json.dump(meta, open(os.path.join(OUT, "meta.json"), "w"), ensure_ascii=False)

from collections import Counter
print(len(assets["features"]), "assets", Counter(f["properties"]["STATUS"] for f in assets["features"]))
print(len(units["features"]), "units;", len(workorders), "work orders")
print("overdue cal:", sum(1 for f in assets["features"] if f["properties"]["NEXT_CALIBRATION"] and f["properties"]["NEXT_CALIBRATION"] < "2026-12-20"))
