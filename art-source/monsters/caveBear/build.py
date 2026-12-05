"""Urso-da-caverna (caveBear), familia urso, fatia D5 do plano masmorra v2.

Urso marrom-escuro, robusto, com focinho mais claro e garras visiveis.
Escala FISICA do personagem A7 (43,92 px/m na celula 96), sem autofit: ombro em ~1,0 m e cabeca em ~1,3 m
(altura do peito do camponese, que tem ~1,75 m), comprimento ~1,9 m. Pivo na linha 78 (a pegada tem ~0,5 m
de raio na projecao iso; na linha 84 a base cairia para 100 e cortaria a celula). Sem espelho: 8 direcoes renderizadas.

Render: 8 direcoes na ordem GAME_DIRS (S, SE, L, NE, N, NO, O, SO). O corpo gira inteiro com a direcao; a
cabeca e a frente ficam no lado de -Y local, que aponta para a direcao do giro.
Animacoes: parado 6 (respiracao), andar 8 (passada com tronco em contraposto), atacar 8 (3 antecipacao, golpe
no quadro 4, 4 recuperacao), morrer 8 (queda e acomodacao). ElderBear tambem tem atacar2 com 8 quadros.
Saida: uma folha crua por animacao (linhas = direcoes na ordem de GAME_DIRS, colunas = quadros) em OUTDIR,
e spec.json ao lado deste arquivo.

Ambiente: REPO (raiz do worktree), OUTDIR (saida crua), ANIMS (ex.: parado,andar; padrao todas), TAG (log),
ESCREVER_SPEC (1 grava spec.json).
Rodar: REPO=... OUTDIR=... ANIMS=parado timeout 1500 blender -b --factory-startup -P build.py
"""
import json
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

REPO = os.environ["REPO"]
LIB = os.path.join(REPO, "art-source", "monsters", "_lib")
sys.path.insert(0, LIB)
import pixel_pipeline as PP  # noqa: E402

VARIANTE = os.environ.get("MONSTER_VARIANT", "caveBear")
ESPECIE = VARIANTE
TILE = int(os.environ.get("TILE", "192" if VARIANTE == "elderBear" else "96"))
OUTDIR = os.environ["OUTDIR"]
os.makedirs(OUTDIR, exist_ok=True)
HERE = os.path.dirname(os.path.abspath(__file__))
TAG = os.environ.get("TAG", "run")
DIRS = PP.GAME_DIRS                        # S, SE, L, NE, N, NO, O, SO: 8 renders, sem espelho
ORIGEM_Y = float(os.environ.get("ORIGEM_Y", "148" if VARIANTE == "elderBear" else "78"))
ESCALA_JOGO = 0.95

# ------------------------------------------------------------------ paleta por material (tons claro -> escuro)
MATS = {
    "sombra_meia": dict(r=[(96, 86, 76)], layer="sombra_meia", w=1.0, dith=0.0, bias=0.0, ao=0.0),
    "sombra": dict(r=[(64, 56, 50), (46, 40, 36)], layer="sombra", w=1.0, dith=0.0, bias=0.0, ao=0.0),
    "pelo_escuro": dict(r=[(88, 56, 36), (68, 43, 30), (48, 33, 26)], layer="corpo", w=1.0, dith=0.10, bias=0.0, ao=0.5),
    "pelo": dict(r=[(132, 88, 55), (108, 69, 43), (82, 53, 35)], layer="corpo", w=1.0, dith=0.10, bias=0.0, ao=0.4),
    "pelo_claro": dict(r=[(176, 137, 98), (151, 112, 76), (126, 90, 61)], layer="corpo", w=1.0, dith=0.10, bias=0.0, ao=0.2),
    "mecha": dict(r=[(70, 44, 29), (54, 36, 27)], layer="olhos", w=1.0, dith=0.02, bias=0.0, ao=0.2),
    "olho_ambar": dict(r=[(226, 155, 42), (190, 112, 25)], layer="olhos", w=2.0, dith=0.0, bias=0.0, ao=0.0),
    "rim": dict(r=[(236, 184, 116), (218, 157, 93)], layer="olhos", w=1.0, dith=0.0, bias=0.0, ao=0.0),
    "focinho": dict(r=[(226, 194, 148), (192, 158, 116)], layer="corpo", w=1.0, dith=0.02, bias=0.0, ao=0.2),
    "garra": dict(r=[(244, 232, 204), (206, 188, 150)], layer="olhos", w=1.5, dith=0.0, bias=0.0, ao=0.1),
    "olho": dict(r=[(44, 34, 30), (20, 16, 16)], layer="olhos", w=2.0, dith=0.0, bias=0.0, ao=0.1),
    "brilho": dict(r=[(255, 252, 236)], layer="olhos", w=3.0, dith=0.0, bias=0.0, ao=0.0),
    "nariz": dict(r=[(38, 30, 28), (18, 14, 14)], layer="olhos", w=2.0, dith=0.0, bias=0.0, ao=0.1),
}
if VARIANTE == "elderBear":
    # Configuração explícita da variante: focinho marrom e grisalho discreto na pelagem.
    MATS.update({
        "pelo_escuro": dict(r=[(57, 37, 30), (43, 31, 27), (31, 25, 23)], layer="corpo", w=1.0, dith=0.10, bias=0.0, ao=0.5),
        "pelo": dict(r=[(91, 61, 47), (73, 50, 40), (56, 40, 34)], layer="corpo", w=1.0, dith=0.10, bias=0.0, ao=0.4),
        "pelo_claro": dict(r=[(124, 91, 68), (104, 75, 57), (84, 62, 49)], layer="corpo", w=1.0, dith=0.10, bias=0.0, ao=0.2),
        "focinho": dict(r=[(105, 72, 53), (86, 59, 45), (69, 49, 39)], layer="corpo", w=1.0, dith=0.10, bias=0.0, ao=0.2),
        "mecha": dict(r=[(52, 34, 27), (40, 29, 25)], layer="olhos", w=1.0, dith=0.02, bias=0.0, ao=0.2),
        "prata": dict(r=[(178, 176, 169), (153, 154, 152), (128, 132, 132)], layer="olhos", w=1.0, dith=0.05, bias=0.0, ao=0.15),
        "cicatriz": dict(r=[(209, 190, 158), (185, 163, 131)], layer="olhos", w=1.0, dith=0.0, bias=0.0, ao=0.0),
        "presa": dict(r=[(230, 216, 186), (195, 180, 147)], layer="olhos", w=1.0, dith=0.0, bias=0.0, ao=0.0),
    })
CAMADAS = ["sombra_meia", "sombra", "corpo", "olhos"]                     # ordem de baixo para cima
ESTILO = PP.Estilo(tile=TILE, mats=MATS, camadas=CAMADAS,
                   sem_linha=("sombra", "sombra_meia", "olho_ambar", "brilho", "mecha", "rim") +
                             (("prata", "cicatriz") if VARIANTE == "elderBear" else ()),
                   origem_y=ORIGEM_Y, pivo=(TILE // 2, ORIGEM_Y),
                   ppu=PP.PPU_REF_96 if VARIANTE == "elderBear" else None)


# ------------------------------------------------------------------ formas (malhas puras: (verts, faces))
def orientar(verts, faces):
    """Faces voltadas para fora do centroide (normais consistentes para o passe de normal)."""
    v = np.array(verts, np.float64)
    c0 = v.mean(0)
    out = []
    for f in faces:
        p = v[list(f)]
        n = np.cross(p[1] - p[0], p[2] - p[0])
        cen = p.mean(0) - c0
        if np.dot(n, cen) < 0:
            f = tuple(reversed(f))
        out.append(tuple(f))
    return [tuple(x) for x in verts], out


def icosfera(sub):
    t = (1 + 5 ** 0.5) / 2
    v = [(-1, t, 0), (1, t, 0), (-1, -t, 0), (1, -t, 0), (0, -1, t), (0, 1, t), (0, -1, -t), (0, 1, -t),
         (t, 0, -1), (t, 0, 1), (-t, 0, -1), (-t, 0, 1)]
    f = [(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2),
         (10, 7, 6), (7, 1, 8), (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11),
         (6, 2, 10), (8, 6, 7), (9, 8, 1)]
    v = [tuple(np.array(p) / np.linalg.norm(p)) for p in v]
    for _ in range(sub):
        cache, nf = {}, []

        def meio(a, b):
            k = (min(a, b), max(a, b))
            if k not in cache:
                m = (np.array(v[a]) + np.array(v[b])) / 2
                v.append(tuple(m / np.linalg.norm(m)))
                cache[k] = len(v) - 1
            return cache[k]
        for a, b, c in f:
            ab, bc, ca = meio(a, b), meio(b, c), meio(c, a)
            nf += [(a, ab, ca), (b, bc, ab), (c, ca, bc), (ab, bc, ca)]
        f = nf
    return [tuple(p) for p in v], f


def elipsoide(c, rx, ry, rz, sub=1):
    v, f = icosfera(sub)
    return orientar([(c[0] + x * rx, c[1] + y * ry, c[2] + z * rz) for x, y, z in v], f)


def tubo(a, b, r, lados=8):
    """Cilindro de raio r entre a e b, com tampas (perna, pescoco)."""
    a, b = np.array(a, np.float64), np.array(b, np.float64)
    w = (b - a) / np.linalg.norm(b - a)
    ref = np.array([0, 0, 1.0]) if abs(w[2]) < 0.9 else np.array([1.0, 0, 0])
    u = np.cross(w, ref)
    u /= np.linalg.norm(u)
    v = np.cross(w, u)
    verts = []
    for ponta in (a, b):
        for j in range(lados):
            t = 2 * math.pi * j / lados
            verts.append(tuple(ponta + r * (math.cos(t) * u + math.sin(t) * v)))
    verts.append(tuple(a))
    verts.append(tuple(b))
    faces = []
    ca, cb = 2 * lados, 2 * lados + 1
    for j in range(lados):
        j2 = (j + 1) % lados
        faces.append((j, j2, lados + j2, lados + j))
        faces.append((ca, j2, j))
        faces.append((cb, lados + j, lados + j2))
    return orientar(verts, faces)


def tubo_afinado(a, b, ra, rb, lados=8):
    """Tronco de cone entre a e b (raio ra na ponta a, rb na ponta b), com tampas."""
    a, b = np.array(a, np.float64), np.array(b, np.float64)
    w = (b - a) / np.linalg.norm(b - a)
    ref = np.array([0, 0, 1.0]) if abs(w[2]) < 0.9 else np.array([1.0, 0, 0])
    u = np.cross(w, ref)
    u /= np.linalg.norm(u)
    v = np.cross(w, u)
    verts = []
    for ponta, r in ((a, ra), (b, rb)):
        for j in range(lados):
            t = 2 * math.pi * j / lados
            verts.append(tuple(ponta + r * (math.cos(t) * u + math.sin(t) * v)))
    verts.append(tuple(a))
    verts.append(tuple(b))
    faces = []
    ca, cb = 2 * lados, 2 * lados + 1
    for j in range(lados):
        j2 = (j + 1) % lados
        faces.append((j, j2, lados + j2, lados + j))
        faces.append((ca, j2, j))
        faces.append((cb, lados + j, lados + j2))
    return orientar(verts, faces)


def tubo_eliptico(a, b, raios_a, raios_b, lados=12):
    """Seção elíptica com 3 anéis de transição e pontas fechadas, sem tubo cilíndrico uniforme."""
    a, b = np.array(a, np.float64), np.array(b, np.float64)
    w = (b - a) / np.linalg.norm(b - a)
    ref = np.array([0, 0, 1.0]) if abs(w[2]) < 0.9 else np.array([1.0, 0, 0])
    u = np.cross(w, ref); u /= np.linalg.norm(u)
    v = np.cross(w, u)
    verts, faces = [], []
    # Cinco anéis atravessam a articulação com afunilamento suave.
    for t in (0.0, 0.18, 0.48, 0.82, 1.0):
        center = a * (1.0 - t) + b * t
        ra = raios_a[0] * (1.0 - t) + raios_b[0] * t
        rb = raios_a[1] * (1.0 - t) + raios_b[1] * t
        for j in range(lados):
            ang = 2 * math.pi * j / lados
            verts.append(tuple(center + ra * math.cos(ang) * u + rb * math.sin(ang) * v))
    verts.extend((tuple(a), tuple(b)))
    for ring in range(4):
        for j in range(lados):
            j2 = (j + 1) % lados
            faces.append((ring*lados+j, ring*lados+j2, (ring+1)*lados+j2, (ring+1)*lados+j))
    ca, cb = 5*lados, 5*lados+1
    for j in range(lados):
        j2 = (j + 1) % lados
        faces.append((ca, j2, j))
        faces.append((cb, 4*lados+j, 4*lados+j2))
    return orientar(verts, faces)


def juntar(*malhas):
    verts, faces = [], []
    for vs, fs in malhas:
        off = len(verts)
        verts.extend(vs)
        faces.extend(tuple(i + off for i in f) for f in fs)
    return verts, faces


# ------------------------------------------------------------------ partes do urso (formas organicas)
# tipo: "fixo" (sombra), "corpo" (tronco e enfeites, gira com a direcao), "cabeca" (gira em torno do pescoco),
# "perna" (gira em torno do quadril; perna = 0..3, FL, FR, BL, BR)
PARTES = []
PERNAS = [
    dict(H=(-0.22, -0.28, 0.72), fase=0.0, dianteira=True),
    dict(H=(0.22, -0.28, 0.72), fase=math.pi, dianteira=True),
    dict(H=(-0.22, 0.38, 0.66), fase=math.pi, dianteira=False),
    dict(H=(0.22, 0.38, 0.66), fase=0.0, dianteira=False),
]
PIVO_PESCOCO = (0.0, -0.30, 0.90)


def add(nome, layer, mat, grp, malha, tipo="corpo", perna=None, segmento=None):
    PARTES.append(dict(nome=nome, layer=layer, mat=mat, grp=grp, malha=malha, tipo=tipo, perna=perna, segmento=segmento))


add("sombra_meia", "sombra_meia", "sombra_meia", 30, elipsoide((0.0, 0.0, 0.001), 0.42, 0.66, 0.001, 1), "fixo")
add("sombra", "sombra", "sombra", 31, elipsoide((0.0, 0.0, 0.002), 0.30, 0.52, 0.002, 2), "fixo")

# A malha visivel e continua; tres controles com pesos suaves deformam pelve, peito e ombros.
TRONCO_ORGANICO = juntar(
    elipsoide((0.0, 0.04, 0.82), 0.37, 0.55, 0.30, 3),
    elipsoide((0.0, -0.27, 0.94), 0.35, 0.31, 0.34, 3),
    elipsoide((0.0, 0.43, 0.73), 0.34, 0.30, 0.25, 3),
)
add("tronco", "corpo", "pelo", 1, TRONCO_ORGANICO, "tronco_skin")
# Faixas tonais largas seguem as massas (não são um tronco de cilindros empilhados).
add("costas", "corpo", "pelo_escuro", 1, elipsoide((0.0, 0.03, 1.02), 0.30, 0.48, 0.115, 2), "tronco", segmento="peito")
add("barriga", "corpo", "pelo_claro", 8, elipsoide((0.0, 0.12, 0.62), 0.27, 0.43, 0.12, 2), "tronco", segmento="peito")
add("cauda", "corpo", "pelo_claro", 1, elipsoide((0.0, 0.70, 0.76), 0.065, 0.065, 0.065, 1), "tronco", segmento="pelve")

# Small pointed tufts break the outline at the nape, shoulders and hindquarters.
for i, (a, b) in enumerate((
    ((-0.12, -0.46, 1.20), (-0.14, -0.50, 1.28)),
    ((0.12, -0.46, 1.20), (0.14, -0.50, 1.28)),
    ((-0.31, -0.26, 1.02), (-0.40, -0.28, 1.08)),
    ((0.31, -0.26, 1.02), (0.40, -0.28, 1.08)),
    ((-0.25, 0.55, 0.85), (-0.38, 0.61, 0.91)),
    ((0.25, 0.55, 0.85), (0.38, 0.61, 0.91)),
)):
    add("tufo_corpo%d" % i, "corpo", "pelo_escuro", 9,
        tubo_afinado(a, b, 0.045, 0.005, 5), "tronco", segmento="ombros" if i < 4 else "pelve")

# pescoco, cranio com testa, orelhas redondas, focinho claro, olhos escuros com brilho de 1 px
add("pescoco", "corpo", "pelo", 2, elipsoide((0.0, -0.40, 0.96), 0.20, 0.22, 0.20, 2), "cabeca")
add("cranio", "corpo", "pelo", 2, elipsoide((0.0, -0.58, 1.10), 0.19, 0.20, 0.19, 2), "cabeca")
add("testa", "corpo", "pelo_escuro", 2, elipsoide((0.0, -0.66, 1.21), 0.15, 0.12, 0.08, 2), "cabeca")
add("orelha0", "corpo", "pelo_escuro", 2, elipsoide((-0.14, -0.48, 1.27), 0.075, 0.07, 0.07, 2), "cabeca")
add("orelha1", "corpo", "pelo_escuro", 2, elipsoide((0.14, -0.48, 1.27), 0.075, 0.07, 0.07, 2), "cabeca")
add("focinho", "corpo", "focinho", 3, elipsoide((0.0, -0.83, 1.00), 0.12, 0.13, 0.10, 2), "cabeca")
add("nariz", "olhos", "nariz", 4, elipsoide((0.0, -0.94, 1.04), 0.05, 0.04, 0.035, 1), "cabeca")
for lado in (-1, 1):
    x = lado * 0.145
    add("olho_ambar_%s" % lado, "olhos", "olho_ambar", 5 + (lado > 0),
        elipsoide((x, -0.715, 1.155), 0.034, 0.027, 0.034, 1), "cabeca")
    add("pupila_%s" % lado, "olhos", "olho", 7 + (lado > 0),
        elipsoide((x, -0.739, 1.157), 0.014, 0.012, 0.018, 1), "cabeca")
    add("brilho_%s" % lado, "olhos", "brilho", 25 + (lado > 0),
        elipsoide((x - 0.008, -0.752, 1.171), 0.007, 0.006, 0.007, 0), "cabeca")

# Pernas em segmentos independentes: seção elíptica, junta integrada e patas plantígradas.
for k, pe in enumerate(PERNAS):
    hx, hy, hz = pe["H"]
    grp = 10 + k
    joelho_y = hy + (0.08 if pe["dianteira"] else -0.12)
    joelho_z = 0.44 if pe["dianteira"] else 0.43
    tornozelo_y = hy - 0.07
    tornozelo_z = 0.14
    pe.update(K=(hx, joelho_y, joelho_z), A=(hx, tornozelo_y, tornozelo_z))
    coxa = juntar(elipsoide((hx, hy + (0.02 if pe["dianteira"] else -0.03), 0.57),
                            0.115 if pe["dianteira"] else 0.125, 0.14, 0.17, 2),
                  tubo_eliptico(pe["H"], pe["K"], (0.14 if pe["dianteira"] else 0.15, 0.13), (0.10, 0.085)))
    add("coxa%d" % k, "corpo", "pelo", grp, coxa, "perna", perna=k, segmento="coxa")
    canela = juntar(tubo_eliptico(pe["K"], pe["A"], (0.092, 0.078), (0.072, 0.062)),
                     elipsoide(pe["K"], 0.048, 0.044, 0.044, 1))
    add("canela%d" % k, "corpo", "pelo", grp, canela, "perna", perna=k, segmento="canela")
    px, py = hx, tornozelo_y - 0.02
    # 23 x 32 x 12 cm no espaço físico; sola horizontal e calcanhar integral.
    pata = juntar(elipsoide((px, py, 0.061), 0.115, 0.16, 0.061, 2),
                  elipsoide((px, py + 0.075, 0.058), 0.105, 0.085, 0.058, 2))
    add("pata%d" % k, "corpo", "pelo", grp, pata, "perna", perna=k, segmento="pata")
    for j, dx in enumerate((-0.058, -0.019, 0.019, 0.058)):
        add("garra%d_%d" % (k, j), "olhos", "garra", 20 + j,
            elipsoide((px + dx, py - 0.16, 0.031), 0.014, 0.031, 0.016, 1), "perna", perna=k, segmento="pata")

if VARIANTE == "elderBear":
    # Juba curta e fina na axila; acessórios ficam presos à superfície do dorso e à cabeça.
    add("juba_centro", "corpo", "pelo_escuro", 8, elipsoide((0.0, -0.36, 0.99), 0.27, 0.16, 0.22, 2), "tronco", segmento="ombros")
    for i, (x, z) in enumerate(((-0.24, 0.97), (-0.19, 1.12), (0.19, 1.12), (0.24, 0.97), (-0.13, 1.22), (0.13, 1.22))):
        add("juba_tufo%d" % i, "corpo", "pelo", 8,
            tubo_afinado((x, -0.35, z), (x * 1.10, -0.39, z + 0.06), 0.052, 0.006, 6), "tronco", segmento="ombros")
    for lado in (-1, 1):
        add("presa_%s" % lado, "olhos", "presa", 12 + (lado > 0),
            elipsoide((lado * 0.075, -0.885, 0.935), 0.022, 0.025, 0.045, 1), "cabeca")


# ------------------------------------------------------------------ poses (locais; base no z = 0)
def T(v):
    return Matrix.Translation(Vector(v))


def Rx_em(a, p):
    return T(p) @ Matrix.Rotation(a, 4, "X") @ T((-p[0], -p[1], -p[2]))


def Ry_em(a, p):
    return T(p) @ Matrix.Rotation(a, 4, "Y") @ T((-p[0], -p[1], -p[2]))


def Rz_em(a, p):
    return T(p) @ Matrix.Rotation(a, 4, "Z") @ T((-p[0], -p[1], -p[2]))


ANIMS = {"parado": (6, 3 if VARIANTE == "caveBear" else 2, True),
         "andar": (8, 8 if VARIANTE == "caveBear" else 6, True),
         "atacar": (8, 10 if VARIANTE == "caveBear" else 8, False),
         **({"atacar2": (8, 10, False)} if VARIANTE == "elderBear" else {}),
         "morrer": (8, 10, False)}
ANIMS_EXEC = os.environ.get("ANIMS", ",".join(ANIMS)).split(",")
GOLPE_QUADRO = {"atacar": 3, **({"atacar2": 3} if VARIANTE == "elderBear" else {})}
TOMBAR_MORTE = [0.0, 0.06, 0.22, 0.62, 1.10, 1.536, 1.536, 1.536]
CABECA_MORTE = [0.0, 0.03, 0.10, 0.24, 0.42, 0.54, 0.57, 0.57]
PIVO_MORTE = (0.0, 0.03, 0.56)


def corpo_T(anim, f):
    if anim == "parado":
        q = 2 * math.pi * f / 6
        amp = 0.012 if VARIANTE == "caveBear" else 0.008
        bob = 0.008 if VARIANTE == "caveBear" else 0.0056
        s = 1.0 + amp * math.sin(q)
        return Matrix.Diagonal(Vector((s, s, 1.0, 1.0))) @ T((0, 0, bob * math.sin(q)))
    if anim == "andar":
        z = [0, -0.01, -0.02, 0, 0, -0.01, -0.02, 0][f]
        phase = 2 * math.pi * f / 8
        roll = 3 if VARIANTE == "caveBear" else 2
        return T((0.0, 0.0, z)) @ Ry_em(math.radians(roll) * math.sin(phase), (0, 0.05, 0.78))
    if anim == "atacar":
        back = [0, 0.03, 0.06, -0.12, -0.08, -0.04, -0.01, 0.0][f]
        down = [0, 0, -0.04, 0.0, -0.02, -0.01, 0, 0][f]
        pitch = [0, 0.015, 0.035, -0.12, -0.07, -0.03, 0, 0][f]
        return T((0, back, down)) @ Ry_em(pitch, (0, -0.1, 0.8))
    if anim == "atacar2":
        back = [0, 0.025, 0.05, -0.155, -0.10, -0.05, -0.02, 0][f]
        down = [0, -0.01, -0.025, -0.015, -0.06, -0.03, 0, 0][f]
        tilt = [0, 0, -0.04, -0.18, -0.10, -0.05, 0, 0][f]
        return T((0, back, down)) @ Ry_em(tilt, (0, -0.1, 0.8))
    return Matrix.Identity(4)


def tronco_T(segmento, anim, f):
    """Controle proprio de pelve/peito/ombros com atraso e contraposto na marcha."""
    if anim != "andar":
        return Matrix.Identity(4)
    phase = 2 * math.pi * f / 8
    atrasos = {"pelve": 2, "peito": 1, "ombros": 0}
    q = 2 * math.pi * (f - atrasos[segmento]) / 8
    sinal = -1 if segmento == "ombros" else 1
    pivo = {"pelve": (0, 0.34, 0.73), "peito": (0, 0.04, 0.82), "ombros": (0, -0.27, 0.94)}[segmento]
    roll = math.radians((2.7 if VARIANTE == "caveBear" else 2.0) * sinal * math.sin(q))
    yaw = math.radians(1.6 * sinal * math.sin(q + 0.35))
    z = 0.008 * math.sin(phase + (math.pi if segmento == "peito" else 0.0))
    return T((0, 0, z)) @ Rz_em(yaw, pivo) @ Ry_em(roll, pivo)


def cabeca_rx(anim, f):
    if anim == "parado":
        return math.radians(0.7) * math.sin(2 * math.pi * (f - 1) / 6)
    if anim == "andar":
        atraso = 2 if VARIANTE == "elderBear" else 1
        amp = 2 if VARIANTE == "caveBear" else 0.5
        return math.radians(amp) * math.sin(2 * math.pi * (f - atraso) / 8)
    if anim == "atacar":
        return [0, -0.03, -0.14, -0.10, 0.17, 0.10, 0.04, 0, 0][f]
    if anim == "atacar2":
        return [0, -0.02, -0.05, -0.12, -0.10, -0.07, 0.10, 0.28, 0.16, 0.08, 0.02, 0][f]
    return CABECA_MORTE[f]


def ik_angulo(p, dy, dz):
    """IK planar de dois segmentos no plano YZ; devolve ângulos de coxa e canela."""
    hx, hy, hz = p["H"]
    l1 = (Vector(p["K"]) - Vector(p["H"])).length
    l2 = (Vector(p["A"]) - Vector(p["K"])).length
    y, z = dy, dz
    d = max(0.03, min(l1 + l2 - 0.002, math.hypot(y, z)))
    alpha = math.atan2(y, -z)
    a = math.acos(max(-1.0, min(1.0, (l1*l1 + d*d - l2*l2) / (2*l1*d))))
    knee = math.acos(max(-1.0, min(1.0, (l1*l1 + l2*l2 - d*d) / (2*l1*l2))))
    theta1 = alpha - a
    theta2 = theta1 + (math.pi - knee)
    return theta1, theta2 - theta1


def alvo_pata(p, anim, f):
    """Alvo local do tornozelo. A passada segue apoios de seis quadros e arcos de retorno."""
    ankle = p["A"]
    if anim == "andar":
        # ordem TE, DE, TD, DD: 2, 0, 3, 1; cada perna voa por dois quadros.
        inicio = {2: 6, 0: 0, 3: 2, 1: 4}[PERNAS.index(p)]
        fase = (f - inicio) % 8
        # 18 cm de cada lado; elderBear recebe 1.8x na raiz e percorre 86.4 cm/ciclo.
        stride = 0.18
        if fase in (0, 1):
            t = fase / 2.0
            y = stride - 2 * stride * t
            z = (0.08 if p["dianteira"] else 0.07) * math.sin(math.pi * t)
        else:
            t = (fase - 2) / 6.0
            y = -stride + 2 * stride * t
            z = 0.0
        return y, z
    if anim == "atacar" and p["dianteira"] and p["H"][0] > 0:
        return [(0,0),(0.03,0),(0.12,0.25),(-0.34,0.12),(-0.22,0.08),(-0.10,0.05),(0,0),(0,0)][f]
    if anim == "atacar" and p["dianteira"] and p["H"][0] < 0:
        return [(-0.0,0),(-0.03,0),(-0.03,0),(-0.12,0.06),(-0.10,0.04),(-0.05,0.03),(0,0),(0,0)][f]
    if anim == "atacar2" and p["dianteira"]:
        # Recuo e duplo golpe; distâncias em unidades-base antes da raiz 1.8 do elderBear.
        return [(0,0),(0.025,0),(0.05,0.078),(0.078,0.133),(-0.13,0.04),(-0.10,0),(-0.05,0),(0,0)][f]
    return 0.0, 0.0


def angulos_perna(p, anim, f):
    if anim in ("andar", "atacar", "atacar2"):
        fy, fz = alvo_pata(p, anim, f)
        hx, hy, hz = p["H"]
        ax, ay, az = p["A"]
        # Solve in the local shoulder/pelvis frame so the planted ankle counters trunk motion.
        root = corpo_T(anim, f) @ tronco_T("ombros" if p["dianteira"] else "pelve", anim, f)
        target_local = root.inverted() @ Vector((ax, ay + fy, az + fz))
        return ik_angulo(p, target_local.y - hy, target_local.z - hz)
    return 0.0, 0.0


def matrizes(anim, f):
    """Matriz (sem o giro da direcao) de cada parte neste quadro. Morrer: tomba e encosta no chao (z = 0)."""
    corpo = corpo_T(anim, f)
    G = Ry_em(TOMBAR_MORTE[f], PIVO_MORTE) if anim == "morrer" else Matrix.Identity(4)
    mats = []
    for p in PARTES:
        if p["tipo"] == "fixo":
            mats.append(Matrix.Identity(4))
        elif p["tipo"] == "tronco_skin":
            mats.append(G @ corpo)
        elif p["tipo"] == "tronco":
            seg = p["segmento"]
            mats.append(G @ corpo @ tronco_T(seg, anim, f))
        elif p["tipo"] == "corpo":
            squash = (Matrix.Diagonal(Vector((1.0, 0.95, 1.0, 1.0)))
                      if anim == "morrer" and VARIANTE == "elderBear" and f in (8, 9) else Matrix.Identity(4))
            mats.append(G @ corpo @ squash)
        elif p["tipo"] == "cabeca":
            mats.append(G @ corpo @ tronco_T("ombros", anim, f) @ Rx_em(cabeca_rx(anim, f), PIVO_PESCOCO))
        else:
            pe = PERNAS[p["perna"]]
            a1, a2 = angulos_perna(pe, anim, f)
            coxa = Rx_em(a1, pe["H"])
            canela = coxa @ Rx_em(a2, pe["K"])
            pivo_pata = canela @ Rx_em(-(a1 + a2), pe["A"])
            if p.get("segmento") == "coxa":
                limb = coxa
            elif p.get("segmento") == "canela":
                limb = canela
            else:
                limb = pivo_pata
            if anim == "atacar" and f == 3 and pe["dianteira"] and p.get("segmento") == "pata":
                # Um unico quadro alonga a pata no golpe, como smear de movimento.
                alonga = Matrix.Diagonal(Vector((1.05, 1.22, 0.95, 1.0)))
                pivot = T(pe["A"]) @ alonga @ T(tuple(-v for v in pe["A"]))
                limb = limb @ pivot
            base_torso = tronco_T("ombros" if pe["dianteira"] else "pelve", anim, f)
            mats.append(G @ corpo @ base_torso @ limb)
    if anim == "morrer":
        zs = []
        for p, M in zip(PARTES, mats):
            if p["tipo"] == "fixo":
                continue
            for x, y, z in p["malha"][0]:
                zs.append((M @ Vector((x, y, z)))[2])
        dz = -min(zs)
        mats = [T((0, 0, dz)) @ M if p["tipo"] != "fixo" else M for p, M in zip(PARTES, mats)]
    return mats


# ------------------------------------------------------------------ cena Blender
for ob in list(bpy.data.objects):
    bpy.data.objects.remove(ob, do_unlink=True)
coll = bpy.context.scene.collection


def voxel_union(malha, voxel_size=0.025):
    """Une os elipsoides do tronco por voxel remesh, aplica a malha e só então retorna polígonos puros."""
    verts, faces = malha
    me = bpy.data.meshes.new("tronco_voxel_src")
    me.from_pydata(verts, [], faces)
    me.update()
    ob = bpy.data.objects.new("tronco_voxel_tmp", me)
    coll.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    mod = ob.modifiers.new("uniao_organica", "REMESH")
    mod.mode = "VOXEL"
    mod.voxel_size = voxel_size
    mod.use_smooth_shade = True
    bpy.ops.object.modifier_apply(modifier=mod.name)
    smooth = ob.modifiers.new("suavizacao_leve", "SMOOTH")
    smooth.factor = 0.45
    smooth.iterations = 2
    bpy.ops.object.modifier_apply(modifier=smooth.name)
    result = ([(v.co.x, v.co.y, v.co.z) for v in ob.data.vertices],
              [tuple(poly.vertices) for poly in ob.data.polygons])
    bpy.data.objects.remove(ob, do_unlink=True)
    bpy.data.meshes.remove(me)
    return result


BMAT = {}
for nome in ESTILO.nomes:
    m = bpy.data.materials.new(nome)
    v = (ESTILO.nomes.index(nome) + 1) / 32.0          # id de material (mesma convencao do cubo)
    m.diffuse_color = (v, v, v, 1.0)
    BMAT[nome] = m

PARTS = []
TRONCO_OBJ = None
TRONCO_BASE = None
for p in PARTES:
    (verts, faces) = p["malha"]
    if p["nome"] == "tronco":
        verts, faces = voxel_union((verts, faces))
    me = bpy.data.meshes.new(p["nome"])
    me.from_pydata(verts, [], faces)
    me.update()
    for an in PP.ATTRS:
        me.color_attributes.new(an, "FLOAT_COLOR", "POINT")
    PP.set_active_attr(me, "nd")
    n = len(me.vertices)
    co = np.array([v.co[:] for v in me.vertices], np.float32)
    uvc = np.stack([0.5 + co[:, 0] / 0.8, 0.5 + co[:, 1] / 0.8, np.clip(co[:, 2] / 2.0, 0, 1), np.ones(n)], 1)
    me.color_attributes["uv"].data.foreach_set("color", uvc.astype(np.float32).ravel())
    gpc = np.stack([np.full(n, p["grp"] / 32.0), np.zeros(n), np.zeros(n), np.ones(n)], 1).astype(np.float32)
    me.color_attributes["gp"].data.foreach_set("color", gpc.ravel())
    me.materials.append(BMAT[p["mat"]])
    ob = bpy.data.objects.new(p["nome"], me)
    coll.objects.link(ob)
    ob["layer"], ob["only"], ob["grp"] = p["layer"], "", p["grp"]
    PARTS.append(ob)
    if p["tipo"] == "tronco_skin":
        TRONCO_OBJ = ob
        TRONCO_BASE = np.array([v.co[:] for v in me.vertices], dtype=np.float64)


def deformar_tronco(anim, f):
    """Smooth skin weights blend the three named trunk controls without visible seams."""
    if TRONCO_OBJ is None:
        return
    coords = TRONCO_BASE
    y = coords[:, 1]
    def smoothstep(x, a, b):
        t = np.clip((x - a) / (b - a), 0.0, 1.0)
        return t * t * (3.0 - 2.0 * t)
    w_pelve = smoothstep(y, 0.02, 0.58)
    w_ombros = 1.0 - smoothstep(y, -0.52, 0.08)
    w_peito = np.maximum(0.0, 1.0 - w_pelve - w_ombros)
    total = np.maximum(1e-8, w_pelve + w_peito + w_ombros)
    weights = np.stack((w_pelve / total, w_peito / total, w_ombros / total), axis=1)
    homog = np.column_stack((coords, np.ones(len(coords))))
    transforms = [np.array(tronco_T(seg, anim, f), dtype=np.float64) for seg in ("pelve", "peito", "ombros")]
    deformed = sum(weights[:, i, None] * (homog @ transforms[i].T)[:, :3] for i in range(3))
    TRONCO_OBJ.data.vertices.foreach_set("co", deformed.astype(np.float32).ravel())

RAIZ_URSO = None
if VARIANTE == "elderBear":
    RAIZ_URSO = bpy.data.objects.new("elderBear_root_scale_1_8", None)
    coll.objects.link(RAIZ_URSO)
    RAIZ_URSO.scale = (1.8, 1.8, 1.8)
    for ob in PARTS:
        ob.parent = RAIZ_URSO

# ------------------------------------------------------------------ camera: escala fisica, pe no pivo
pontos = []
for anim, (nf, _, _) in ANIMS.items():
    for f in range(nf):
        for p, M in zip(PARTES, matrizes(anim, f)):
            for x, y, z in p["malha"][0]:
                v = M @ Vector((x, y, z))
                if VARIANTE == "elderBear":
                    v *= 1.8
                pontos.append(tuple(v))
pontos = np.array(pontos, np.float64)
PIPE = PP.Pipeline(ESTILO, PARTS, os.path.join(OUTDIR, "_tmp_%s_%s.png" % (ESPECIE, TAG)))
PIPE.camera_iso(pontos)                                # confere que a silhueta cabe na celula (altura)
PIPE.preparar_render()
PIPE.modo = "livre"


def checar_largura(pts):
    """Largura: em todas as 8 direcoes de giro, a silhueta tem de caber na celula (sem corte horizontal)."""
    worst = 0.0
    detalle = None
    for k in range(8):
        Rk = np.array(Matrix.Rotation(k * math.pi / 4, 3, "Z"))
        q = pts @ Rk.T
        xs = PIPE.ppu * (q @ PIPE.right_np) + TILE / 2
        exceso = max(float(xs.max() - TILE + 0.5), float(0.5 - xs.min()))
        if exceso > worst:
            worst, detalle = exceso, (k, float(xs.min()), float(xs.max()))
    print("ANCHO", detalle, flush=True)
    if detalle:
        k, _, _ = detalle
        q = pts @ np.array(Matrix.Rotation(k * math.pi / 4, 3, "Z")).T
        xs = PIPE.ppu * (q @ PIPE.right_np) + TILE / 2
        print("PONTO_MIN", pts[int(xs.argmin())].tolist(), flush=True)
    if worst > 0.5:                                    # meio pixel de folga: borda sem anti-alias
        raise ValueError("silhueta corta na horizontal em %.2f px" % worst)
    print("LARGURA ok", flush=True)


checar_largura(pontos)


def yaw_para(dname):
    dx, dy = PP.DIR_SCREEN[dname]
    rh = Vector((PIPE.right.x, PIPE.right.y, 0)).normalized()
    dh = Vector((PIPE.back.x, PIPE.back.y, 0)).normalized()
    f = rh * dx + dh * dy
    return math.atan2(f.x, -f.y)


# ------------------------------------------------------------------ renders: 8 direcoes x quadros x camadas
def meia_tinta(rgba):
    """Meio-tom com alfa binario: apaga metade dos pixels (xadrez) da camada de sombra exterior."""
    a = rgba.copy()
    yy, xx = np.mgrid[0:a.shape[0], 0:a.shape[1]]
    a[((xx + yy) % 2 == 1), 3] = 0
    return a


for anim in ANIMS_EXEC:
    nf, fps, loop = ANIMS[anim]
    linhas = []
    for dname in DIRS:
        cels = []
        yaw = yaw_para(dname)
        for f in range(nf):
            for M, ob in zip(matrizes(anim, f), PARTS):
                ob.matrix_basis = Matrix.Rotation(yaw, 4, "Z") @ M
            deformar_tronco(anim, f)
            PIPE.set_attrs()
            partes = [PIPE.estagio(CAMADAS, camada)[0] for camada in CAMADAS]
            partes = [meia_tinta(r) if c == "sombra_meia" else r for c, r in zip(CAMADAS, partes)]
            cels.append(PP.compose(partes))
        linhas.append(cels)
    PP.save_png(PP.montar_atlas(linhas), os.path.join(OUTDIR, "%s.png" % anim))
    print("ANIM", anim, "quadros", nf, "dirs", DIRS, flush=True)

# ------------------------------------------------------------------ especificacao (lida por scripts/build-monster-atlases.mjs)
if os.environ.get("ESCREVER_SPEC", "1") == "1":
    spec = {
        "especie": ESPECIE,
        "familia": "urso",
        "cell": TILE,
        "pivo": list(ESTILO.pivo),
        "dirs": "8",
        "direcoes": DIRS,
        "escala": ESCALA_JOGO,
        "altura_m": 1.31 if VARIANTE == "caveBear" else 2.36,
        "camadas": CAMADAS,
        "escala_fisica": {"ppu_por_metro_96": PP.PPU_REF_96, "ppu_tile": PIPE.ppu, "origem_y": PIPE.origin_y},
        "anims": {a: {"frames": ANIMS[a][0], "fps": ANIMS[a][1], "loop": ANIMS[a][2],
                      **({"golpe_quadro": GOLPE_QUADRO[a]} if a in GOLPE_QUADRO else {})} for a in ANIMS},
        "paleta": sorted([list(c) for c in ESTILO.paleta]),
        "paleta_max": PP.PALETA_MAX,
        "nota": ("caveBear com tronco em tres controles suaves, patas plantigradas com IK, ciclos de 8 quadros e costas limpas."
                 if VARIANTE == "caveBear" else
                 "elderBear herda controles de tronco e animacoes do caveBear; escala raiz uniforme 1.8, focinho marrom, juba e costas limpas; atacar2 com impacto no quadro 4."),
    }
    with open(os.path.join(REPO, "art-source", "monsters", ESPECIE, "spec.json"), "w", encoding="utf-8") as fh:
        json.dump(spec, fh, indent=1, ensure_ascii=False)
tmp = PIPE.tmp
if os.path.exists(tmp):
    os.remove(tmp)
print("DONE", ESPECIE, TAG, repr(PIPE.ppu), flush=True)
