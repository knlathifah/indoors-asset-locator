# Indoor Asset Locator: an ArcGIS Indoors use case for Indonesia

**Live demo:** https://knlathifah.github.io/indoors-asset-locator/

A *Locate and monitor assets* scenario, modelled on [ArcGIS Indoors](https://www.esri.com/en-us/arcgis/products/arcgis-indoors/overview#locate-and-monitor-assets), set in a **fictional** three-storey hospital in Jakarta (Kenanga General Hospital).

![Indoor Asset Locator](docs/screenshot.jpg)

## The problem

Indonesian hospitals keep a register of medical equipment (the Ministry of Health's ASPAK inventory groups it as *alat kesehatan elektromedik*, *radiologi*, *non-elektromedik*, and so on). The register says what the hospital owns. It does not say where an item is right now. Nurses lose time looking for a free infusion pump, and the biomedical team (IPSRS) has trouble finding devices that are due for calibration.

## What the demo does

| Need | How the app handles it |
|---|---|
| "Where is the nearest free infusion pump?" | **Find nearest available**: pick where you are and an equipment type. The app ranks available, calibrated units by walking distance through corridors and the lift, then draws the route floor by floor. |
| Find any asset | Search by asset ID, name, BLE tag, serial number or room. Filter by status and type. Use the floor switcher (L1–L3). |
| Monitor condition | Live positions from a simulated BLE/RTLS feed. The **Alerts** list covers out-of-service units, overdue calibration, low tag battery, no signal for more than 60 minutes, and available units left outside their home zone. The floor buttons show how many serious alerts each floor has. |
| Act on it | Each asset shows its work orders (corrective, calibration). You can open a new work order, which lasts for this browser session only. |

## Data model

The layers follow the ArcGIS Indoors information model, so the same data can be loaded into Indoors with ArcGIS Pro.

| Layer | Key fields |
|---|---|
| `facilities.geojson` | `FACILITY_ID`, `NAME`, `SITE_ID` |
| `levels.geojson` | `LEVEL_ID`, `FACILITY_ID`, `LEVEL_NUMBER`, `VERTICAL_ORDER`, `NAME_SHORT` |
| `units.geojson` | `UNIT_ID`, `LEVEL_ID`, `NAME`, `USE_TYPE` (41 rooms, corridors, lift, stairs) |
| `assets.geojson` | `ASSET_ID`, `ASSET_TYPE`, `ASPAK_GROUP`, `STATUS`, `LEVEL_ID`, `UNIT_ID`, `HOME_UNIT_ID`, `TAG_ID`, `BATTERY_PCT`, `LAST_SEEN`, `NEXT_CALIBRATION` (80 assets) |
| `workorders.json` | `WO_ID`, `ASSET_ID`, `WO_TYPE`, `PRIORITY`, `STATUS` (31 work orders) |

`tools/gen_data.py` regenerates every file from a fixed random seed.

## ArcGIS Online

The same layers are published as hosted feature layers, together with a web map that is configured as floor-aware (`floorInfo` = `LEVEL_ID`). They sit in the *Indoors Asset Locator (KGH demo)* folder of the author's ArcGIS Online organization.

## Stack

- ArcGIS Maps SDK for JavaScript 4.34, in plain HTML, CSS and JS with no build step
- Client-side feature layers built from GeoJSON, and a corridor-graph router in about 40 lines
- Hosted on GitHub Pages

## Next steps toward a production setup

- Replace the simulated feed with real indoor positioning (ArcGIS IPS or a BLE/RTLS vendor), using ArcGIS Velocity or a stream layer
- Link `ASSET_ID` to the hospital's asset or CMMS system and to its ASPAK export
- Add 360° photos per room for inspections, and an Indoors routable network instead of the simple corridor graph

---
*All names, equipment and the building are invented. The Jakarta location is only for illustration.*
