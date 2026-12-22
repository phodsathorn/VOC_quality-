"""Builds the voxel model of the sensor chamber for each layout (mm, housing axes: front is -y, up is +z)."""
import json, os, sys
import numpy as np

DX = 2.0
X0, X1 = -92.0, 92.0
Y0, Y1 = -50.0, 64.0
Z0, Z1 = -4.0, 70.0
xs = np.arange(X0 + DX / 2, X1, DX)
ys = np.arange(Y0 + DX / 2, Y1, DX)
zs = np.arange(Z0 + DX / 2, Z1, DX)
NX, NY, NZ = len(xs), len(ys), len(zs)
Z, Y, X = np.meshgrid(zs, ys, xs, indexing="ij")  # arrays indexed [k, j, i]

FLUID, SOLID, OPEN, FAN = 0, 1, 2, 3


def box(x0, x1, y0, y1, z0, z1):
    return (X >= x0) & (X <= x1) & (Y >= y0) & (Y <= y1) & (Z >= z0) & (Z <= z1)


def slot_xz(xa, xb, zc, width):
    # rounded slot in the x-z plane (for front-wall openings)
    xc = np.clip(X, xa, xb)
    return (X - xc) ** 2 + (Z - zc) ** 2 <= (width / 2) ** 2


def disc_xz(xc, zc, d):
    return (X - xc) ** 2 + (Z - zc) ** 2 <= (d / 2) ** 2


def build(L):
    m = np.zeros((NZ, NY, NX), np.uint8)
    m[Z < -2.0] = SOLID  # table
    outer = box(-90, 90, -31, 33.4, 0, 172)
    inner = (np.abs(X) < 87.6) & (Y > -28.6) & (Y < 31) & (Z > 2.4) & (Z < 60)
    m[outer & ~inner] = SOLID
    m[box(-78, -62, -20, 20, -2, 0) | box(62, 78, -20, 20, -2, 0)] = SOLID  # feet
    # front openings
    front = (Y >= -31) & (Y <= -28.6)
    for (xa, xb, zc, wd) in L["slots"]:
        m[front & slot_xz(xa, xb, zc, wd)] = FLUID
    for (hx, hz) in L.get("holes", []):
        m[front & disc_xz(hx, hz, 4.0)] = FLUID
    # fans: back-cover openings, frame, hub, force region
    cover = (Y >= 31) & (Y <= 33.4)
    for (fx, fz) in L["fans"]:
        ring = disc_xz(fx, fz, 37) & ~disc_xz(fx, fz, 12)
        spokes = np.zeros_like(ring)
        for a in (90, 210, 330):
            t = np.radians(a)
            # distance from the line through the hub at angle a
            dist = np.abs(-(X - fx) * np.sin(t) + (Z - fz) * np.cos(t))
            along = (X - fx) * np.cos(t) + (Z - fz) * np.sin(t)
            spokes |= (dist <= 1.1) & (along > 0)
        if L.get("rings"):
            r = np.sqrt((X - fx) ** 2 + (Z - fz) ** 2)
            op = (r <= 4.5) | ((r >= 6.5) & (r <= 11.5)) | ((r >= 13.5) & (r <= 18.5))
            op &= ~((np.abs(X - fx) <= 0.8) | (np.abs(Z - fz) <= 0.8))
            m[cover & op] = FLUID
        else:
            m[cover & ring & ~spokes] = FLUID
        fr = (Y >= 21) & (Y < 31)
        sq = (np.abs(X - fx) <= 20) & (np.abs(Z - fz) <= 20)
        m[fr & sq & ~disc_xz(fx, fz, 37)] = SOLID
        m[fr & disc_xz(fx, fz, 16)] = SOLID
        m[(Y >= 22) & (Y <= 30) & disc_xz(fx, fz, 37) & ~disc_xz(fx, fz, 16)] = FAN
    # cover bosses (posts run front to back)
    for sx in (-1, 1):
        m[((X - sx * 84.6) ** 2 + (Z - 18) ** 2 <= 16) & (Y >= -28.6) & (Y <= 31)] = SOLID
    for b in L["solids"]:
        m[box(*b)] = SOLID
    for b in L.get("fluids", []):
        m[box(*b)] = FLUID
    # open boundary on the domain faces (not the table)
    for sl in [(slice(None), slice(None), 0), (slice(None), slice(None), -1),
               (slice(None), 0, slice(None)), (slice(None), -1, slice(None)), (-1, slice(None), slice(None))]:
        sub = m[sl]
        sub[sub == FLUID] = OPEN
        m[sl] = sub
    return m


def idx(x, y, z):
    return int(np.argmin(np.abs(xs - x))), int(np.argmin(np.abs(ys - y))), int(np.argmin(np.abs(zs - z)))


# ---------------------------------------------------------------- layouts
GRILLE_A = [(-52, 52, zc, 3.2) for zc in range(14, 45, 5)]
LAYOUTS = {
    "A_current": dict(
        title="A: current v1 layout",
        slots=GRILLE_A,
        fans=[(-35, 30), (35, 30)],
        solids=[(-60.5, -19.5, -22.5, 18.5, 2.4, 14.4),          # SPS30 lying flat, openings face front
                (4.5, 59.5, -27, 3, 2.4, 4.0)] +                  # sensor carrier
               [(x - 5.5, x + 5.5, y - 5.5, y + 5.5, 4.0, 7.8) for x in (12.5, 25.5, 38.5, 51.5) for y in (-18.5, -5.5)],
        probes={"SPS30 inlet": (-50, -24, 8.4), "SPS30 outlet": (-30, -24, 8.4),
                "SGP41": (12.5, -18.5, 9.4), "SHT41": (25.5, -18.5, 9.4),
                "BME690": (38.5, -18.5, 9.4), "SCD41": (51.5, -5.5, 9.4)},
        zslice=9.4, xslice=25.5,
    ),
}
# B: datasheet-driven front sensor bay
FRONT_B = ([(-34, 24, zc, 4.0) for zc in range(8, 44, 5)] +       # gas-sensor grille
           [(31, 53, zc, 3.2) for zc in (10, 15, 20, 25)])          # SCD41 pocket opening
SOLIDS_B = [
    (-82, -41, -28.6, 12.4, 2.4, 14.6),          # SPS30 sealed to the front wall, own openings to outside
    (-24, 14, -22.0, -20.4, 3.0, 40.0),          # vertical sensor card (narrow, so air passes round it)
    (-21, -9, -23.6, -22.0, 24, 36),             # SGP41 module
    (-1, 11, -23.6, -22.0, 4, 16),               # SHT41 module (lower, 2 cm from SGP41)
    (-1, 11, -23.6, -22.0, 24, 36),              # BME690 module
    # SCD41 pocket walls: sides, back, top
    (27.4, 29.0, -28.6, -12.0, 2.4, 30.0), (54.4, 56.0, -28.6, -12.0, 2.4, 30.0),
    (27.4, 56.0, -13.6, -12.0, 2.4, 30.0), (27.4, 56.0, -28.6, -12.0, 28.4, 30.0),
    (36, 48, -19.6, -13.6, 8, 20),               # SCD41 module on the pocket back wall
]
PROBES_B = {"SGP41": (-15, -24.4, 30), "SHT41": (5, -24.4, 10), "BME690": (5, -24.4, 30),
            "SCD41": (42, -21.0, 14)}
LAYOUTS["B_datasheet"] = dict(title="B: datasheet front bay, fans low", slots=FRONT_B,
                               fans=[(-35, 30), (35, 30)], solids=SOLIDS_B, probes=PROBES_B,
                               zslice=30, xslice=-15)
FRONT_C = ([(-34, 24, zc, 4.0) for zc in range(6, 42, 5)] + [(31, 53, zc, 3.2) for zc in (10, 15, 20, 25)])
LAYOUTS["C_low_in_high_out"] = dict(title="C: front bay, inlet low, fans high", slots=FRONT_C,
                                     fans=[(-40, 38), (40, 38)], solids=SOLIDS_B, probes=PROBES_B,
                                     zslice=30, xslice=-15)

# D: minimal design (housing.part): 7 full-width 4 mm slots at z 10..43, through only in the sensor zones; ring-slot fan grilles
ROWS_D = [10 + i * 5.5 for i in range(7)]
SLOTS_D = [(-37, 24, z, 4.0) for z in ROWS_D] + [(31, 53, z, 4.0) for z in ROWS_D if 13 < z < 24]
SOLIDS_D = [b for b in SOLIDS_B if b[:2] != (-82, -41)] + [
    (-82, -41, -28.6, 12.4, 2.4, 17.6),          # SPS30 on its 3 mm platform, sealed to its own openings
    (-28, -23.5, -28.6, -18.6, 2.4, 8.0), (12.5, 17, -28.6, -18.6, 2.4, 8.0),   # low card rails
    (26.6, 29.0, -28.6, -11.2, 2.4, 32.4), (54.4, 56.8, -28.6, -11.2, 2.4, 32.4), (26.6, 56.8, -13.6, -11.2, 2.4, 32.4), (26.6, 56.8, -28.6, -11.2, 30.4, 32.4)]   # taller SCD41 pocket, walls 2.4 so the 2 mm grid cannot leak
LAYOUTS["D_minimal"] = dict(title="D: minimal design, slot band + ring fan grilles", slots=SLOTS_D, rings=True,
                            fans=[(-40, 38), (40, 38)], solids=SOLIDS_D, probes=dict(PROBES_B),
                            zslice=30, xslice=-15)

if __name__ == "__main__":
    import math
    dt = 0.08 * DX * 1e-3 / 0.572           # s per step, so lattice 0.08 at the fan = 0.572 m/s (1.0 L/s total)
    names = sys.argv[1:] or list(LAYOUTS)
    for name in names:
        L = LAYOUTS[name]
        m = build(L)
        d = os.path.join("runs", name); os.makedirs(d, exist_ok=True)
        m.tofile(os.path.join(d, "mask.bin"))
        nDev, nExp, nPur, every = round(1.0 / dt), round(2.0 / dt), round(2.0 / dt), round(0.01 / dt)
        pnames = list(L["probes"])
        with open(os.path.join(d, "run.txt"), "w") as f:
            f.write(f"{NX} {NY} {NZ}\n0.512 0.16 0.08 0.01\n{nDev} {nExp} {nPur} {every}\n")
            f.write(f"{idx(0,0,L['zslice'])[2]} {idx(L['xslice'],0,0)[0]} {len(pnames)}\n")
            for p in pnames:
                i, j, k = idx(*L["probes"][p])
                assert m[k, j, i] != SOLID, (name, p)
                f.write(f"{i} {j} {k}\n")
        meta = dict(name=name, title=L["title"], dx=DX, dt=dt, NX=NX, NY=NY, NZ=NZ, x0=X0, y0=Y0, z0=Z0,
                    nDev=nDev, nExp=nExp, nPur=nPur, every=every, probes=pnames,
                    probe_xyz=L["probes"], zslice=L["zslice"], xslice=L["xslice"], fans=L["fans"],
                    fan_cells=int((m == FAN).sum()), u_scale=0.572 / 0.08)
        json.dump(meta, open(os.path.join(d, "meta.json"), "w"), indent=1)
        print(name, NX, NY, NZ, "cells", m.size, "fan cells", meta["fan_cells"], "steps", nDev + nExp + nPur)
