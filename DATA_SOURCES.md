# ARGOS Data Sources & Provenance (`v1.0-mvp`)

All polar datasets ingested or referenced by ARGOS are documented below with their coordinate systems, update cadences, licenses, and automated staleness fallback policies.

| Dataset / Feed | Provider | Product / Identifier | Spatial Resolution / CRS | Update Cadence | License / Attribution | Staleness Threshold & Fallback |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Sentinel-1 IW GRD SAR** | Copernicus Data Space Ecosystem (ESA) | `IW_GRDH_1S` (Dual-Pol HH+HV) | `10–40 m` pixel spacing, projected to `EPSG:3031` / `EPSG:3413` | `12–36 h` polar revisit | Copernicus Open Data (Free, Full & Open) | `> 36 h`: fallback to cached scene archive + `1.35×` drift-cone uncertainty multiplier |
| **Sea-Ice Concentration (CDR)** | NSIDC / NOAA | `G02202` v4 Daily Polar Stereographic | `25 km` grid (`EPSG:3031` Antarctic / `EPSG:3413` Arctic) | Daily (`24 h`) | Public Domain (NOAA/NSIDC) | `> 48 h`: persist last valid PolarUNet v2.1 forecast + widen uncertainty band `1.35×` |
| **10 m Wind & Surface Met** | ECMWF / C3S | ERA5 Reanalysis / Operational `u10`, `v10` | `0.25°` (~28 km) global regular grid | Hourly / `6 h` ingest | Copernicus C3S License | `> 24 h`: switch to climatological zonal katabatic profile + widen leeway cone |
| **Ocean Surface Currents** | Copernicus Marine Service (CMEMS) | `GLOBAL_ANALYSISFORECAST_PHY_001_024` (`uo`, `vo`) | `1/12°` (~8 km) | Daily (`24 h`) | Copernicus Marine License | `> 48 h`: decay geostrophic drift velocity by 25% and flag degraded feed |
| **Tabular Iceberg Catalog** | US National Ice Center (USNIC) / BYU | Weekly Antarctic Iceberg Position & Polygon Tables | Vector points & polygons (`WGS84`) | Weekly (`7 d`) | Public Domain (USNIC) | `> 10 d`: retain last verified polygons with stale age badge in Provenance drawer |
| **Polar Bathymetry & Coastline** | GEBCO / SCAR ADD | GEBCO 2024 Grid + SCAR Antarctic Digital Database | `15 arc-sec` (~450 m) | Annual / Static | GEBCO Open Attribution / CC-BY 4.0 | Static bundled land/ice-shelf mask (`422 DESTINATION_BLOCKED` guard) |

## Drift & Staleness Policy
- **Primary Drift Model**: `v_berg = v_current + 0.02 * v_wind_10m` (2% wind leeway rotated `20°` left in the Southern Hemisphere / `20°` right in the Northern Hemisphere) integrated over `24 h`, `48 h`, and `72 h` horizons.
- **Automated Staleness Degradation**: When any live feed exceeds its freshness threshold (or when `/api/v1/status?simulateStale=1` is triggered during operational drills), ARGOS sets `staleFallbackActive: true`, applies `uncertaintyMultiplier: 1.35` to routing risk envelopes and drift cones, and surfaces an alert banner in the Console Provenance drawer.

## References & DOIs
- Meier, W. N., et al. (2021). *NOAA/NSIDC Climate Data Record of Passive Microwave Sea Ice Concentration, Version 4* (`G02202`). DOI: `10.7265/efmz-2t65`.
- Hersbach, H., et al. (2020). *The ERA5 global reanalysis*. QJRMS. DOI: `10.1002/qj.3803`.
- Lindqvist, G. (1989). *A straightforward method for calculation of ice resistance of ships*. POAC '89, Luleå, Sweden.
- IMO (2017). *International Code for Ships Operating in Polar Waters (Polar Code)*, MSC.385(94).
