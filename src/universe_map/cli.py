#!/usr/bin/env python3
"""CLI & Loopback Observatory Server for Nuclide Research Multi-Scale Universe Map."""

from __future__ import annotations

import argparse
import functools
import http.server
import json
import math
import sqlite3
import sys
import urllib.parse
from pathlib import Path
from typing import Any, Dict, List

ROOT = Path(__file__).resolve().parents[2]
DB_PATH = ROOT / "data" / "processed" / "universe.sqlite"
SUMMARY_PATH = ROOT / "data" / "processed" / "data_lake_summary.json"
WEB_DIR = ROOT / "web"

from universe_map import CONSTITUTIONAL_INVARIANTS
from universe_map.cosmology import (
    angular_diameter_distance_mpc,
    comoving_distance_mpc,
    lookback_time_gyr,
    luminosity_distance_mpc,
)


def _open_db() -> sqlite3.Connection:
    if not DB_PATH.exists():
        raise FileNotFoundError(f"Space Data Lake not found at {DB_PATH}. Run build_data_lake.py first.")
    conn = sqlite3.connect(f"file:{DB_PATH}?mode=ro", uri=True)
    conn.row_factory = sqlite3.Row
    return conn


def query_search(q: str, limit: int = 25, scale_id: int | None = None) -> List[Dict[str, Any]]:
    q_clean = " ".join(tok.strip() for tok in q.replace('"', " ").split() if tok.strip())
    if not q_clean:
        return []
    conn = _open_db()
    try:
        fts_expr = " AND ".join(f'"{tok}"*' for tok in q_clean.split()[:6])
        sql = """
            SELECT c.uid, c.scale_id, c.scale_name, c.catalog, c.name, c.alt_name, c.obj_type, c.subtype,
                   c.ra_deg, c.dec_deg, c.gal_l_deg, c.gal_b_deg, c.dist_pc, c.redshift,
                   c.ux_log, c.uy_log, c.uz_log, c.mag, c.color_hex, c.uncertainty_tier, c.zone_of_avoidance, c.meta_json
            FROM cosmic_fts f
            JOIN cosmic_objects c ON c.uid = f.uid
            WHERE cosmic_fts MATCH ?
        """
        params: List[Any] = [fts_expr]
        if scale_id is not None:
            sql += " AND c.scale_id = ?"
            params.append(scale_id)
        sql += " ORDER BY CASE WHEN LOWER(c.name) = LOWER(?) THEN 0 ELSE 1 END, COALESCE(c.mag, 99.0) ASC LIMIT ?"
        params.extend([q_clean, limit])
        rows = conn.execute(sql, params).fetchall()
        out = []
        for r in rows:
            d = dict(r)
            d["meta"] = json.loads(d.pop("meta_json") or "{}")
            out.append(d)
        return out
    finally:
        conn.close()


def query_cone(ra_deg: float, dec_deg: float, radius_deg: float, scale_id: int | None = None, limit: int = 50) -> List[Dict[str, Any]]:
    conn = _open_db()
    try:
        cos_dec = max(0.05, math.cos(math.radians(dec_deg)))
        dra = min(180.0, radius_deg / cos_dec)
        ra_lo = (ra_deg - dra) % 360.0
        ra_hi = (ra_deg + dra) % 360.0
        dec_lo = max(-90.0, dec_deg - radius_deg)
        dec_hi = min(90.0, dec_deg + radius_deg)
        if ra_lo <= ra_hi:
            ra_clause = "ra_deg BETWEEN ? AND ?"
            params: List[Any] = [ra_lo, ra_hi, dec_lo, dec_hi]
        else:
            ra_clause = "(ra_deg >= ? OR ra_deg <= ?)"
            params = [ra_lo, ra_hi, dec_lo, dec_hi]
        sql = f"""
            SELECT uid, scale_id, scale_name, catalog, name, obj_type, subtype,
                   ra_deg, dec_deg, gal_l_deg, gal_b_deg, dist_pc, redshift, mag, uncertainty_tier
            FROM cosmic_objects
            WHERE {ra_clause} AND dec_deg BETWEEN ? AND ?
        """
        if scale_id is not None:
            sql += " AND scale_id = ?"
            params.append(scale_id)
        sql += " LIMIT 5000"
        cands = conn.execute(sql, params).fetchall()

        ra0, dec0 = math.radians(ra_deg), math.radians(dec_deg)
        rad_lim = math.radians(radius_deg)
        hits = []
        for r in cands:
            ra1, dec1 = math.radians(r["ra_deg"]), math.radians(r["dec_deg"])
            # Exact Haversine angular separation
            ddec = dec1 - dec0
            dra_r = ra1 - ra0
            a = math.sin(ddec / 2) ** 2 + math.cos(dec0) * math.cos(dec1) * math.sin(dra_r / 2) ** 2
            sep = 2.0 * math.asin(min(1.0, math.sqrt(a)))
            if sep <= rad_lim:
                d = dict(r)
                d["sep_deg"] = round(math.degrees(sep), 5)
                hits.append(d)
        hits.sort(key=lambda x: x["sep_deg"])
        return hits[:limit]
    finally:
        conn.close()


def query_shell(min_pc: float, max_pc: float, scale_id: int | None = None, limit: int = 50) -> List[Dict[str, Any]]:
    conn = _open_db()
    try:
        sql = """
            SELECT uid, scale_id, scale_name, catalog, name, obj_type, subtype,
                   ra_deg, dec_deg, dist_pc, redshift, mag, uncertainty_tier
            FROM cosmic_objects
            WHERE dist_pc BETWEEN ? AND ?
        """
        params: List[Any] = [min_pc, max_pc]
        if scale_id is not None:
            sql += " AND scale_id = ?"
            params.append(scale_id)
        sql += " ORDER BY dist_pc ASC LIMIT ?"
        params.append(limit)
        return [dict(r) for r in conn.execute(sql, params).fetchall()]
    finally:
        conn.close()


def make_handler(directory: Path):
    class ObservatoryHandler(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=str(directory), **kwargs)

        def end_headers(self) -> None:
            self.send_header(
                "Content-Security-Policy",
                "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob: https://i.ytimg.com; frame-src https://www.youtube-nocookie.com https://www.youtube.com; connect-src 'self'; object-src 'none'; base-uri 'none'",
            )
            self.send_header("X-Content-Type-Options", "nosniff")
            super().end_headers()

        def do_GET(self) -> None:
            parsed = urllib.parse.urlparse(self.path)
            if parsed.path == "/api/search":
                qs = urllib.parse.parse_qs(parsed.query)
                q = qs.get("q", [""])[0]
                limit = min(50, max(1, int(qs.get("limit", ["20"])[0])))
                sid_s = qs.get("scale", [""])[0]
                sid = int(sid_s) if sid_s.isdigit() else None
                res = query_search(q, limit=limit, scale_id=sid)
                self._send_json({"ok": True, "query": q, "count": len(res), "results": res, "constitutional": CONSTITUTIONAL_INVARIANTS})
                return
            if parsed.path == "/api/cone":
                qs = urllib.parse.parse_qs(parsed.query)
                ra = float(qs.get("ra", ["0"])[0])
                dec = float(qs.get("dec", ["0"])[0])
                rad = min(30.0, max(0.01, float(qs.get("radius", ["1.0"])[0])))
                sid_s = qs.get("scale", [""])[0]
                sid = int(sid_s) if sid_s.isdigit() else None
                res = query_cone(ra, dec, rad, scale_id=sid)
                self._send_json({"ok": True, "count": len(res), "results": res, "constitutional": CONSTITUTIONAL_INVARIANTS})
                return
            if parsed.path == "/api/stats":
                data = json.loads(SUMMARY_PATH.read_text(encoding="utf-8"))
                self._send_json(data)
                return
            super().do_GET()

        def _send_json(self, payload: Dict[str, Any]) -> None:
            body = json.dumps(payload).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, fmt: str, *args: Any) -> None:
            pass

    return ObservatoryHandler


def main(argv: List[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="universe-map", description="Nuclide Research Multi-Scale Universe Map CLI")
    sub = ap.add_subparsers(dest="cmd", required=True)

    p_stats = sub.add_parser("stats", help="Show 8-scale Space Data Lake counts and completeness diagnostics")
    p_stats.add_argument("--json", action="store_true")

    p_search = sub.add_parser("search", help="Full-text search across all cataloged cosmic objects")
    p_search.add_argument("query")
    p_search.add_argument("--scale", type=int, default=None)
    p_search.add_argument("--limit", type=int, default=15)
    p_search.add_argument("--json", action="store_true")

    p_cone = sub.add_parser("cone", help="Angular cone search in ICRS J2000")
    p_cone.add_argument("--ra", type=float, required=True)
    p_cone.add_argument("--dec", type=float, required=True)
    p_cone.add_argument("--radius", type=float, default=1.0)
    p_cone.add_argument("--scale", type=int, default=None)
    p_cone.add_argument("--limit", type=int, default=20)
    p_cone.add_argument("--json", action="store_true")

    p_shell = sub.add_parser("shell", help="Radial distance shell query in parsecs")
    p_shell.add_argument("--min-pc", type=float, required=True)
    p_shell.add_argument("--max-pc", type=float, required=True)
    p_shell.add_argument("--scale", type=int, default=None)
    p_shell.add_argument("--limit", type=int, default=20)
    p_shell.add_argument("--json", action="store_true")

    p_cosmo = sub.add_parser("cosmology", help="Planck 2018 flat LambdaCDM distance & lookback calculator")
    p_cosmo.add_argument("--z", type=float, required=True)
    p_cosmo.add_argument("--json", action="store_true")

    p_serve = sub.add_parser("serve", help="Run loopback 3D Universe Observatory server (127.0.0.1)")
    p_serve.add_argument("--port", type=int, default=8790)

    args = ap.parse_args(argv)

    if args.cmd == "stats":
        data = json.loads(SUMMARY_PATH.read_text(encoding="utf-8"))
        if args.json:
            print(json.dumps(data, indent=2))
        else:
            print(f"Nuclide Research ||| Universe Data Lake ({data['total_lake_objects']:,} objects | {data['webgl_point_count']:,} WebGL pts)")
            for s in data["scales"]:
                print(
                    f"  Scale {s['scale_id']} | {s['scale_name']:26s} | {s['total_objects']:8,d} objs | "
                    f"ZoA(|b|<10): {s['zoe_fraction']*100:5.1f}% | A_tau={s['kloster_a_tau']:.0f} Phi_4={s['kloster_phi_4']:.3f}"
                )
        return 0

    if args.cmd == "search":
        res = query_search(args.query, limit=args.limit, scale_id=args.scale)
        if args.json:
            print(json.dumps(res, indent=2))
        else:
            for r in res:
                z_s = f" z={r['redshift']:.4f}" if r["redshift"] else ""
                print(f"  [S{r['scale_id']}] {r['name']:30s} | {r['catalog']:16s} | d={r['dist_pc']:.3g} pc{z_s} | {r['uncertainty_tier']}")
        return 0

    if args.cmd == "cone":
        res = query_cone(args.ra, args.dec, args.radius, scale_id=args.scale, limit=args.limit)
        if args.json:
            print(json.dumps(res, indent=2))
        else:
            for r in res:
                print(f"  [S{r['scale_id']}] {r['sep_deg']:7.4f} deg | {r['name']:28s} | {r['catalog']:14s} | d={r['dist_pc']:.3g} pc")
        return 0

    if args.cmd == "shell":
        res = query_shell(args.min_pc, args.max_pc, scale_id=args.scale, limit=args.limit)
        if args.json:
            print(json.dumps(res, indent=2))
        else:
            for r in res:
                print(f"  [S{r['scale_id']}] d={r['dist_pc']:12.4g} pc | {r['name']:28s} | {r['catalog']:14s} | {r['obj_type']}")
        return 0

    if args.cmd == "cosmology":
        dc = comoving_distance_mpc(args.z)
        dl = luminosity_distance_mpc(args.z)
        da = angular_diameter_distance_mpc(args.z)
        tl = lookback_time_gyr(args.z)
        out = {
            "z": args.z,
            "D_C_Mpc": round(dc, 4),
            "D_C_Gly": round(dc * 0.0032615638, 4),
            "D_L_Mpc": round(dl, 4),
            "D_A_Mpc": round(da, 4),
            "lookback_Gyr": round(tl, 5),
            "constitutional": CONSTITUTIONAL_INVARIANTS,
        }
        if args.json:
            print(json.dumps(out, indent=2))
        else:
            print(f"Planck 2018 LambdaCDM @ z={args.z}: D_C={dc:.2f} Mpc ({out['D_C_Gly']:.3f} Gly), D_L={dl:.2f} Mpc, D_A={da:.2f} Mpc, t_L={tl:.4f} Gyr")
        return 0

    if args.cmd == "serve":
        handler = make_handler(WEB_DIR)
        srv = http.server.ThreadingHTTPServer(("127.0.0.1", args.port), handler)
        print(f"Nuclide Research ||| Universe Observatory serving at http://127.0.0.1:{args.port}/", flush=True)
        try:
            srv.serve_forever()
        except KeyboardInterrupt:
            pass
        return 0

    return 1


if __name__ == "__main__":
    raise SystemExit(main())
