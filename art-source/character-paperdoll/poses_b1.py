# poses_b1.py - novas animações (B1). Executado dentro do script.py (usa ZA, HEEL, BALL, HP0, walk_series, add_skirt...).
# Convenções (as mesmas do A7): ângulos em graus; lean > 0 inclina o tronco para a frente; arm = (ombro_frente, abdução, cotovelo, punho[, giro_do_braço]);
# perna = (frente_do_tornozelo, altura_do_tornozelo, pitch_do_pé (+ = ponta para cima), giro_da_ponta, flexão_do_antepé).
import math

REST_ARM = (2.0, 5.0, 12.0, 0.0)


def S01(x):
    x = min(1.0, max(0.0, x))
    return x * x * (3 - 2 * x)


def plant_ankle(X, kind, psi):
    """tornozelo (frente, altura) para o ponto de apoio ('heel'|'ball') ficar em X (frente) no chão, pé com pitch psi."""
    r = math.radians(psi)
    c = HEEL if kind == "heel" else BALL
    return X - (c * math.cos(r) + ZA * math.sin(r)), ZA * math.cos(r) - c * math.sin(r)


def flat_leg(f=0.0, yaw=7.0):
    return (f, ZA, 0.0, yaw, 0.0)


def mkp(**kw):
    """pose com padrões de repouso. Cabeça sempre nivelada: hpitch = HP0 - lean (inclinação total = HP0 graus para baixo)."""
    P = dict(breath=0.0, lean=0.0, ctw=0.0, ptw=0.0, dx=0.0, dy=0.0, dz=0.0, proll=0.0, croll=0.0, ppit=0.0, hyaw=None, hroll=0.0,
             arm_e=REST_ARM, arm_d=REST_ARM, leg_e=flat_leg(), leg_d=flat_leg())
    P.update(kw)
    if P["hyaw"] is None:
        P["hyaw"] = -0.5 * P["ctw"]
    if "hpitch" not in kw:
        P["hpitch"] = HP0 - P["lean"]
    return P


def lerp_t(a, b, t):
    return tuple(x + (y - x) * t for x, y in zip(a, b))


def arm_lerp(a, b, t):
    n = max(len(a), len(b))
    a = tuple(a) + (0.0,) * (n - len(a))
    b = tuple(b) + (0.0,) * (n - len(b))
    return lerp_t(a, b, t)


def reach_clamp(P):
    """dz máximo para que nenhuma perna de apoio (pé no chão) passe de 99,8 % do alcance (pés plantados, sem deslizar)."""
    lim = 9.0
    for s, sx in (("e", 1), ("d", -1)):
        f, z = P["leg_" + s][0], P["leg_" + s][1]
        if z < ZA + 0.06:   # apoiado
            hx = math.hypot(f - (-P.get("dy", 0.0)), P.get("dx", 0.0) - 0.0)
            lim = min(lim, z + math.sqrt(max(((L1 + L2) * 0.998) ** 2 - hx * hx, 0.0)) - Z_HIP)
    return lim


def add_skirt_nl(series, kf=0.95):
    """saia para animações sem loop (sem volta do último quadro ao primeiro): a coxa à frente levanta a barra da frente, a inclinação da pelve
    é compensada na barra de trás (a saia cai por gravidade em vez de virar capa)."""
    for P in series:
        la = leg_angles(P)
        P["a1_e"], P["a1_d"] = la["e"][0], la["d"][0]
    for i, P in enumerate(series):
        Pf, Pt = series[max(i - 1, 0)], series[max(i - 2, 0)]
        thf = kf * max(P["a1_e"], P["a1_d"], 0.0)          # sem atraso: a barra da frente cobre a coxa no mesmo quadro (senão a pele da coxa aparece)
        tht = 0.60 * max(-Pt["a1_e"], -Pt["a1_d"], 0.0) - 0.9 * max(P.get("ppit", 0.0), 0.0)
        P["skirt"] = (thf, tht, 0.0)


# ------------------------------------------------------------------ correr
RUN_DZ = [-0.050, -0.070, -0.045, 0.004]


def run_leg(g, v, gain):
    g %= 8
    if g == 0:
        f, z = plant_ankle(0.55 * v, "heel", 10.0)
        return (f, z, 10.0, 7.0, 0.0)
    if g == 1:
        f, z = plant_ankle(0.55 * v - v, "heel", 0.0)
        return (f, z, 0.0, 7.0, 0.0)
    if g == 2:
        X = 0.55 * v - v + (BALL - HEEL) - v
        f, z = plant_ankle(X, "ball", -38.0)
        return (f, z, -38.0, 7.0, 38.0)
    f, z, psi, beta = {3: (-0.36, 0.34, -55.0, 15.0), 4: (-0.20, 0.52, -72.0, 25.0), 5: (0.07, 0.58, -42.0, 12.0),
                       6: (0.29, 0.46, -6.0, 0.0), 7: (0.38, 0.31, 18.0, 0.0)}[g]
    f = f * (0.5 + 0.5 * gain)
    z = max(z, z - sole_min(z, psi, beta) + 0.004)
    return (f, z, psi, 7.0, beta)


def run_series(gain=1.0, W=None):
    W = W or dict(lean=9.0, ptw=7.0, ctw=10.0, proll=3.0, croll=2.0, sway=0.012, arm=44.0, elbow=92.0)
    v = 0.30 * gain
    out = []
    for f in range(8):
        sn = math.sin(2 * math.pi * f / 8.0)
        c = math.cos(2 * math.pi * f / 8.0)
        P = mkp(lean=W["lean"], ptw=-W["ptw"] * c, ctw=W["ctw"] * c, proll=-W["proll"] * sn, croll=W["croll"] * sn, dx=W["sway"] * sn)
        P["leg_e"], P["leg_d"] = run_leg(f, v, gain), run_leg(f + 4, v, gain)
        P["dz"] = min(RUN_DZ[f % 4], reach_clamp(P))
        P["hroll"] = -0.8 * P["croll"]
        out.append(P)
    for i, P in enumerate(out):
        Pp = out[(i - 1) % 8]
        P["hyaw"] = -0.7 * Pp["ctw"]
        for s_ in ("e", "d"):
            off = 0.0 if s_ == "e" else 0.5
            u = -math.cos(2 * math.pi * (i / 8.0 + off))
            ul = -math.cos(2 * math.pi * ((i - 1) / 8.0 + off))
            P["arm_" + s_] = (10.0 + W["arm"] * u, 9.0 + 3.0 * abs(u), W["elbow"] + 12.0 * ul, -8.0 + 6.0 * ul)
    add_skirt(out, walk=True)
    for i, P in enumerate(out):   # a saia voa para trás com a corrida e reage à subida/descida do corpo
        vel = (out[(i - 1) % 8]["dz"] - out[(i - 2) % 8]["dz"]) * 100.0
        thf, tht, thl = P["skirt"]
        P["skirt"] = (thf - 7.0 + 0.7 * vel, tht + 10.0 - 0.7 * vel, thl)
    return out


# ------------------------------------------------------------------ acenar
def wave_arm(osc, a=36.0, phi=36.0, e=102.0, amp=26.0, tw=70.0, wr=7.0):
    return (a + 4.0 * osc, phi, e + amp * osc, wr * osc, tw)


def wave_series():
    out = []
    for f in range(8):
        osc = math.sin(2 * math.pi * 2 * f / 8.0 + math.pi / 8.0)
        slow = math.sin(2 * math.pi * f / 8.0)
        P = mkp(breath=0.004 * (1 + slow), dx=-0.020, proll=3.0, croll=-2.5, ctw=-3.0 * slow, hyaw=-8.0 + 3.0 * osc, hroll=-2.0 - 1.0 * osc)
        P["arm_d"] = wave_arm(osc)
        P["arm_e"] = (2.0 + 1.0 * (1 + slow), 6.0, 14.0 + 2.0 * (1 + slow), 0.0)
        P["leg_e"] = (0.075, ZA, 0.0, 15.0, 0.0)
        P["leg_d"] = (-0.010, ZA, 0.0, 6.0, 0.0)
        out.append(P)
    add_skirt(out, walk=False, c=0.0)
    for P in out:
        P["skirt"] = (0.6 * P["breath"] / 0.009, 0.0, 0.0)
    return out


def walkwave_series(gain):
    base = walk_series(gain)
    out = []
    for f, P in enumerate(base):
        P = dict(P)
        osc = math.sin(2 * math.pi * 2 * f / 8.0 + math.pi / 8.0)
        P["arm_d"] = wave_arm(osc, a=30.0, phi=46.0, e=104.0, amp=24.0)
        out.append(P)
    return out


# ------------------------------------------------------------------ dançar
DANCE_UP = (84.0, -10.0, 74.0, 0.0, 0.0)
DANCE_DN = (28.0, 10.0, 78.0, 0.0, 0.0)


def dance_series():
    out = []
    for f in range(8):
        t = f / 8.0
        sway = math.sin(2 * math.pi * t)
        beat = [0.0, 0.5, 1.0, 0.5][f % 4]          # 0 = agachado, 1 = ponto alto do pulinho
        hop = max(0.0, beat - 0.55) / 0.45
        P = mkp(dx=0.050 * sway, proll=-7.0 * sway, croll=9.0 * sway, ctw=-15.0 * math.sin(2 * math.pi * t + 0.6), ptw=9.0 * math.sin(2 * math.pi * t + 0.6),
                lean=5.0 + 4.0 * (1 - beat), dz=-0.080 - 0.050 * (1 - beat) + 0.004 * hop, breath=0.0)
        P["hyaw"] = 0.5 * P["ctw"] * -1.0
        P["hroll"] = -0.6 * P["croll"]
        # pés: planta os dois no chão, e o pé do lado livre bate/levanta no pulinho
        lift_e = 0.030 * max(0.0, math.sin(2 * math.pi * t + math.pi))      # pé e levanta quando o corpo vai para o lado d
        lift_d = 0.030 * max(0.0, math.sin(2 * math.pi * t))
        P["leg_e"] = (0.0, ZA + lift_e + 0.040 * hop, 0.0, 10.0, 0.0)
        P["leg_d"] = (0.0, ZA + lift_d + 0.040 * hop, 0.0, 10.0, 0.0)
        P["fx_e"], P["fx_d"] = 0.030 + 0.03 * lift_e / 0.03, -0.030 - 0.03 * lift_d / 0.03
        wd = S01((math.cos(2 * math.pi * (t - 0.125)) + 0.25) / 1.25)    # braço d sobe em 0-3
        we = S01((-math.cos(2 * math.pi * (t - 0.125)) + 0.25) / 1.25)   # braço e sobe em 4-7
        pump = math.sin(2 * math.pi * 2 * t)
        P["arm_d"] = arm_lerp(DANCE_DN, DANCE_UP, wd)
        P["arm_e"] = arm_lerp(DANCE_DN, DANCE_UP, we)
        P["arm_d"] = (P["arm_d"][0], P["arm_d"][1], P["arm_d"][2] + 10 * pump, P["arm_d"][3], P["arm_d"][4])
        P["arm_e"] = (P["arm_e"][0], P["arm_e"][1], P["arm_e"][2] - 10 * pump, P["arm_e"][3], P["arm_e"][4])
        out.append(P)
    add_skirt(out, walk=False, c=0.0)
    for i, P in enumerate(out):
        vel = (out[(i - 1) % 8]["dz"] - out[(i - 2) % 8]["dz"]) * 100.0
        P["skirt"] = (-0.8 * vel + 4.0 * math.sin(2 * math.pi * (i - 1) / 8.0), -0.8 * vel, 4.0 * math.sin(2 * math.pi * (i - 1.5) / 8.0))
    return out


# ------------------------------------------------------------------ pular
def jump_series():
    out = []
    G = lambda z: (0.0, z, 0.0, 7.0, 0.0)
    fl = plant_ankle(0.10, "ball", -35.0)
    T = [
        # dz     dy    lean ppit  legs                                     arm (e e d iguais)
        dict(dz=-0.20, dy=0.10, lean=20, ppit=12, leg=flat_leg(0.0), arm=(-30.0, 8.0, 18.0, 0.0), ),
        dict(dz=-0.31, dy=0.16, lean=30, ppit=20, leg=flat_leg(0.0), arm=(-52.0, 8.0, 14.0, 0.0)),
        dict(dz=-0.025, dy=0.0, lean=9, ppit=0, leg=(fl[0], fl[1], -35.0, 7.0, 35.0), arm=(60.0, 26.0, 78.0, 0.0, 30.0)),
        dict(dz=-0.085, dy=0.0, lean=3, ppit=0, leg=(0.00, 0.44, -28.0, 7.0, 10.0), arm=(30.0, 40.0, 108.0, 0.0, 70.0)),
        dict(dz=-0.075, dy=0.0, lean=3, ppit=0, leg=(0.10, 0.50, -12.0, 7.0, 0.0), arm=(32.0, 42.0, 112.0, 0.0, 72.0)),
        dict(dz=-0.015, dy=0.0, lean=5, ppit=0, leg=(0.14, 0.32, 8.0, 7.0, 0.0), arm=(40.0, 30.0, 92.0, 0.0, 45.0)),
        dict(dz=-0.24, dy=0.12, lean=24, ppit=14, leg=flat_leg(0.0), arm=(52.0, 12.0, 32.0, 0.0)),
        dict(dz=-0.06, dy=0.03, lean=7, ppit=3, leg=flat_leg(0.0), arm=(14.0, 7.0, 16.0, 0.0)),
    ]
    for f, d in enumerate(T):
        P = mkp(dz=d["dz"], dy=d["dy"], lean=d["lean"], ppit=d["ppit"], leg_e=d["leg"], leg_d=d["leg"])
        P["arm_e"] = d["arm"]
        P["arm_d"] = d["arm"]
        out.append(P)
    add_skirt(out, walk=False, c=0.0)
    for i, P in enumerate(out):
        vel = (out[max(i - 1, 0)]["dz"] - out[max(i - 2, 0)]["dz"]) * 100.0
        P["skirt"] = (-1.1 * vel, -1.1 * vel, 0.0)
    return out


# ------------------------------------------------------------------ sentar no chão (pernas cruzadas)
def cross_legs(P, c):
    """c = 0 pés no lugar (chatos, origem); c = 1 pernas cruzadas (tornozelos trocados, joelhos para fora, pé de baixo/em cima)."""
    P["leg_e"] = (0.26 * c, ZA + 0.045 * c, 0.0, 7.0 - 42.0 * c, 0.0)
    P["leg_d"] = (0.22 * c, ZA, 0.0, 7.0 - 42.0 * c, 0.0)
    P["fx_e"], P["fx_d"] = -0.195 * c, 0.195 * c
    lerp3 = lambda a, b: tuple(x + (y - x) * c for x, y in zip(a, b))
    P["pole_e"] = lerp3((0, -1, 0), (0.85, -0.45, 0.25))
    P["pole_d"] = lerp3((0, -1, 0), (-0.85, -0.45, 0.25))


def sit_ground_series():
    out = []
    T = [
        dict(dz=0.0, dy=0.0, lean=3, ppit=0, c=0.0, arm=(2.0, 5.0, 12.0, 0.0)),
        dict(dz=-0.13, dy=0.05, lean=18, ppit=8, c=0.0, arm=(22.0, 8.0, 18.0, 0.0)),
        dict(dz=-0.42, dy=0.20, lean=34, ppit=20, c=0.0, arm=(50.0, 10.0, 22.0, 0.0)),
        dict(dz=-0.62, dy=0.30, lean=40, ppit=24, c=0.0, arm=(78.0, 12.0, 12.0, -10.0)),
        dict(dz=-0.80, dy=0.22, lean=30, ppit=16, c=0.5, arm=(62.0, 14.0, 20.0, -10.0)),
        dict(dz=-0.83, dy=0.10, lean=16, ppit=8, c=1.0, arm=(32.0, 12.0, 38.0, 0.0)),
        dict(dz=-0.83, dy=0.07, lean=8, ppit=3, c=1.0, arm=(26.0, 12.0, 44.0, 10.0)),
        dict(dz=-0.83, dy=0.06, lean=5, ppit=2, c=1.0, arm=(24.0, 12.0, 46.0, 12.0)),
    ]
    for d in T:
        P = mkp(dz=d["dz"], dy=d["dy"], lean=d["lean"], ppit=d["ppit"])
        cross_legs(P, d["c"])
        P["arm_e"] = P["arm_d"] = d["arm"]
        out.append(P)
    add_skirt_nl(out)
    return out


# ------------------------------------------------------------------ sentar na cadeira (sem cadeira; pés no pivô, quadril 0,415 m atrás)
def sit_chair_series():
    out = []
    T = [
        dict(dz=0.0, dy=0.0, lean=4, ppit=0, arm=(2.0, 5.0, 12.0, 0.0)),
        dict(dz=-0.04, dy=0.03, lean=16, ppit=5, arm=(10.0, 6.0, 14.0, 0.0)),
        dict(dz=-0.20, dy=0.20, lean=24, ppit=8, arm=(20.0, 7.0, 22.0, -5.0)),
        dict(dz=-0.32, dy=0.32, lean=26, ppit=6, arm=(28.0, 8.0, 34.0, -10.0)),
        dict(dz=-0.412, dy=0.412, lean=21, ppit=1, arm=(26.0, 8.0, 28.0, 20.0)),
        dict(dz=-0.415, dy=0.415, lean=18, ppit=0, arm=(24.0, 8.0, 30.0, 28.0)),
        dict(dz=-0.415, dy=0.415, lean=9, ppit=-2, arm=(22.0, 8.0, 32.0, 30.0)),
        dict(dz=-0.415, dy=0.415, lean=4, ppit=-3, arm=(22.0, 8.0, 32.0, 30.0)),
    ]
    for d in T:
        P = mkp(dz=d["dz"], dy=d["dy"], lean=d["lean"], ppit=d["ppit"])
        P["leg_e"] = flat_leg(0.0, 9.0)
        P["leg_d"] = flat_leg(0.0, 9.0)
        P["fx_e"], P["fx_d"] = 0.02, -0.02
        P["arm_e"] = P["arm_d"] = d["arm"]
        out.append(P)
    add_skirt_nl(out)
    return out


# ------------------------------------------------------------------ agachar
def crouch_splay(P, f=0.0, spread=0.075, k=0.55):
    """botas afastadas e joelhos para fora e para frente (de frente se veem joelhos, canelas e botas)."""
    P["leg_e"] = flat_leg(f, 12.0)
    P["leg_d"] = flat_leg(f, 12.0)
    P["fx_e"], P["fx_d"] = spread, -spread
    P["pole_e"] = (k, -1.0, 0.12)
    P["pole_d"] = (-k, -1.0, 0.12)


def crouch_series():
    out = []
    T = [
        dict(dz=0.0, dy=0.0, lean=4, ppit=0, sp=0.00, arm=(2.0, 5.0, 12.0, 0.0)),
        dict(dz=-0.10, dy=0.04, lean=9, ppit=5, sp=0.02, arm=(8.0, 6.0, 14.0, 0.0)),
        dict(dz=-0.21, dy=0.09, lean=13, ppit=9, sp=0.04, arm=(14.0, 8.0, 18.0, 0.0)),
        dict(dz=-0.30, dy=0.13, lean=17, ppit=12, sp=0.055, arm=(20.0, 10.0, 24.0, 0.0)),
        dict(dz=-0.37, dy=0.16, lean=20, ppit=14, sp=0.065, arm=(26.0, 12.0, 28.0, 0.0)),
        dict(dz=-0.42, dy=0.18, lean=22, ppit=15, sp=0.072, arm=(30.0, 14.0, 30.0, 0.0)),
        dict(dz=-0.44, dy=0.19, lean=24, ppit=16, sp=0.078, arm=(32.0, 15.0, 32.0, 0.0)),
        dict(dz=-0.43, dy=0.185, lean=23, ppit=16, sp=0.078, arm=(32.0, 15.0, 32.0, 0.0)),
    ]
    for d in T:
        P = mkp(dz=d["dz"], dy=d["dy"], lean=d["lean"], ppit=d["ppit"])
        crouch_splay(P, 0.0, d["sp"], 0.55 * min(1.0, d["sp"] / 0.07))
        P["arm_e"] = P["arm_d"] = d["arm"]
        out.append(P)
    add_skirt_nl(out, kf=0.30)
    return out


def crouch_walk_series(gain=1.0):
    out = []
    s = 0.14 * gain
    for f in range(8):
        sn = math.sin(2 * math.pi * f / 8.0)
        c = math.cos(2 * math.pi * f / 8.0)
        P = mkp(dz=-0.30 + 0.010 * (-abs(math.sin(math.pi * f / 4.0))), dy=0.12, lean=22.0, ppit=12.0, ptw=-4.0 * c, ctw=5.0 * c,
                proll=-2.0 * sn, croll=1.5 * sn, dx=0.010 * sn)
        for s_, off in (("e", 0), ("d", 4)):
            g = (f + off) % 8
            if g < 4:     # apoio: pé chato recua em linha reta
                ff, zz = s - g * (2 * s / 4.0), ZA
            else:         # balanço: avança com elevação curta
                t = (g - 4) / 4.0
                ff = -s + 2 * s * S01(t)
                zz = ZA + 0.060 * math.sin(math.pi * t)
            P["leg_" + s_] = (ff, zz, -6.0 * math.sin(math.pi * max(0, g - 4) / 4.0) if g >= 4 else 0.0, 12.0, 0.0)
            P["fx_" + s_] = 0.065 if s_ == "e" else -0.065
        P["pole_e"], P["pole_d"] = (0.45, -1.0, 0.12), (-0.45, -1.0, 0.12)
        P["dz"] = min(P["dz"], reach_clamp(P) - 0.0)
        for s_, off in (("e", 0.0), ("d", 0.5)):
            u = -math.cos(2 * math.pi * (f / 8.0 + off))
            P["arm_" + s_] = (28.0 + 10.0 * u, 14.0, 36.0 - 6.0 * u, 0.0)
        P["hyaw"] = -0.5 * P["ctw"]
        out.append(P)
    add_skirt(out, walk=True)
    for P in out:
        thf, tht, thl = P["skirt"]
        P["skirt"] = (0.35 * thf, tht - 0.9 * P["ppit"], thl)
    return out


# ------------------------------------------------------------------ despacho
def build_new(anim, dname):
    gain = STRIDE_GAIN[dname]
    if anim == "correr":
        return run_series(1.0 + 0.6 * (gain - 1.0))
    if anim == "acenar":
        return wave_series()
    if anim == "andar_acenando":
        return walkwave_series(gain)
    if anim == "dancar":
        return dance_series()
    if anim == "pular":
        return jump_series()
    if anim == "sentar_chao":
        return sit_ground_series()
    if anim == "sentar_cadeira":
        return sit_chair_series()
    if anim == "agachar":
        return crouch_series()
    if anim == "agachar_andar":
        return crouch_walk_series(1.0 + 0.5 * (gain - 1.0))
    raise KeyError(anim)
