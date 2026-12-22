"""Renders the recorded simulation of one layout to an MP4 and writes its metrics."""
import json, os, subprocess, sys
import numpy as np, cv2, cairocffi as cairo
sys.path.insert(0, os.path.dirname(__file__))
import geom

name = sys.argv[1]
d = os.path.join("runs", name)
M = json.load(open(os.path.join(d, "meta.json")))
NX, NY, NZ, dt = M["NX"], M["NY"], M["NZ"], M["dt"]
P = M["probes"]; nP = len(P)
us = M["u_scale"]                       # m/s per lattice unit
mask = np.fromfile(os.path.join(d, "mask.bin"), np.uint8).reshape(NZ, NY, NX)
pr = np.fromfile(os.path.join(d, "probes.bin"), np.float32).reshape(-1, nP, 5)
nExp, nPur, every = M["nExp"], M["nPur"], M["every"]
T = pr.shape[0]
t = np.arange(T) * dt
fsz = NX * NY * 3 + NY * NZ * 3
sl = np.fromfile(os.path.join(d, "slices.bin"), np.float32)
nF = sl.size // fsz
sl = sl[: nF * fsz].reshape(nF, fsz)
kz = int(np.argmin(np.abs(geom.zs - M["zslice"]))); ix = int(np.argmin(np.abs(geom.xs - M["xslice"])))
mz = mask[kz]            # [j,i]
mx = mask[:, :, ix]      # [k,j]

# ------------------------------------------------ metrics
tE = nExp * dt
met = {"title": M["title"], "flow_L_per_s": 1.0, "sensors": {}}
for p, nm in enumerate(P):
    c = pr[:, p, 0]; sp = np.sqrt(pr[:, p, 1] ** 2 + pr[:, p, 2] ** 2 + pr[:, p, 3] ** 2) * us
    exp_c, pur_c = c[:nExp], c[nExp:]
    def first(cond):
        w = np.nonzero(cond)[0]; return float(w[0] * dt) if len(w) else None
    met["sensors"][nm] = dict(
        t63_s=first(exp_c >= 0.63), t90_s=first(exp_c >= 0.90),
        purge_t90_s=first(pur_c <= 0.10), speed_mean_m_s=float(sp.mean()), speed_max_m_s=float(sp.max()),
        speed_std_m_s=float(sp.std()))
if "SPS30 inlet" in P:
    a, b = P.index("SPS30 inlet"), P.index("SPS30 outlet")
    dp = (pr[:, a, 4] - pr[:, b, 4]) / 3 * 1.2 * us ** 2
    met["sps30_dp_Pa_mean"] = float(dp.mean()); met["sps30_dp_Pa_maxabs"] = float(np.abs(dp).max())
json.dump(met, open(os.path.join(d, "metrics.json"), "w"), indent=1)
print(json.dumps(met, indent=1))

# ------------------------------------------------ video
W, H = 1280, 720
cols = [(0.95, 0.35, 0.3), (0.3, 0.75, 1.0), (1.0, 0.8, 0.2), (0.5, 0.95, 0.45), (0.85, 0.5, 1.0), (1.0, 0.55, 0.85)]
S1 = 6.0                    # px per cell, top view
S2 = 7.6                    # px per cell, side view
ox1, oy1 = 30, 80
ox2, oy2 = 640 + 70, 80
gx, gy, gw, gh = 60, 470, 1160, 210


def heat(c, solid, scale, flipv):
    img = np.clip(c, 0, 1)
    rgb = cv2.applyColorMap((img * 255).astype(np.uint8), cv2.COLORMAP_VIRIDIS)
    rgb[solid] = (70, 70, 74)
    if flipv: rgb = rgb[::-1]
    h, w = rgb.shape[:2]
    rgb = cv2.resize(rgb, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_NEAREST)
    bgra = cv2.cvtColor(rgb, cv2.COLOR_BGR2BGRA)
    return bgra


def blit(ctx, bgra, x, y):
    h, w = bgra.shape[:2]
    buf = np.ascontiguousarray(bgra)
    surf = cairo.ImageSurface.create_for_data(bytearray(buf.tobytes()), cairo.FORMAT_RGB24, w, h, w * 4)
    ctx.set_source_surface(surf, x, y); ctx.paint()


def text(ctx, s, x, y, size=16, col=(1, 1, 1), bold=False):
    ctx.select_font_face("Loma", cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD if bold else cairo.FONT_WEIGHT_NORMAL)
    ctx.set_font_size(size); ctx.set_source_rgb(*col); ctx.move_to(x, y); ctx.show_text(s)


fdir = os.path.join(d, "frames"); os.makedirs(fdir, exist_ok=True)
step_per_frame = every
for fi in range(nF):
    v = sl[fi]
    a = v[: NX * NY * 3].reshape(NY, NX, 3)
    b = v[NX * NY * 3:].reshape(NZ, NY, 3)
    surf = cairo.ImageSurface(cairo.FORMAT_RGB24, W, H); ctx = cairo.Context(surf)
    ctx.set_source_rgb(0.08, 0.09, 0.11); ctx.paint()
    tt = fi * step_per_frame * dt
    phase = "ปล่อย VOC เข้าห้อง (ambient = 1)" if fi * step_per_frame < nExp else "ไล่อากาศ (ambient = 0)"
    text(ctx, M["title"], 30, 34, 22, bold=True)
    text(ctx, f"t = {tt:4.2f} s   {phase}   พัดลมรวม 1.0 L/s", 30, 60, 16, (0.85, 0.85, 0.9))
    # top view: x right, y up = toward back (front at bottom)
    blit(ctx, heat(a[:, :, 0], mz == 1, S1, True), ox1, oy1)
    text(ctx, f"มองจากบน  z = {M['zslice']:.0f} mm   (ด้านหน้า = ล่าง)", ox1, oy1 + NY * S1 + 22, 14, (0.8, 0.8, 0.85))
    # side view: y right (front left), z up
    blit(ctx, heat(b[:, :, 0], mx == 1, S2, True), ox2, oy2)
    text(ctx, f"มองด้านข้าง  x = {M['xslice']:.0f} mm   (ด้านหน้า = ซ้าย)", ox2, oy2 + NZ * S2 + 22, 14, (0.8, 0.8, 0.85))
    # arrows
    ctx.set_line_width(1.0); ctx.set_source_rgba(1, 1, 1, 0.55)
    for j in range(1, NY, 3):
        for i in range(1, NX, 3):
            if mz[j, i] == 1: continue
            ux, uy = a[j, i, 1], a[j, i, 2]; L = np.hypot(ux, uy)
            if L < 0.004: continue
            k = min(18, 150 * L) / L
            x0 = ox1 + (i + 0.5) * S1; y0 = oy1 + (NY - j - 0.5) * S1
            ctx.move_to(x0, y0); ctx.line_to(x0 + ux * k, y0 - uy * k); ctx.stroke()
    for k_ in range(1, NZ, 2):
        for j in range(1, NY, 2):
            if mx[k_, j] == 1: continue
            uy, uz = b[k_, j, 1], b[k_, j, 2]; L = np.hypot(uy, uz)
            if L < 0.004: continue
            k = min(14, 120 * L) / L
            x0 = ox2 + (j + 0.5) * S2; y0 = oy2 + (NZ - k_ - 0.5) * S2
            ctx.move_to(x0, y0); ctx.line_to(x0 + uy * k, y0 - uz * k); ctx.stroke()
    # probe markers
    for p, nm in enumerate(P):
        x, y, z = M["probe_xyz"][nm]
        i = (x - geom.X0) / geom.DX; j = (y - geom.Y0) / geom.DX; k_ = (z - geom.Z0) / geom.DX
        ctx.set_source_rgb(*cols[p % 6])
        if abs(z - M["zslice"]) < 6:
            ctx.arc(ox1 + i * S1, oy1 + (NY - j) * S1, 5, 0, 6.283); ctx.fill()
        if abs(x - M["xslice"]) < 8:
            ctx.arc(ox2 + j * S2, oy2 + (NZ - k_) * S2, 5, 0, 6.283); ctx.fill()
    # graph
    ctx.set_source_rgb(0.14, 0.15, 0.18); ctx.rectangle(gx, gy, gw, gh); ctx.fill()
    tmax = T * dt
    ctx.set_source_rgba(1, 1, 1, 0.06); ctx.rectangle(gx, gy, gw * nExp / T, gh); ctx.fill()
    ctx.set_source_rgba(1, 1, 1, 0.25); ctx.set_line_width(1)
    for yv in (0.1, 0.63, 0.9):
        yy = gy + gh * (1 - yv); ctx.move_to(gx, yy); ctx.line_to(gx + gw, yy); ctx.stroke()
        text(ctx, f"{yv:g}", gx - 34, yy + 5, 12, (0.7, 0.7, 0.75))
    n_now = min(T, (fi + 1) * step_per_frame)
    for p, nm in enumerate(P):
        c = pr[:n_now:4, p, 0]
        ctx.set_source_rgb(*cols[p % 6]); ctx.set_line_width(2)
        for q, cv in enumerate(c):
            xx = gx + gw * (q * 4) / T; yy = gy + gh * (1 - min(1, max(0, cv)))
            (ctx.move_to if q == 0 else ctx.line_to)(xx, yy)
        ctx.stroke()
        text(ctx, nm, gx + 10 + 170 * p, gy - 10, 14, cols[p % 6], True)
    text(ctx, "ความเข้มข้น VOC ที่เซนเซอร์ (0 – 1)", gx + gw - 260, gy + gh + 24, 13, (0.75, 0.75, 0.8))
    text(ctx, f"{tmax:.1f} s", gx + gw - 30, gy + gh + 24, 12, (0.7, 0.7, 0.75))
    # colour bar
    for q in range(200):
        cbr = cv2.applyColorMap(np.array([[int(q * 255 / 199)]], np.uint8), cv2.COLORMAP_VIRIDIS)[0, 0]
        ctx.set_source_rgb(cbr[2] / 255, cbr[1] / 255, cbr[0] / 255); ctx.rectangle(1240, 400 - q * 1.5, 18, 1.6); ctx.fill()
    text(ctx, "1", 1243, 92, 12); text(ctx, "0", 1243, 418, 12)
    surf.write_to_png(os.path.join(fdir, f"f{fi:04d}.png"))
mp4 = os.path.join("videos", f"{name}.mp4"); os.makedirs("videos", exist_ok=True)
subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", "50", "-i", os.path.join(fdir, "f%04d.png"),
                "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p", mp4], check=True)
print("video", mp4, nF, "frames")
